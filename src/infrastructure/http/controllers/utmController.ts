import type { Request, Response } from "express";
import { prisma } from "../../prisma/prismaClient";

const ALLOWED_EVENTS = new Set(["VISIT", "SIGNUP", "SELLER_APPLICATION", "ORDER"]);

function sanitizeParam(val: unknown, maxLen = 80, lower = true): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim().slice(0, maxLen);
  if (!trimmed) return null;
  return lower ? trimmed.toLowerCase() : trimmed;
}

function detectDevice(userAgent?: string): string {
  if (!userAgent) return "desktop";
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(ua)) return "tablet";
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/.test(ua)) return "mobile";
  return "desktop";
}

/**
 * POST /api/utm/track
 * Public lightweight endpoint to record UTM visits and attributed conversions.
 */
export async function trackUtmEventController(req: Request, res: Response) {
  try {
    const body = req.body || {};
    const rawEventType = typeof body.eventType === "string" ? body.eventType.toUpperCase() : "VISIT";
    const eventType = ALLOWED_EVENTS.has(rawEventType) ? rawEventType : "VISIT";

    const utmSource = sanitizeParam(body.utmSource ?? body.utm_source, 80, true);
    if (!utmSource) {
      return res.status(400).json({ error: "UTM_SOURCE_REQUIRED" });
    }

    const utmMedium = sanitizeParam(body.utmMedium ?? body.utm_medium, 80, true);
    const utmCampaign = sanitizeParam(body.utmCampaign ?? body.utm_campaign, 100, true);
    const utmContent = sanitizeParam(body.utmContent ?? body.utm_content, 100, true);
    const utmTerm = sanitizeParam(body.utmTerm ?? body.utm_term, 100, true);
    const landingPath = sanitizeParam(body.landingPath, 240, false) || "/";
    const referrer = sanitizeParam(body.referrer, 300, false);
    const visitorId = sanitizeParam(body.visitorId, 80, false) || "anonymous";
    const userId =
      typeof body.userId === "number" && Number.isFinite(body.userId)
        ? Math.trunc(body.userId)
        : null;
    const deviceType =
      sanitizeParam(body.deviceType, 20, true) || detectDevice(req.headers["user-agent"]);

    // Deduplicate identical VISIT events from the same visitor within 10 minutes
    if (eventType === "VISIT" && visitorId !== "anonymous") {
      const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
      const recent = await prisma.utmEvent.findFirst({
        where: {
          eventType: "VISIT",
          visitorId,
          utmSource,
          utmCampaign: utmCampaign ?? null,
          landingPath,
          createdAt: { gte: tenMinAgo },
        },
        select: { id: true },
      });
      if (recent) {
        return res.status(200).json({ ok: true, id: recent.id, deduplicated: true });
      }
    }

    const created = await prisma.utmEvent.create({
      data: {
        eventType,
        utmSource,
        utmMedium,
        utmCampaign,
        utmContent,
        utmTerm,
        landingPath,
        referrer,
        visitorId,
        userId,
        deviceType,
        metadata: body.metadata && typeof body.metadata === "object" ? body.metadata : undefined,
      },
      select: { id: true },
    });

    return res.status(201).json({ ok: true, id: created.id });
  } catch (err) {
    console.error("[trackUtmEventController]", err);
    return res.status(500).json({ error: "UTM_TRACK_FAILED" });
  }
}
