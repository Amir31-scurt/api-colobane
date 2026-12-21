import { Request, Response } from "express";
import { prisma } from "../../prisma/prismaClient";
import { uploadImage } from "../../files/uploadConfig";
import { parseSenegalPhone } from "../../../utils/senegalPhone";
import {
  buildProductsPublishedMessage,
  downloadWhatsAppMedia,
  sendWhatsAppText,
  verifyWhatsAppSignature,
} from "../../whatsapp/whatsappCloudService";
import {
  DEFAULT_WHATSAPP_PRODUCT_STOCK,
  extractProductFromWhatsAppPhoto,
  extractPricesFromText,
} from "../../../core/services/whatsappProductExtractor";
import { transcribeKoluVoice } from "../../../core/services/geminiExtract";

interface PendingPhoto {
  imageUrl: string;
  name: string;
  description: string;
  categoryId: number | null;
  receivedAt: number;
}

interface PublishedBatch {
  userName: string;
  brandSlug: string;
  products: Array<{ name: string; price: number }>;
  timer: NodeJS.Timeout;
}

const PENDING_TTL_MS = 15 * 60 * 1000; // 15 minutes
const BATCH_DEBOUNCE_MS = 4500; // Group rapid multi-photo uploads into 1 clean reply
const PROMPT_DEBOUNCE_MS = 3000;

// In-memory state (dedup + pending photos awaiting prices + batched confirmation)
const processedMessageIds = new Map<string, number>();
const pendingPhotosByPhone = new Map<string, PendingPhoto[]>();
const pendingPromptTimers = new Map<string, NodeJS.Timeout>();
const publishedBatches = new Map<string, PublishedBatch>();

function markMessageProcessed(messageId: string): boolean {
  const now = Date.now();
  // Prune old IDs (> 30m)
  if (processedMessageIds.size > 500) {
    for (const [id, ts] of processedMessageIds.entries()) {
      if (now - ts > 30 * 60 * 1000) processedMessageIds.delete(id);
    }
  }
  if (processedMessageIds.has(messageId)) return false;
  processedMessageIds.set(messageId, now);
  return true;
}

function slugifyProductName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || "produit"}-${suffix}`;
}

function getExtensionFromMime(mimeType: string): string {
  if (mimeType.includes("png")) return ".png";
  if (mimeType.includes("webp")) return ".webp";
  return ".jpg";
}

/**
 * Matches an incoming WhatsApp sender phone against an APPROVED Brand
 * (checks brand.whatsappNumber, brand.phone, and owner.phone across Senegal formats).
 */
async function findApprovedSellerByPhone(rawFrom: string) {
  const parsed = parseSenegalPhone(rawFrom);
  const rawDigits = rawFrom.replace(/\D/g, "");
  const candidates = new Set<string>([rawFrom, rawDigits]);

  if (parsed.valid) {
    candidates.add(parsed.e164); // +22177...
    candidates.add(parsed.normalized); // 77...
    candidates.add(`221${parsed.normalized}`); // 22177...
  } else if (rawDigits.startsWith("221") && rawDigits.length === 12) {
    const local = rawDigits.slice(3);
    candidates.add(local);
    candidates.add(`+${rawDigits}`);
  }

  const phoneList = Array.from(candidates);

  return prisma.brand.findFirst({
    where: {
      approvalStatus: "APPROVED",
      isActive: true,
      OR: [
        { whatsappNumber: { in: phoneList } },
        { phone: { in: phoneList } },
        { owner: { phone: { in: phoneList } } },
      ],
    },
    include: {
      owner: { select: { id: true, name: true, phone: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

function queuePublishedNotification(params: {
  phone: string;
  userName: string;
  brandSlug: string;
  product: { name: string; price: number };
}) {
  const existing = publishedBatches.get(params.phone);
  if (existing) {
    clearTimeout(existing.timer);
    existing.products.push(params.product);
    existing.timer = setTimeout(async () => {
      publishedBatches.delete(params.phone);
      const msg = buildProductsPublishedMessage({
        userName: existing.userName,
        brandSlug: existing.brandSlug,
        products: existing.products,
      });
      await sendWhatsAppText(params.phone, msg);
    }, BATCH_DEBOUNCE_MS);
    return;
  }

  const batch: PublishedBatch = {
    userName: params.userName,
    brandSlug: params.brandSlug,
    products: [params.product],
    timer: setTimeout(async () => {
      publishedBatches.delete(params.phone);
      const msg = buildProductsPublishedMessage({
        userName: batch.userName,
        brandSlug: batch.brandSlug,
        products: batch.products,
      });
      await sendWhatsAppText(params.phone, msg);
    }, BATCH_DEBOUNCE_MS),
  };

  publishedBatches.set(params.phone, batch);
}

async function createSellerProduct(params: {
  brandId: number;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  categoryId: number | null;
}) {
  return prisma.product.create({
    data: {
      brandId: params.brandId,
      name: params.name,
      slug: slugifyProductName(params.name),
      description: params.description,
      imageUrl: params.imageUrl,
      price: params.price,
      stock: DEFAULT_WHATSAPP_PRODUCT_STOCK, // Always 30 in stock
      isActive: true,
      images: {
        create: [{ url: params.imageUrl, position: 0 }],
      },
      ...(params.categoryId
        ? { categories: { connect: [{ id: params.categoryId }] } }
        : {}),
    },
  });
}

async function handleIncomingSellerMessage(message: any) {
  const messageId = message?.id;
  const from = message?.from;
  const type = message?.type;

  if (!messageId || !from || !markMessageProcessed(messageId)) return;

  // Coexistence safety: only process messages from APPROVED Colobane sellers.
  // Regular customer chats stay 100% untouched for the human team on WhatsApp Business.
  const brand = await findApprovedSellerByPhone(from);
  if (!brand) return;

  const sellerName = brand.owner?.name || brand.name;

  // ── 1. IMAGE MESSAGE (Photo + optional caption) ───────────────────────────
  if (type === "image" && message.image?.id) {
    const caption = String(message.image?.caption || "").trim();

    const [{ buffer, mimeType }, categories] = await Promise.all([
      downloadWhatsAppMedia(message.image.id),
      prisma.category.findMany({
        where: { isGlobal: true },
        select: { id: true, name: true, slug: true },
      }),
    ]);

    const ext = getExtensionFromMime(mimeType);
    const key = `products/wa-${brand.id}-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`;
    const imageUrl = await uploadImage(buffer, key, mimeType);

    const extracted = await extractProductFromWhatsAppPhoto({
      imageBuffer: buffer,
      mimeType,
      caption,
      brandName: brand.name,
      categories,
    });

    const matchedCategory = extracted.categorySlug
      ? categories.find((c) => c.slug === extracted.categorySlug) ?? null
      : null;

    // Case A: Caption already includes a price -> publish immediately with stock = 30
    if (extracted.price && extracted.price > 0) {
      const created = await createSellerProduct({
        brandId: brand.id,
        name: extracted.name,
        description: extracted.description,
        price: extracted.price,
        imageUrl,
        categoryId: matchedCategory?.id ?? null,
      });

      queuePublishedNotification({
        phone: from,
        userName: sellerName,
        brandSlug: brand.slug,
        product: { name: created.name, price: created.price },
      });
      return;
    }

    // Case B: Photo sent without price -> hold in pending queue and ask once after short debounce
    const now = Date.now();
    const existingPending = (pendingPhotosByPhone.get(from) || []).filter(
      (p) => now - p.receivedAt < PENDING_TTL_MS
    );

    existingPending.push({
      imageUrl,
      name: extracted.name,
      description: extracted.description,
      categoryId: matchedCategory?.id ?? null,
      receivedAt: now,
    });
    pendingPhotosByPhone.set(from, existingPending);

    const oldTimer = pendingPromptTimers.get(from);
    if (oldTimer) clearTimeout(oldTimer);

    pendingPromptTimers.set(
      from,
      setTimeout(async () => {
        pendingPromptTimers.delete(from);
        const list = pendingPhotosByPhone.get(from);
        if (!list || list.length === 0) return;

        const count = list.length;
        const prompt =
          count === 1
            ? `Photo bien reçue 📸 (*${list[0].name}*). Envoyez-moi simplement le prix en FCFA et je la mets en ligne tout de suite !`
            : `${count} photos bien reçues 📸 ! Envoyez-moi simplement les ${count} prix en FCFA dans l'ordre (ex : 15000, 12000...) et je les mets en ligne tout de suite !`;

        await sendWhatsAppText(from, prompt);
      }, PROMPT_DEBOUNCE_MS)
    );
    return;
  }

  // ── 2. TEXT OR VOICE MESSAGE (Only act if seller has pending photos awaiting prices!) ──
  const now = Date.now();
  const pending = (pendingPhotosByPhone.get(from) || []).filter(
    (p) => now - p.receivedAt < PENDING_TTL_MS
  );

  // Coexistence safety: if no pending photos, stay silent so human chats continue undisturbed
  if (pending.length === 0) return;

  let messageText = "";
  if (type === "text" && message.text?.body) {
    messageText = String(message.text.body).trim();
  } else if (type === "audio" && message.audio?.id) {
    try {
      const { buffer, mimeType } = await downloadWhatsAppMedia(message.audio.id);
      const transcribed = await transcribeKoluVoice(buffer, mimeType);
      messageText = transcribed.transcript || "";
    } catch (err) {
      console.error("[WhatsApp] Voice transcription failed:", err);
      return;
    }
  } else {
    return;
  }

  const prices = extractPricesFromText(messageText);
  if (prices.length === 0) return;

  // Cancel any pending "send me the price" prompt
  const promptTimer = pendingPromptTimers.get(from);
  if (promptTimer) {
    clearTimeout(promptTimer);
    pendingPromptTimers.delete(from);
  }

  pendingPhotosByPhone.delete(from);

  // Match each pending photo to its price (if 1 price given for multiple photos, apply to all)
  const published: Array<{ name: string; price: number }> = [];
  for (let i = 0; i < pending.length; i++) {
    const photo = pending[i];
    const price = prices[i] ?? prices[prices.length - 1];
    if (!price || price <= 0) continue;

    const created = await createSellerProduct({
      brandId: brand.id,
      name: photo.name,
      description: photo.description,
      price,
      imageUrl: photo.imageUrl,
      categoryId: photo.categoryId,
    });
    published.push({ name: created.name, price: created.price });
  }

  if (published.length > 0) {
    const reply = buildProductsPublishedMessage({
      userName: sellerName,
      brandSlug: brand.slug,
      products: published,
    });
    await sendWhatsAppText(from, reply);
  }
}

/**
 * GET /api/whatsapp/webhook — Meta Webhook verification challenge
 */
export function verifyWhatsAppWebhookController(req: Request, res: Response) {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === "subscribe" && expectedToken && token === expectedToken) {
    return res.status(200).send(String(challenge || ""));
  }

  return res.status(403).json({ error: "WEBHOOK_VERIFICATION_FAILED" });
}

/**
 * POST /api/whatsapp/webhook — Receives WhatsApp Cloud API & Coexistence events
 */
export function receiveWhatsAppWebhookController(req: Request, res: Response) {
  const signature = req.headers["x-hub-signature-256"] as string | undefined;
  const rawBody = (req as any).rawBody as string | undefined;

  if (!verifyWhatsAppSignature(rawBody, signature)) {
    return res.status(401).json({ error: "INVALID_SIGNATURE" });
  }

  // Acknowledge immediately (< 5s Meta requirement)
  res.status(200).json({ status: "received" });

  const entries = req.body?.entry;
  if (!Array.isArray(entries)) return;

  for (const entry of entries) {
    const changes = entry?.changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      const value = change?.value;
      const messages = value?.messages;
      if (!Array.isArray(messages)) continue;

      for (const message of messages) {
        handleIncomingSellerMessage(message).catch((err) => {
          console.error("[WhatsAppWebhook] Error processing message:", err);
        });
      }
    }
  }
}
