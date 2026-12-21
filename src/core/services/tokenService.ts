// src/core/services/tokenService.ts
// Single canonical source of truth for all Colobane JWT access & refresh tokens.
import jwt from "jsonwebtoken";

const ACCESS_TOKEN_EXPIRES_IN = (process.env.JWT_ACCESS_EXPIRES_IN ||
  process.env.JWT_EXPIRES_IN ||
  "1h") as jwt.SignOptions["expiresIn"];
const REFRESH_TOKEN_EXPIRES_IN = (process.env.JWT_REFRESH_EXPIRES_IN ||
  "30d") as jwt.SignOptions["expiresIn"];

export interface JwtPayload {
  id: number;
  sub?: string;
  email: string | null;
  role: string;
  phone: string;
  type?: "access";
}

const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET || "";
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || "";

if (!JWT_ACCESS_SECRET || !JWT_REFRESH_SECRET) {
  console.error(
    "🔴 [tokenService] JWT secrets manquants ! Vérifiez JWT_ACCESS_SECRET et JWT_REFRESH_SECRET dans le .env."
  );
}

export function createAccessToken(
  payload: JwtPayload,
  expiresIn: jwt.SignOptions["expiresIn"] = ACCESS_TOKEN_EXPIRES_IN
): string {
  if (!JWT_ACCESS_SECRET) throw new Error("JWT_SECRETS_MISSING");

  return jwt.sign(
    {
      ...payload,
      sub: payload.sub ?? String(payload.id),
      type: "access",
    },
    JWT_ACCESS_SECRET,
    { expiresIn }
  );
}

export function createRefreshToken(payload: JwtPayload): string {
  if (!JWT_REFRESH_SECRET) throw new Error("JWT_SECRETS_MISSING");

  return jwt.sign(payload, JWT_REFRESH_SECRET, {
    expiresIn: REFRESH_TOKEN_EXPIRES_IN,
  });
}

export function verifyAccessToken(token: string): JwtPayload {
  if (!JWT_ACCESS_SECRET) throw new Error("JWT_SECRETS_MISSING");
  const decoded = jwt.verify(token, JWT_ACCESS_SECRET) as JwtPayload;
  if (decoded.type && decoded.type !== "access") {
    throw new Error("INVALID_TOKEN_TYPE");
  }
  return decoded;
}

export function verifyRefreshToken(token: string): JwtPayload {
  if (!JWT_REFRESH_SECRET) throw new Error("JWT_SECRETS_MISSING");
  return jwt.verify(token, JWT_REFRESH_SECRET) as JwtPayload;
}
