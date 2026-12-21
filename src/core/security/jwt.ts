import type { SignOptions } from "jsonwebtoken";
import {
  createAccessToken,
  verifyAccessToken as verifyCanonicalAccessToken,
} from "../services/tokenService";

export type JwtPayload = {
  sub: string; // userId
  role: "CUSTOMER" | "USER" | "SELLER" | "ADMIN";
  type: "access";
};

/**
 * Thin compatibility wrapper delegating to the canonical tokenService.ts
 * so Admin, Seller, and Customer tokens always share one consistent secret & contract.
 */
export function signAccessToken(
  payload: Omit<JwtPayload, "type">,
  expiresIn?: SignOptions["expiresIn"]
): string {
  return createAccessToken(
    {
      id: Number(payload.sub),
      sub: payload.sub,
      role: payload.role,
      email: null,
      phone: "",
    },
    expiresIn
  );
}

export function verifyAccessToken(token: string): JwtPayload {
  const decoded = verifyCanonicalAccessToken(token);
  const sub = decoded.sub ?? String(decoded.id);
  if (!sub) throw new Error("TOKEN_MISSING_USER_ID");

  return {
    sub,
    role: decoded.role as JwtPayload["role"],
    type: "access",
  };
}
