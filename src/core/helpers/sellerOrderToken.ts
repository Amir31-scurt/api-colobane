import jwt from "jsonwebtoken";

const PURPOSE = "SELLER_ORDER_MAGIC" as const;

export interface SellerOrderMagicPayload {
  purpose: typeof PURPOSE;
  orderId: number;
  brandId: number;
}

function getSigningSecret(): string {
  const secret = process.env.JWT_SECRET || process.env.JWT_REFRESH_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET_NOT_CONFIGURED");
  }
  return secret;
}

export function signSellerOrderToken(orderId: number, brandId: number): string {
  const payload: SellerOrderMagicPayload = {
    purpose: PURPOSE,
    orderId,
    brandId,
  };
  return jwt.sign(payload, getSigningSecret(), { expiresIn: "14d" });
}

export function verifySellerOrderToken(token: string): SellerOrderMagicPayload | null {
  try {
    const decoded = jwt.verify(token, getSigningSecret()) as Partial<SellerOrderMagicPayload>;
    if (
      decoded?.purpose !== PURPOSE ||
      typeof decoded.orderId !== "number" ||
      typeof decoded.brandId !== "number"
    ) {
      return null;
    }
    return {
      purpose: PURPOSE,
      orderId: decoded.orderId,
      brandId: decoded.brandId,
    };
  } catch {
    return null;
  }
}

export function buildSellerOrderMagicUrl(orderId: number, brandId: number): string {
  const base = (
    process.env.FRONTEND_URL ||
    process.env.CLIENT_URL ||
    "https://mycolobane.com"
  ).replace(/\/+$/, "");
  const token = signSellerOrderToken(orderId, brandId);
  return `${base}/s/order/${encodeURIComponent(token)}`;
}

export function normalizeSenegalWhatsAppDigits(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.length === 9) return `221${digits}`;
  if (digits.startsWith("00221")) return digits.slice(2);
  return digits;
}
