import type { Request, Response } from "express";
import { prisma } from "../../../prisma/prismaClient";

const SITE_BASE_URL = (process.env.FRONTEND_URL || "https://mycolobane.com").replace(/\/+$/, "");

function getStartDate(range?: string): Date | undefined {
  const now = new Date();
  switch (range) {
    case "7d":
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case "30d":
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    case "90d":
      return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    default:
      return undefined;
  }
}

function buildUtmUrl(input: {
  targetPath: string;
  utmSource: string;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
}): string {
  const cleanPath = input.targetPath.startsWith("/") ? input.targetPath : `/${input.targetPath}`;
  const url = new URL(`${SITE_BASE_URL}${cleanPath}`);
  url.searchParams.set("utm_source", input.utmSource);
  if (input.utmMedium) url.searchParams.set("utm_medium", input.utmMedium);
  if (input.utmCampaign) url.searchParams.set("utm_campaign", input.utmCampaign);
  if (input.utmContent) url.searchParams.set("utm_content", input.utmContent);
  if (input.utmTerm) url.searchParams.set("utm_term", input.utmTerm);
  return url.toString();
}

function cleanSlugParam(val: unknown, maxLen = 80): string | null {
  if (typeof val !== "string") return null;
  const cleaned = val
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, maxLen);
  return cleaned || null;
}

/**
 * GET /admin/utm/stats?range=7d|30d|90d|all&source=&campaign=
 */
export async function adminGetUtmStatsController(req: Request, res: Response) {
  try {
    const range = (req.query.range as string) || "30d";
    const sourceFilter = typeof req.query.source === "string" && req.query.source.trim()
      ? req.query.source.trim().toLowerCase()
      : undefined;
    const campaignFilter = typeof req.query.campaign === "string" && req.query.campaign.trim()
      ? req.query.campaign.trim().toLowerCase()
      : undefined;

    const since = getStartDate(range);
    const where: any = {};
    if (since) where.createdAt = { gte: since };
    if (sourceFilter) where.utmSource = sourceFilter;
    if (campaignFilter) where.utmCampaign = campaignFilter;

    const events = await prisma.utmEvent.findMany({
      where,
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        eventType: true,
        utmSource: true,
        utmMedium: true,
        utmCampaign: true,
        visitorId: true,
        deviceType: true,
        landingPath: true,
        createdAt: true,
      },
    });

    const uniqueVisitorSet = new Set<string>();
    let totalVisits = 0;
    let signups = 0;
    let sellerApplications = 0;
    let orders = 0;

    type Bucket = {
      visits: number;
      visitors: Set<string>;
      signups: number;
      sellerApplications: number;
      orders: number;
    };

    const sourceMap = new Map<string, Bucket>();
    const campaignMap = new Map<string, Bucket & { source: string; medium: string }>();
    const mediumMap = new Map<string, { visits: number; conversions: number }>();
    const deviceMap = new Map<string, number>();
    const dailyMap = new Map<string, { visits: number; conversions: number }>();

    const getBucket = (map: Map<string, Bucket>, key: string): Bucket => {
      let b = map.get(key);
      if (!b) {
        b = { visits: 0, visitors: new Set(), signups: 0, sellerApplications: 0, orders: 0 };
        map.set(key, b);
      }
      return b;
    };

    for (const ev of events) {
      const src = ev.utmSource || "inconnu";
      const med = ev.utmMedium || "direct";
      const cmp = ev.utmCampaign || "(sans campagne)";
      const dev = ev.deviceType || "desktop";
      const dayKey = ev.createdAt.toISOString().slice(0, 10);

      const srcB = getBucket(sourceMap, src);
      const cmpKey = `${cmp}__${src}__${med}`;
      let cmpB = campaignMap.get(cmpKey);
      if (!cmpB) {
        cmpB = {
          source: src,
          medium: med,
          visits: 0,
          visitors: new Set(),
          signups: 0,
          sellerApplications: 0,
          orders: 0,
        };
        campaignMap.set(cmpKey, cmpB);
      }

      let medB = mediumMap.get(med);
      if (!medB) {
        medB = { visits: 0, conversions: 0 };
        mediumMap.set(med, medB);
      }

      let dayB = dailyMap.get(dayKey);
      if (!dayB) {
        dayB = { visits: 0, conversions: 0 };
        dailyMap.set(dayKey, dayB);
      }

      if (ev.visitorId) {
        uniqueVisitorSet.add(ev.visitorId);
        srcB.visitors.add(ev.visitorId);
        cmpB.visitors.add(ev.visitorId);
      }

      if (ev.eventType === "VISIT") {
        totalVisits++;
        srcB.visits++;
        cmpB.visits++;
        medB.visits++;
        dayB.visits++;
        deviceMap.set(dev, (deviceMap.get(dev) || 0) + 1);
      } else {
        medB.conversions++;
        dayB.conversions++;
        if (ev.eventType === "SIGNUP") {
          signups++;
          srcB.signups++;
          cmpB.signups++;
        } else if (ev.eventType === "SELLER_APPLICATION") {
          sellerApplications++;
          srcB.sellerApplications++;
          cmpB.sellerApplications++;
        } else if (ev.eventType === "ORDER") {
          orders++;
          srcB.orders++;
          cmpB.orders++;
        }
      }
    }

    const totalConversions = signups + sellerApplications + orders;
    const conversionRate =
      totalVisits > 0 ? Number(((totalConversions / totalVisits) * 100).toFixed(1)) : 0;

    const bySource = Array.from(sourceMap.entries())
      .map(([source, b]) => {
        const conversions = b.signups + b.sellerApplications + b.orders;
        return {
          source,
          visits: b.visits,
          uniqueVisitors: b.visitors.size,
          signups: b.signups,
          sellerApplications: b.sellerApplications,
          orders: b.orders,
          conversions,
          conversionRate: b.visits > 0 ? Number(((conversions / b.visits) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => b.visits - a.visits || b.conversions - a.conversions);

    const byCampaign = Array.from(campaignMap.entries())
      .map(([key, b]) => {
        const campaign = key.split("__")[0];
        const conversions = b.signups + b.sellerApplications + b.orders;
        return {
          campaign,
          source: b.source,
          medium: b.medium,
          visits: b.visits,
          uniqueVisitors: b.visitors.size,
          signups: b.signups,
          sellerApplications: b.sellerApplications,
          orders: b.orders,
          conversions,
          conversionRate: b.visits > 0 ? Number(((conversions / b.visits) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => b.visits - a.visits || b.conversions - a.conversions);

    const byMedium = Array.from(mediumMap.entries())
      .map(([medium, m]) => ({ medium, visits: m.visits, conversions: m.conversions }))
      .sort((a, b) => b.visits - a.visits);

    const byDevice = Array.from(deviceMap.entries())
      .map(([device, visits]) => ({ device, visits }))
      .sort((a, b) => b.visits - a.visits);

    // Fill continuous daily series for 7d/30d when data exists
    const dailySeries = Array.from(dailyMap.entries())
      .map(([date, d]) => ({ date, visits: d.visits, conversions: d.conversions }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return res.json({
      range,
      summary: {
        totalVisits,
        uniqueVisitors: uniqueVisitorSet.size,
        signups,
        sellerApplications,
        orders,
        totalConversions,
        conversionRate,
        topSource: bySource[0]?.source || null,
        topCampaign: byCampaign[0]?.campaign || null,
      },
      bySource,
      byCampaign,
      byMedium,
      byDevice,
      dailySeries,
    });
  } catch (err) {
    console.error("[adminGetUtmStatsController]", err);
    return res.status(500).json({ error: "FAILED_TO_LOAD_UTM_STATS" });
  }
}

/**
 * GET /admin/utm/events?page=1&pageSize=20&source=&campaign=&eventType=
 */
export async function adminListUtmEventsController(req: Request, res: Response) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
    const source = typeof req.query.source === "string" && req.query.source.trim()
      ? req.query.source.trim().toLowerCase()
      : undefined;
    const campaign = typeof req.query.campaign === "string" && req.query.campaign.trim()
      ? req.query.campaign.trim().toLowerCase()
      : undefined;
    const eventType = typeof req.query.eventType === "string" && req.query.eventType.trim()
      ? req.query.eventType.trim().toUpperCase()
      : undefined;

    const where: any = {};
    if (source) where.utmSource = source;
    if (campaign) where.utmCampaign = campaign;
    if (eventType && eventType !== "ALL") where.eventType = eventType;

    const [total, items] = await Promise.all([
      prisma.utmEvent.count({ where }),
      prisma.utmEvent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return res.json({
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    console.error("[adminListUtmEventsController]", err);
    return res.status(500).json({ error: "FAILED_TO_LIST_UTM_EVENTS" });
  }
}

/**
 * GET /admin/utm/links?range=7d|30d|90d|all&source=
 * Lists saved UTM links enriched with live visits, unique visitors, conversion breakdown,
 * last activity, 24h visits, and mobile share — plus untracked active UTM combinations detected in traffic.
 */
export async function adminListUtmLinksController(req: Request, res: Response) {
  try {
    const range = (req.query.range as string) || "all";
    const sourceFilter =
      typeof req.query.source === "string" && req.query.source.trim()
        ? req.query.source.trim().toLowerCase()
        : undefined;

    const since = getStartDate(range);
    const linkWhere: any = {};
    if (sourceFilter) linkWhere.utmSource = sourceFilter;

    const eventWhere: any = {};
    if (since) eventWhere.createdAt = { gte: since };
    if (sourceFilter) eventWhere.utmSource = sourceFilter;

    const [links, events] = await Promise.all([
      prisma.utmLink.findMany({
        where: linkWhere,
        orderBy: { createdAt: "desc" },
      }),
      prisma.utmEvent.findMany({
        where: eventWhere,
        select: {
          eventType: true,
          utmSource: true,
          utmMedium: true,
          utmCampaign: true,
          utmContent: true,
          landingPath: true,
          deviceType: true,
          visitorId: true,
          createdAt: true,
        },
      }),
    ]);

    const nowMs = Date.now();
    const dayAgoMs = nowMs - 24 * 60 * 60 * 1000;

    // Count how many saved links share the same (source, medium, campaign) tuple
    // so we only fall back on null ev.utmContent when there is no competing content variant.
    const tupleCount = new Map<string, number>();
    for (const l of links) {
      const key = `${l.utmSource}__${l.utmMedium || ""}__${l.utmCampaign || ""}`;
      tupleCount.set(key, (tupleCount.get(key) || 0) + 1);
    }

    const matchedEventIndexes = new Set<number>();

    const enriched = links.map((link) => {
      let visits = 0;
      let recentVisits24h = 0;
      let mobileVisits = 0;
      let conversions = 0;
      let sellerApplications = 0;
      let signups = 0;
      let orders = 0;
      let lastActivityMs = 0;
      const visitors = new Set<string>();

      const tupleKey = `${link.utmSource}__${link.utmMedium || ""}__${link.utmCampaign || ""}`;
      const isUniqueTuple = (tupleCount.get(tupleKey) || 0) === 1;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.utmSource !== link.utmSource) continue;
        if (link.utmMedium && ev.utmMedium !== link.utmMedium) continue;
        if (link.utmCampaign && ev.utmCampaign !== link.utmCampaign) continue;
        if (link.utmContent) {
          if (ev.utmContent) {
            if (ev.utmContent !== link.utmContent) continue;
          } else if (!isUniqueTuple) {
            continue;
          }
        }

        matchedEventIndexes.add(i);
        const evMs = ev.createdAt.getTime();
        if (evMs > lastActivityMs) lastActivityMs = evMs;
        if (ev.visitorId) visitors.add(ev.visitorId);

        if (ev.eventType === "VISIT") {
          visits++;
          if (evMs >= dayAgoMs) recentVisits24h++;
          if (ev.deviceType === "mobile") mobileVisits++;
        } else {
          conversions++;
          if (ev.eventType === "SELLER_APPLICATION") sellerApplications++;
          else if (ev.eventType === "SIGNUP") signups++;
          else if (ev.eventType === "ORDER") orders++;
        }
      }

      return {
        ...link,
        stats: {
          visits,
          recentVisits24h,
          uniqueVisitors: visitors.size,
          conversions,
          sellerApplications,
          signups,
          orders,
          conversionRate: visits > 0 ? Number(((conversions / visits) * 100).toFixed(1)) : 0,
          mobilePct: visits > 0 ? Math.round((mobileVisits / visits) * 100) : 0,
          lastActivityAt: lastActivityMs > 0 ? new Date(lastActivityMs).toISOString() : null,
        },
      };
    });

    // Aggregate unmatched events into "detectedLinks" so active untracked UTM traffic is surfaced
    type DetectedBucket = {
      utmSource: string;
      utmMedium: string | null;
      utmCampaign: string | null;
      utmContent: string | null;
      targetPath: string;
      visits: number;
      recentVisits24h: number;
      mobileVisits: number;
      conversions: number;
      sellerApplications: number;
      signups: number;
      orders: number;
      lastActivityMs: number;
      visitors: Set<string>;
    };

    const detectedMap = new Map<string, DetectedBucket>();

    for (let i = 0; i < events.length; i++) {
      if (matchedEventIndexes.has(i)) continue;
      const ev = events[i];
      if (!ev.utmSource) continue;

      const key = `${ev.utmSource}__${ev.utmMedium || ""}__${ev.utmCampaign || ""}__${ev.utmContent || ""}`;
      let b = detectedMap.get(key);
      if (!b) {
        b = {
          utmSource: ev.utmSource,
          utmMedium: ev.utmMedium || null,
          utmCampaign: ev.utmCampaign || null,
          utmContent: ev.utmContent || null,
          targetPath: ev.landingPath || "/",
          visits: 0,
          recentVisits24h: 0,
          mobileVisits: 0,
          conversions: 0,
          sellerApplications: 0,
          signups: 0,
          orders: 0,
          lastActivityMs: 0,
          visitors: new Set(),
        };
        detectedMap.set(key, b);
      }

      const evMs = ev.createdAt.getTime();
      if (evMs > b.lastActivityMs) b.lastActivityMs = evMs;
      if (ev.visitorId) b.visitors.add(ev.visitorId);
      if (ev.eventType === "VISIT") {
        b.visits++;
        if (evMs >= dayAgoMs) b.recentVisits24h++;
        if (ev.deviceType === "mobile") b.mobileVisits++;
        if (ev.landingPath && ev.landingPath !== "/register" && ev.landingPath !== "/login") {
          b.targetPath = ev.landingPath;
        }
      } else {
        b.conversions++;
        if (ev.eventType === "SELLER_APPLICATION") b.sellerApplications++;
        else if (ev.eventType === "SIGNUP") b.signups++;
        else if (ev.eventType === "ORDER") b.orders++;
      }
    }

    const detectedLinks = Array.from(detectedMap.values())
      .map((b) => ({
        utmSource: b.utmSource,
        utmMedium: b.utmMedium,
        utmCampaign: b.utmCampaign,
        utmContent: b.utmContent,
        targetPath: b.targetPath,
        fullUrl: buildUtmUrl({
          targetPath: b.targetPath,
          utmSource: b.utmSource,
          utmMedium: b.utmMedium,
          utmCampaign: b.utmCampaign,
          utmContent: b.utmContent,
        }),
        stats: {
          visits: b.visits,
          recentVisits24h: b.recentVisits24h,
          uniqueVisitors: b.visitors.size,
          conversions: b.conversions,
          sellerApplications: b.sellerApplications,
          signups: b.signups,
          orders: b.orders,
          conversionRate: b.visits > 0 ? Number(((b.conversions / b.visits) * 100).toFixed(1)) : 0,
          mobilePct: b.visits > 0 ? Math.round((b.mobileVisits / b.visits) * 100) : 0,
          lastActivityAt: b.lastActivityMs > 0 ? new Date(b.lastActivityMs).toISOString() : null,
        },
      }))
      .sort((a, b) => b.stats.visits - a.stats.visits || b.stats.conversions - a.stats.conversions);

    return res.json({
      range,
      items: enriched,
      detectedLinks,
    });
  } catch (err) {
    console.error("[adminListUtmLinksController]", err);
    return res.status(500).json({ error: "FAILED_TO_LIST_UTM_LINKS" });
  }
}

/**
 * POST /admin/utm/links
 */
export async function adminCreateUtmLinkController(req: Request, res: Response) {
  try {
    const body = req.body || {};
    const label = typeof body.label === "string" ? body.label.trim().slice(0, 120) : "";
    const utmSource = cleanSlugParam(body.utmSource, 60);
    const utmMedium = cleanSlugParam(body.utmMedium, 60);
    const utmCampaign = cleanSlugParam(body.utmCampaign, 80);
    const utmContent = cleanSlugParam(body.utmContent, 80);
    const utmTerm = cleanSlugParam(body.utmTerm, 80);
    const rawTarget = typeof body.targetPath === "string" ? body.targetPath.trim() : "/become-seller";
    const targetPath = rawTarget.startsWith("/") ? rawTarget.slice(0, 200) : `/${rawTarget.slice(0, 199)}`;
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 300) : null;

    if (!label || !utmSource) {
      return res.status(400).json({ error: "LABEL_AND_SOURCE_REQUIRED" });
    }

    const fullUrl = buildUtmUrl({
      targetPath,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
    });

    const createdById = (req as any).auth?.userId ?? null;

    const link = await prisma.utmLink.create({
      data: {
        label,
        targetPath,
        utmSource,
        utmMedium,
        utmCampaign,
        utmContent,
        utmTerm,
        fullUrl,
        notes,
        createdById,
      },
    });

    return res.status(201).json(link);
  } catch (err) {
    console.error("[adminCreateUtmLinkController]", err);
    return res.status(500).json({ error: "FAILED_TO_CREATE_UTM_LINK" });
  }
}

/**
 * DELETE /admin/utm/links/:id
 */
export async function adminDeleteUtmLinkController(req: Request, res: Response) {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: "INVALID_ID" });
    }

    await prisma.utmLink.delete({ where: { id } });
    return res.json({ ok: true });
  } catch (err: any) {
    if (err?.code === "P2025") {
      return res.status(404).json({ error: "LINK_NOT_FOUND" });
    }
    console.error("[adminDeleteUtmLinkController]", err);
    return res.status(500).json({ error: "FAILED_TO_DELETE_UTM_LINK" });
  }
}

/**
 * GET /admin/utm/export?range=30d
 */
export async function adminExportUtmCsvController(req: Request, res: Response) {
  try {
    const range = (req.query.range as string) || "30d";
    const since = getStartDate(range);

    const events = await prisma.utmEvent.findMany({
      where: since ? { createdAt: { gte: since } } : undefined,
      orderBy: { createdAt: "desc" },
      take: 5000,
    });

    const escapeCsv = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };

    const header = [
      "Date",
      "Type",
      "Source",
      "Medium",
      "Campagne",
      "Contenu",
      "Page",
      "Appareil",
      "Visiteur",
    ].join(",");

    const rows = events.map((e) =>
      [
        escapeCsv(e.createdAt.toISOString()),
        escapeCsv(e.eventType),
        escapeCsv(e.utmSource),
        escapeCsv(e.utmMedium),
        escapeCsv(e.utmCampaign),
        escapeCsv(e.utmContent),
        escapeCsv(e.landingPath),
        escapeCsv(e.deviceType),
        escapeCsv(e.visitorId),
      ].join(",")
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="colobane-utm-${range}.csv"`);
    return res.send([header, ...rows].join("\n"));
  } catch (err) {
    console.error("[adminExportUtmCsvController]", err);
    return res.status(500).json({ error: "EXPORT_FAILED" });
  }
}
