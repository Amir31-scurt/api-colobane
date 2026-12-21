import { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../../../core/services/tokenService";

declare global {
    namespace Express {
        interface Request {
            auth?: { userId: number; role: "CUSTOMER" | "USER" | "SELLER" | "ADMIN" };
            user?: { id: number; email: string | null; role: string; phone: string };
        }
    }
}

/**
 * Single unified JWT verification middleware (populates both req.auth and req.user).
 */
export function unifiedAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization || "";
    const [scheme, token] = header.split(" ");

    if (!token || scheme?.toLowerCase() !== "bearer") {
        return res.status(401).json({ error: "UNAUTHORIZED", message: "Token manquant" });
    }

    try {
        const payload = verifyAccessToken(token);
        const userId = Number(payload.sub ?? payload.id);
        if (!Number.isFinite(userId)) {
            return res.status(401).json({ error: "UNAUTHORIZED", message: "Token invalide" });
        }

        req.auth = {
            userId,
            role: payload.role as "CUSTOMER" | "USER" | "SELLER" | "ADMIN",
        };
        req.user = {
            id: userId,
            email: payload.email ?? null,
            role: payload.role,
            phone: payload.phone ?? "",
        };
        return next();
    } catch {
        return res.status(401).json({ error: "UNAUTHORIZED", message: "Token invalide" });
    }
}
