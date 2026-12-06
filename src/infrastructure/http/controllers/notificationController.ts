import type { Response } from "express";
import { prisma } from "../../../infrastructure/prisma/prismaClient";

export async function listNotificationsController(req: any, res: Response) {
  try {
    const userId = req.auth?.userId || req.user?.id;
    if (!userId) return res.status(401).json({ error: "UNAUTHORIZED" });

    const unreadOnly = String(req.query.unreadOnly || "false") === "true";
    const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 50));

    const notifications = await prisma.notification.findMany({
      where: {
        userId,
        ...(unreadOnly ? { isRead: false } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return res.json(notifications);
  } catch (err) {
    console.error("[listNotifications]", err);
    return res.status(500).json({ error: "INTERNAL_ERROR" });
  }
}

export async function markNotificationReadController(req: any, res: Response) {
  try {
    const userId = req.auth?.userId || req.user?.id;
    if (!userId) return res.status(401).json({ error: "UNAUTHORIZED" });

    const id = Number(req.params.notificationId);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: "INVALID_ID", message: "Identifiant invalide" });
    }

    const notif = await prisma.notification.findFirst({
      where: { id, userId },
    });

    if (!notif) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Notification introuvable" });
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true, readAt: notif.readAt ?? new Date() },
    });

    return res.json({ message: "Notification marquée comme lue", notification: updated });
  } catch (err) {
    console.error("[markNotificationRead]", err);
    return res.status(500).json({ error: "INTERNAL_ERROR" });
  }
}

export async function markAllNotificationsReadController(req: any, res: Response) {
  try {
    const userId = req.auth?.userId || req.user?.id;
    if (!userId) return res.status(401).json({ error: "UNAUTHORIZED" });

    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });

    return res.json({
      message: "Toutes les notifications ont été marquées comme lues",
      updatedCount: result.count,
    });
  } catch (err) {
    console.error("[markAllNotificationsRead]", err);
    return res.status(500).json({ error: "INTERNAL_ERROR" });
  }
}

export async function deleteNotificationController(req: any, res: Response) {
  try {
    const userId = req.auth?.userId || req.user?.id;
    if (!userId) return res.status(401).json({ error: "UNAUTHORIZED" });

    const id = Number(req.params.notificationId);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: "INVALID_ID", message: "Identifiant invalide" });
    }

    const deleted = await prisma.notification.deleteMany({
      where: { id, userId },
    });

    if (deleted.count === 0) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Notification introuvable" });
    }

    return res.json({ success: true, message: "Notification supprimée" });
  } catch (err) {
    console.error("[deleteNotification]", err);
    return res.status(500).json({ error: "INTERNAL_ERROR" });
  }
}

export async function clearReadNotificationsController(req: any, res: Response) {
  try {
    const userId = req.auth?.userId || req.user?.id;
    if (!userId) return res.status(401).json({ error: "UNAUTHORIZED" });

    const deleted = await prisma.notification.deleteMany({
      where: { userId, isRead: true },
    });

    return res.json({
      success: true,
      deletedCount: deleted.count,
      message: `${deleted.count} notification(s) lue(s) effacée(s)`,
    });
  } catch (err) {
    console.error("[clearReadNotifications]", err);
    return res.status(500).json({ error: "INTERNAL_ERROR" });
  }
}
