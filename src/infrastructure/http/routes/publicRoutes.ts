import express from "express";
import { getPublicStatsController } from "../controllers/publicController";
import {
  getSellerMagicOrderController,
  respondSellerMagicOrderController,
} from "../controllers/sellerOrderMagicController";

const router = express.Router();

router.get("/stats", getPublicStatsController);

// Seller order magic link (stateless signed token, no login required)
router.get("/seller-order/:token", getSellerMagicOrderController);
router.post("/seller-order/:token/respond", respondSellerMagicOrderController);

export default router;
