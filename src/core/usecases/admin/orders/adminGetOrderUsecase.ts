import { prisma } from "../../../../infrastructure/prisma/prismaClient";
import { buildSellerOrderMagicUrl } from "../../../helpers/sellerOrderToken";

export async function adminGetOrderUsecase(orderRef: string) {
  const refStr = String(orderRef ?? "").trim();
  if (!refStr || /^\d+$/.test(refStr)) {
    throw new Error("ORDER_NOT_FOUND");
  }

  const order = await prisma.order.findUnique({
    where: { orderNumber: refStr },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, role: true } },
      items: {
        include: {
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              imageUrl: true,
              price: true,
              brandId: true,
              brand: {
                select: {
                  id: true,
                  name: true,
                  phone: true,
                  owner: { select: { id: true, name: true, phone: true, email: true } },
                },
              },
            },
          },
          variant: { select: { id: true, name: true, price: true, stock: true, imageUrl: true } },
        },
      },
      Payment: { orderBy: { createdAt: "desc" } },
      statusHistory: { orderBy: { createdAt: "desc" } },
      deliveryZone: true,
      deliveryMethod: true,
      deliveryAssignments: {
        include: {
          deliverer: { include: { user: { select: { id: true, name: true, phone: true, email: true } } } },
          method: true,
        },
        orderBy: { assignedAt: "desc" },
      },
      feeRecord: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!order) throw new Error("ORDER_NOT_FOUND");

  // Build 1-click seller notification payloads (magic link + phone) per brand in this order
  const sellerMap = new Map<
    number,
    {
      brandId: number;
      brandName: string;
      phone: string | null;
      ownerName: string | null;
      ownerEmail: string | null;
      itemCount: number;
      subtotal: number;
      itemsSummary: string;
      magicUrl: string;
      _items: string[];
    }
  >();

  for (const item of order.items) {
    const brand = item.product?.brand;
    if (!brand) continue;
    let entry = sellerMap.get(brand.id);
    if (!entry) {
      entry = {
        brandId: brand.id,
        brandName: brand.name,
        phone: brand.phone || brand.owner?.phone || null,
        ownerName: brand.owner?.name || null,
        ownerEmail: brand.owner?.email || null,
        itemCount: 0,
        subtotal: 0,
        itemsSummary: "",
        magicUrl: order.orderNumber ? buildSellerOrderMagicUrl(order.orderNumber, brand.id) : "",
        _items: [],
      };
      sellerMap.set(brand.id, entry);
    }
    const unitPrice = Number(item.unitPrice || item.product?.price || 0);
    entry.itemCount += item.quantity;
    entry.subtotal += unitPrice * item.quantity;
    entry._items.push(`${item.product.name} (x${item.quantity})`);
  }

  const sellerActions = Array.from(sellerMap.values()).map(({ _items, ...rest }) => ({
    ...rest,
    itemsSummary: _items.join(", "),
  }));

  return {
    ...order,
    sellerActions,
  };
}
