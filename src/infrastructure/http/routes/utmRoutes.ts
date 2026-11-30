import { Router } from "express";
import { trackUtmEventController } from "../controllers/utmController";

const router = Router();

router.post("/track", trackUtmEventController);

export default router;
