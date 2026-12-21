import crypto from "crypto";
import axios from "axios";
import { parseSenegalPhone } from "../../utils/senegalPhone";

const GRAPH_API_VERSION = process.env.WHATSAPP_API_VERSION || "v21.0";
const PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
const ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || "";
const APP_SECRET = process.env.WHATSAPP_APP_SECRET || "";
const APPROVAL_TEMPLATE_NAME =
  process.env.WHATSAPP_APPROVAL_TEMPLATE_NAME || "colobane_shop_approved";
const APPROVAL_TEMPLATE_LANG = process.env.WHATSAPP_APPROVAL_TEMPLATE_LANG || "fr";

export function isWhatsAppConfigured(): boolean {
  return Boolean(PHONE_NUMBER_ID && ACCESS_TOKEN);
}

/**
 * Verifies Meta X-Hub-Signature-256 HMAC header using raw request body.
 * Returns true if WHATSAPP_APP_SECRET is not set (dev convenience).
 */
export function verifyWhatsAppSignature(
  rawBody: string | undefined,
  signatureHeader: string | undefined
): boolean {
  if (!APP_SECRET) return true;
  if (!rawBody || !signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", APP_SECRET)
    .update(rawBody, "utf8")
    .digest("hex");

  const provided = signatureHeader.slice("sha256=".length);
  const expectedBuf = Buffer.from(expected, "hex");
  const providedBuf = Buffer.from(provided, "hex");

  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Normalizes a phone number into digits-only E.164 format expected by Meta (e.g. 221771234567).
 */
export function normalizeWhatsAppRecipient(rawPhone?: string | null): string | null {
  if (!rawPhone || !rawPhone.trim()) return null;
  const parsed = parseSenegalPhone(rawPhone);
  if (parsed.valid) {
    return parsed.e164.replace(/^\+/, "");
  }
  const digits = rawPhone.replace(/\D/g, "");
  return digits.length >= 9 ? digits : null;
}

/**
 * Exact Kolu shop-approval message (used as plain text fallback & reference for Meta template).
 */
export function buildShopApprovedMessage(userName: string, brandName: string): string {
  const cleanUser = userName?.trim() || "partenaire";
  const cleanBrand = brandName?.trim() || "votre boutique";

  return [
    `Bonjour ${cleanUser} / ${cleanBrand} 👋`,
    "",
    "Ici *Kolu* de Colobane 🇸🇳 Merci beaucoup d'avoir ouvert votre boutique chez nous !",
    "",
    "Vous pouvez ajouter vos produits encore plus facilement en 1 clic",
    "👉 https://mycolobane.com/seller/products",
    "",
    "💡 Petit coup de pouce lancement : si vous manquez de temps aujourd'hui, envoyez-moi simplement 3 photos + vos prix ici sur WhatsApp et je vous les mets en ligne sur votre boutique en quelques minutes gratuitement !",
    "",
    "Une fois vos premiers articles en ligne, on mettra votre boutique en avant sur nos réseaux 🔥",
  ].join("\n");
}

/**
 * Exact Kolu post-publication message sent after seller products go live.
 */
export function buildProductsPublishedMessage(params: {
  userName: string;
  brandSlug: string;
  products: Array<{ name: string; price: number }>;
}): string {
  const cleanUser = params.userName?.trim() || "partenaire";
  const itemsBlock = params.products
    .map((p) => `• *${p.name}* — ${Math.round(p.price).toLocaleString("fr-FR")} FCFA`)
    .join("\n");

  return [
    `C'est bon ${cleanUser}, vos produits sont en ligne ! 🎉`,
    "",
    itemsBlock,
    "",
    "Voici le lien de votre boutique :",
    `👉 https://www.mycolobane.com/brands/${params.brandSlug}`,
    "",
    "Dites-moi si tout est bon pour les noms et les prix (je peux ajuster tout de suite si besoin).",
    "",
    "Pensez à mettre le lien en Statut WhatsApp dès aujourd'hui pour vos clients 🔥",
  ].join("\n");
}

/**
 * Sends a free-form WhatsApp text message (works inside the 24h customer-service window).
 */
export async function sendWhatsAppText(rawPhone: string, body: string): Promise<boolean> {
  if (!isWhatsAppConfigured()) {
    console.warn("[WhatsApp] Skipped sendWhatsAppText — WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN missing.");
    return false;
  }

  const to = normalizeWhatsAppRecipient(rawPhone);
  if (!to) {
    console.warn("[WhatsApp] Invalid recipient phone:", rawPhone);
    return false;
  }

  try {
    await axios.post(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: {
          preview_url: true,
          body,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        timeout: 12000,
      }
    );
    return true;
  } catch (err: any) {
    console.error("[WhatsApp] sendWhatsAppText failed:", err?.response?.data || err?.message);
    return false;
  }
}

/**
 * Sends the shop approval notification via Meta Utility Template (required to initiate
 * an outbound conversation outside the 24h window), falling back to plain text if needed.
 */
export async function sendShopApprovedWhatsApp(params: {
  phone?: string | null;
  userName: string;
  brandName: string;
}): Promise<boolean> {
  if (!isWhatsAppConfigured() || !params.phone) return false;

  const to = normalizeWhatsAppRecipient(params.phone);
  if (!to) return false;

  const cleanUser = params.userName?.trim() || "partenaire";
  const cleanBrand = params.brandName?.trim() || "votre boutique";

  try {
    await axios.post(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "template",
        template: {
          name: APPROVAL_TEMPLATE_NAME,
          language: { code: APPROVAL_TEMPLATE_LANG },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: cleanUser },
                { type: "text", text: cleanBrand },
              ],
            },
          ],
        },
      },
      {
        headers: {
          Authorization: `Bearer ${ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        timeout: 12000,
      }
    );
    return true;
  } catch (templateErr: any) {
    console.warn(
      "[WhatsApp] Approval template failed, trying text fallback:",
      templateErr?.response?.data?.error?.message || templateErr?.message
    );
    return sendWhatsAppText(to, buildShopApprovedMessage(cleanUser, cleanBrand));
  }
}

/**
 * Downloads a media asset (image or audio) from Meta WhatsApp Cloud API.
 */
export async function downloadWhatsAppMedia(
  mediaId: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!ACCESS_TOKEN) {
    throw new Error("WHATSAPP_ACCESS_TOKEN_MISSING");
  }

  // Step 1: Retrieve temporary media download URL
  const metaRes = await axios.get<{ url: string; mime_type?: string }>(
    `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(mediaId)}`,
    {
      headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
      timeout: 12000,
    }
  );

  const mediaUrl = metaRes.data?.url;
  const mimeType = metaRes.data?.mime_type || "image/jpeg";
  if (!mediaUrl) {
    throw new Error("WHATSAPP_MEDIA_URL_MISSING");
  }

  // Step 2: Download binary buffer
  const binaryRes = await axios.get<ArrayBuffer>(mediaUrl, {
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
    responseType: "arraybuffer",
    timeout: 20000,
  });

  return {
    buffer: Buffer.from(binaryRes.data),
    mimeType,
  };
}
