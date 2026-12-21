// src/core/usecases/auth/resetPasswordUsecase
import { prisma } from "../../../infrastructure/prisma/prismaClient";
import bcrypt from "bcryptjs";
import crypto from "crypto";

export async function resetPasswordUsecase(token: string, newPassword: string) {
  const cleanToken = typeof token === "string" ? token.trim() : "";
  if (!cleanToken) {
    throw new Error("INVALID_OR_EXPIRED_TOKEN");
  }

  if (typeof newPassword !== "string" || newPassword.length < 8) {
    throw new Error("WEAK_PASSWORD");
  }

  const hashedToken = crypto.createHash("sha256").update(cleanToken).digest("hex");

  // Match hashed token (plus legacy plaintext during 1h transition window)
  const user = await prisma.user.findFirst({
    where: {
      resetPasswordToken: { in: [hashedToken, cleanToken] },
      resetPasswordExpiresAt: {
        gt: new Date()
      }
    }
  });

  if (!user || user.isBlocked) {
    throw new Error("INVALID_OR_EXPIRED_TOKEN");
  }

  const hashed = await bcrypt.hash(newPassword, 10);
  const now = new Date();

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashed,
        resetPasswordToken: null,
        resetPasswordExpiresAt: null
      }
    }),
    // Revoke all active refresh tokens so any hijacked session is terminated
    prisma.refreshToken.updateMany({
      where: { userId: user.id, revoked: false },
      data: { revoked: true, revokedAt: now }
    })
  ]);
}
