import { prisma } from "../../../../infrastructure/prisma/prismaClient";

export async function adminUpdateOrderStatusUsecase(params: {
  actorId: number;
  orderRef: string;
  status: string;
  note?: string;
}) {
  const { actorId, orderRef, status, note } = params;
  const refStr = String(orderRef ?? "").trim();
  if (!refStr || /^\d+$/.test(refStr)) {
    throw new Error("ORDER_NOT_FOUND");
  }

  const order = await prisma.order.findUnique({
    where: { orderNumber: refStr },
  });
  if (!order) throw new Error("ORDER_NOT_FOUND");

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.order.update({
      where: { id: order.id },
      data: { status: status as any },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: status as any,
        note: note || "Admin update",
        changedBy: actorId,
      },
    });

    await tx.auditLog.create({
      data: {
        action: "ORDER_STATUS_UPDATED",
        actorId,
        entityType: "Order",
        entityId: order.orderNumber || String(order.id),
        meta: { from: order.status, to: status, note: note || null },
      },
    });

    return u;
  });

  return updated;
}
