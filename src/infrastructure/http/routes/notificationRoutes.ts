// src/infrastructure/http/routes/notificationRoutes.ts
import express from "express";
import { requireAuth } from "../middlewares/auth/requireAuth";
import {
  listNotificationsController,
  markNotificationReadController,
  markAllNotificationsReadController,
  deleteNotificationController,
  clearReadNotificationsController,
} from "../controllers/notificationController";

const router = express.Router();

router.get("/", requireAuth, listNotificationsController);

// Specific paths MUST come before /:notificationId
router.patch("/read-all", requireAuth, markAllNotificationsReadController);
router.put("/read-all", requireAuth, markAllNotificationsReadController);
router.delete("/read", requireAuth, clearReadNotificationsController);

// Support both PUT (legacy) and PATCH (adminApi)
router.put("/:notificationId/read", requireAuth, markNotificationReadController);
router.patch("/:notificationId/read", requireAuth, markNotificationReadController);
router.delete("/:notificationId", requireAuth, deleteNotificationController);

export default router;
