import { Router } from "express";
import {
  receiveWhatsAppWebhookController,
  verifyWhatsAppWebhookController,
} from "../controllers/whatsappWebhookController";

const router = Router();

router.get("/webhook", verifyWhatsAppWebhookController);
router.post("/webhook", receiveWhatsAppWebhookController);

export default router;
