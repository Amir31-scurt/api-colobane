import type { Request, Response } from "express";
import { listActivePromotions } from "../../../core/usecases/promotions/listActivePromotions";
import { CACHE_PREFIX, getOrSetCache } from "../../../core/services/memoryCache";

const PROMOTIONS_TTL_MS = 2 * 60 * 1000; // 2 minutes

export async function listActivePromotionsController(req: Request, res: Response) {
    try {
        const promotions = await getOrSetCache(
            `${CACHE_PREFIX.PROMOTIONS}active`,
            PROMOTIONS_TTL_MS,
            () => listActivePromotions()
        );
        res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
        return res.json(promotions);
    } catch (err: any) {
        console.error(err);
        return res.status(500).json({ message: "Erreur récupération promotions" });
    }
}
