import { prisma } from "../../../../infrastructure/prisma/prismaClient";

/**
 * Fetches financial summaries for all sellers in O(1) batched queries (4 queries total)
 * instead of 3N+1 queries per seller.
 */
export async function adminGetSellersFinancesUsecase() {
    const sellers = await prisma.user.findMany({
        where: { role: "SELLER" },
        select: {
            id: true,
            name: true,
            email: true,
            phone: true,
        },
    });

    if (sellers.length === 0) return [];

    const sellerIds = sellers.map((s) => s.id);

    const [orderItems, feeGroups, payoutGroups] = await Promise.all([
        prisma.orderItem.findMany({
            where: {
                product: { brand: { ownerId: { in: sellerIds } } },
                order: {
                    status: { in: ["PAID", "PROCESSING", "SHIPPED", "COMPLETED", "DELIVERED"] },
                },
            },
            select: {
                unitPrice: true,
                quantity: true,
                product: {
                    select: {
                        brand: {
                            select: { ownerId: true },
                        },
                    },
                },
            },
        }),
        prisma.feeRecord.groupBy({
            by: ["sellerId"],
            where: { sellerId: { in: sellerIds } },
            _sum: { appliedAmount: true },
        }),
        prisma.payout.groupBy({
            by: ["sellerId"],
            where: { sellerId: { in: sellerIds }, status: "PAID" },
            _sum: { amount: true },
        }),
    ]);

    const grossBySeller = new Map<number, number>();
    for (const item of orderItems) {
        const ownerId = item.product?.brand?.ownerId;
        if (!ownerId) continue;
        grossBySeller.set(
            ownerId,
            (grossBySeller.get(ownerId) || 0) + item.unitPrice * item.quantity
        );
    }

    const commissionsBySeller = new Map<number, number>();
    for (const g of feeGroups) {
        if (g.sellerId !== null) {
            commissionsBySeller.set(g.sellerId, g._sum.appliedAmount || 0);
        }
    }

    const payoutsBySeller = new Map<number, number>(
        payoutGroups.map((g) => [g.sellerId, g._sum.amount || 0])
    );

    return sellers.map((seller) => {
        const grossRevenue = grossBySeller.get(seller.id) || 0;
        const totalCommissions = commissionsBySeller.get(seller.id) || 0;
        const totalPayouts = payoutsBySeller.get(seller.id) || 0;
        const netRevenue = grossRevenue - totalCommissions;
        const balance = netRevenue - totalPayouts;

        return {
            id: seller.id,
            name: seller.name,
            email: seller.email,
            phone: seller.phone,
            grossRevenue,
            totalCommissions,
            totalPayouts,
            balance,
        };
    });
}
