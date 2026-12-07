import type { Request, Response } from "express";
import { prisma } from "../../prisma/prismaClient";
import { verifySellerOrderToken } from "../../../core/helpers/sellerOrderToken";
import { broadcastToAdmins } from "../../../core/services/notificationService";
import { NotificationType } from "../../../core/constants/notificationTypes";

/**
 * GET /api/public/seller-order/:token
 * Public stateless magic-link endpoint allowing a seller to view ONLY their brand's
 * items for a given order without logging in.
 */
export async function getSellerMagicOrderController(req: Request, res: Response) {
  try {
    const token = String(req.params.token || "").trim();
    const payload = verifySellerOrderToken(token);
    if (!payload) {
      return res.status(401).json({ error: "INVALID_OR_EXPIRED_LINK" });
    }

    const order = await prisma.order.findUnique({
      where: { id: payload.orderId },
      include: {
        user: { select: { name: true } },
        deliveryZone: { select: { name: true, city: true } },
        deliveryMethod: { select: { name: true, code: true } },
        Payment: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { provider: true, status: true },
        },
        items: {
          where: {
            product: { brandId: payload.brandId },
          },
          include: {
            product: {
              select: {
                id: true,
                name: true,
                imageUrl: true,
                price: true,
                brand: { select: { id: true, name: true, phone: true, logoUrl: true } },
              },
            },
            variant: {
              select: { id: true, name: true, imageUrl: true, price: true },
            },
          },
        },
      },
    });

    if (!order || order.items.length === 0) {
      return res.status(404).json({ error: "ORDER_NOT_FOUND" });
    }

    const brand = order.items[0].product.brand;
    const items = order.items.map((item) => {
      const unitPrice = Number(item.unitPrice || item.variant?.price || item.product.price || 0);
      return {
        id: item.id,
        productName: item.product.name,
        variantName: item.variant?.name || null,
        imageUrl: item.variant?.imageUrl || item.product.imageUrl || null,
        quantity: item.quantity,
        unitPrice,
        lineTotal: unitPrice * item.quantity,
      };
    });

    const sellerSubtotal = items.reduce((acc, i) => acc + i.lineTotal, 0);
    const customerName = order.customerName || order.user?.name || "Client Colobane";

    return res.json({
      orderId: order.id,
      orderNumber: order.orderNumber || `#${order.id}`,
      status: order.status,
      createdAt: order.createdAt,
      brand: {
        id: brand.id,
        name: brand.name,
        logoUrl: brand.logoUrl,
      },
      customerName,
      deliveryZone: order.deliveryZone?.name || null,
      deliveryMethod: order.deliveryMethod?.name || null,
      paymentMethod: order.Payment?.[0]?.provider || null,
      paymentStatus: order.Payment?.[0]?.status || null,
      items,
      sellerSubtotal,
      supportWhatsApp: process.env.COLOBANE_WHATSAPP_NUMBER || "221707813382",
    });
  } catch (err) {
    console.error("[getSellerMagicOrderController]", err);
    return res.status(500).json({ error: "FAILED_TO_LOAD_ORDER" });
  }
}

/**
 * POST /api/public/seller-order/:token/respond
 * Body: { action: "READY" | "UNAVAILABLE", note?: string }
 * Lets a seller confirm the parcel is ready or flag an out-of-stock item in 1 tap.
 */
export async function respondSellerMagicOrderController(req: Request, res: Response) {
  try {
    const token = String(req.params.token || "").trim();
    const payload = verifySellerOrderToken(token);
    if (!payload) {
      return res.status(401).json({ error: "INVALID_OR_EXPIRED_LINK" });
    }

    const action = String(req.body?.action || "").toUpperCase();
    const note =
      typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";

    if (action !== "READY" && action !== "UNAVAILABLE") {
      return res.status(400).json({ error: "INVALID_ACTION" });
    }

    const order = await prisma.order.findUnique({
      where: { id: payload.orderId },
      include: {
        items: {
          where: { product: { brandId: payload.brandId } },
          include: {
            product: {
              select: {
                name: true,
                brand: { select: { id: true, name: true, phone: true } },
              },
            },
          },
        },
      },
    });

    if (!order || order.items.length === 0) {
      return res.status(404).json({ error: "ORDER_NOT_FOUND" });
    }

    if (order.status === "CANCELLED" || order.status === "DELIVERED") {
      return res.status(409).json({
        error: "ORDER_ALREADY_FINALIZED",
        status: order.status,
      });
    }

    const brand = order.items[0].product.brand;
    const refLabel = order.orderNumber || `#${order.id}`;
    const itemSummary = order.items
      .map((i) => `${i.product.name} (x${i.quantity})`)
      .join(", ");

    let nextStatus = order.status;

    if (action === "READY") {
      if (order.status === "PENDING" || order.status === "PAID") {
        nextStatus = "PROCESSING";
        await prisma.$transaction([
          prisma.order.update({
            where: { id: order.id },
            data: { status: "PROCESSING" },
          }),
          prisma.orderStatusHistory.create({
            data: {
              orderId: order.id,
              status: "PROCESSING",
            },
          }),
        ]);
      }

      try {
        await broadcastToAdmins(
          NotificationType.ORDER_STATUS_CHANGED,
          `Colis prêt — ${brand.name}`,
          `${brand.name} confirme que la commande ${refLabel} (${itemSummary}) est prête pour le livreur.${note ? ` Note : ${note}` : ""}`,
          {
            orderId: order.id,
            orderNumber: refLabel,
            brandId: brand.id,
            brandName: brand.name,
            sellerAction: "READY",
            note: note || undefined,
          }
        );
      } catch (err) {
        console.error("[respondSellerMagicOrderController] admin notify READY failed:", err);
      }
    } else {
      try {
        await broadcastToAdmins(
          NotificationType.LOW_STOCK,
          `Rupture signalée — ${brand.name}`,
          `${brand.name} signale une indisponibilité sur la commande ${refLabel} (${itemSummary}).${note ? ` Motif : ${note}` : ""}`,
          {
            orderId: order.id,
            orderNumber: refLabel,
            brandId: brand.id,
            brandName: brand.name,
            sellerAction: "UNAVAILABLE",
            note: note || undefined,
          }
        );
      } catch (err) {
        console.error("[respondSellerMagicOrderController] admin notify UNAVAILABLE failed:", err);
      }
    }

    return res.json({
      ok: true,
      action,
      orderId: order.id,
      status: nextStatus,
    });
  } catch (err) {
    console.error("[respondSellerMagicOrderController]", err);
    return res.status(500).json({ error: "FAILED_TO_RESPOND" });
  }
}
