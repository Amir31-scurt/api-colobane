import { GoogleGenerativeAI } from "@google/generative-ai";

export const DEFAULT_WHATSAPP_PRODUCT_STOCK = 30;

export interface ExtractedWhatsAppProduct {
  name: string;
  description: string;
  price: number | null;
  categorySlug: string | null;
}

/**
 * Fast regex fallback to extract a price in FCFA (e.g. "15000", "15 000", "15.000", "15k", "15 000 FCFA").
 */
export function extractPricesFromText(text: string): number[] {
  if (!text) return [];
  const results: number[] = [];

  // Match "15k" or "15.5k"
  const kRegex = /\b(\d+(?:[.,]\d+)?)\s*k\b/gi;
  let m: RegExpExecArray | null;
  while ((m = kRegex.exec(text)) !== null) {
    const val = Math.round(parseFloat(m[1].replace(",", ".")) * 1000);
    if (val >= 500 && val <= 10_000_000) results.push(val);
  }

  // Match standard FCFA amounts like 15000, 15 000, 15.000, 15,000
  const cleaned = text.replace(kRegex, " ");
  const numRegex = /\b(\d{1,3}(?:[\s.,]\d{3})+|\d{3,7})\b/g;
  while ((m = numRegex.exec(cleaned)) !== null) {
    const digits = m[1].replace(/[\s.,]/g, "");
    const val = parseInt(digits, 10);
    // Ignore Senegal phone numbers (7x xxx xx xx) and years
    if (val >= 500 && val <= 10_000_000 && !(digits.length === 9 && digits.startsWith("7"))) {
      results.push(val);
    }
  }

  return results;
}

/**
 * Uses Gemini Vision + Text to generate a clean French product name,
 * short compelling description, price (if present), and best matching category slug.
 */
export async function extractProductFromWhatsAppPhoto(params: {
  imageBuffer: Buffer;
  mimeType: string;
  caption: string;
  brandName: string;
  categories: Array<{ id: number; name: string; slug: string }>;
}): Promise<ExtractedWhatsAppProduct> {
  const apiKey = process.env.GEMINI_API_KEY;
  const fallbackPrices = extractPricesFromText(params.caption);
  const fallbackPrice = fallbackPrices.length > 0 ? fallbackPrices[0] : null;

  if (!apiKey) {
    return {
      name: buildFallbackName(params.caption, params.brandName),
      description: `Article disponible chez ${params.brandName}. Qualité vérifiée, livraison rapide à Dakar.`,
      price: fallbackPrice,
      categorySlug: params.categories[0]?.slug ?? null,
    };
  }

  const categoryList = params.categories
    .slice(0, 30)
    .map((c) => `${c.slug} (${c.name})`)
    .join(", ");

  const prompt = `Tu es l'assistant catalogue de Colobane (marketplace e-commerce au Sénégal).
Un commerçant de la boutique "${params.brandName}" vient d'envoyer cette photo produit sur WhatsApp.
Légende / message du vendeur : "${params.caption || "(aucun texte)"}"

Catégories disponibles : ${categoryList || "general"}

Retourne STRICTEMENT un JSON valide (sans markdown, sans texte autour) avec cette structure exacte :
{
  "name": "Nom court, clair et vendeur du produit en français (3 à 7 mots max, sans prix dedans)",
  "description": "Petite description vendeuse en français de 1 à 2 phrases courtes (max 160 caractères), mettant en valeur le produit visible sur la photo.",
  "price": 15000,
  "categorySlug": "slug-le-plus-proche-de-la-liste"
}

Règles importantes :
- Si le message contient un prix en FCFA (ex: "15000", "15 000", "15k", "15.000f"), mets le nombre entier exact dans "price".
- Si AUCUN prix n'est mentionné dans le message, mets "price": null (n'invente JAMAIS un prix).
- Si le vendeur n'a pas donné de nom, décris précisément ce que tu vois sur la photo (ex: "Robe Bazin Brodé Bleu", "Sac à Main Cuir Noir", "Baskets Sport Blanches").
- Choisis "categorySlug" uniquement parmi les slugs fournis ci-dessus (ou null si aucun ne correspond).`;

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    });

    const result = await model.generateContent([
      {
        inlineData: {
          mimeType: params.mimeType || "image/jpeg",
          data: params.imageBuffer.toString("base64"),
        },
      },
      { text: prompt },
    ]);

    const raw = result.response.text()?.trim() || "";
    const parsed = JSON.parse(raw);

    const parsedPrice =
      typeof parsed.price === "number" && Number.isFinite(parsed.price) && parsed.price > 0
        ? Math.round(parsed.price)
        : fallbackPrice;

    const validSlug =
      typeof parsed.categorySlug === "string" &&
      params.categories.some((c) => c.slug === parsed.categorySlug)
        ? parsed.categorySlug
        : null;

    return {
      name:
        typeof parsed.name === "string" && parsed.name.trim().length >= 2
          ? parsed.name.trim().slice(0, 120)
          : buildFallbackName(params.caption, params.brandName),
      description:
        typeof parsed.description === "string" && parsed.description.trim().length >= 5
          ? parsed.description.trim().slice(0, 280)
          : `Article disponible chez ${params.brandName}. Livraison rapide à Dakar.`,
      price: parsedPrice,
      categorySlug: validSlug,
    };
  } catch (err) {
    console.error("[WhatsAppExtractor] Gemini Vision extraction failed:", err);
    return {
      name: buildFallbackName(params.caption, params.brandName),
      description: `Article disponible chez ${params.brandName}. Livraison rapide à Dakar.`,
      price: fallbackPrice,
      categorySlug: params.categories[0]?.slug ?? null,
    };
  }
}

function buildFallbackName(caption: string, brandName: string): string {
  const withoutPrice = (caption || "")
    .replace(/\b\d+(?:[.,]\d+)?\s*k\b/gi, "")
    .replace(/\b\d{1,3}(?:[\s.,]\d{3})+\b/g, "")
    .replace(/\b\d{3,7}\b/g, "")
    .replace(/\b(fcfa|cfa|f|prix)\b/gi, "")
    .replace(/[:\-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (withoutPrice.length >= 3) {
    return withoutPrice.charAt(0).toUpperCase() + withoutPrice.slice(1, 100);
  }
  return `Article ${brandName}`;
}
