// src/core/usecases/auth/refreshTokenUsecase
import { prisma } from "../../../infrastructure/prisma/prismaClient";
import {
  verifyRefreshToken,
  createAccessToken,
  createRefreshToken
} from "../../services/tokenService";

export async function refreshTokenUsecase(refreshToken: string) {
  // Vérifier s'il existe en base et non révoqué/expiré
  const stored = await prisma.refreshToken.findUnique({
    where: { token: refreshToken },
    include: { user: true }
  });

  if (!stored) {
    throw new Error("INVALID_REFRESH_TOKEN");
  }

  // Reuse detection: replay of an already-revoked token signals possible hijacking.
  // Immediately revoke ALL active refresh tokens for this user.
  if (stored.revoked || stored.revokedAt) {
    const now = new Date();
    await prisma.refreshToken.updateMany({
      where: {
        userId: stored.userId,
        revoked: false,
      },
      data: {
        revoked: true,
        revokedAt: now,
      },
    });
    throw new Error("INVALID_REFRESH_TOKEN");
  }

  if (stored.expiresAt < new Date()) {
    throw new Error("INVALID_REFRESH_TOKEN");
  }

  // Block refresh immediately if account was suspended
  if (stored.user?.isBlocked) {
    await prisma.refreshToken.updateMany({
      where: { userId: stored.userId, revoked: false },
      data: { revoked: true, revokedAt: new Date() },
    });
    throw new Error("USER_BLOCKED");
  }

  const payload = verifyRefreshToken(refreshToken);

  const newPayload = {
    id: stored.user?.id ?? payload.id,
    email: stored.user?.email ?? payload.email,
    role: stored.user?.role ?? payload.role,
    phone: stored.user?.phone ?? payload.phone
  };

  const isPrivilegedRole = newPayload.role === "ADMIN" || newPayload.role === "SELLER";
  const newAccessToken = createAccessToken(newPayload, isPrivilegedRole ? "30m" : undefined);
  const newRefreshToken = createRefreshToken(newPayload);

  const newExpiresAt = new Date();
  newExpiresAt.setDate(newExpiresAt.getDate() + 30);

  // Révoquer l'ancien token + ajouter le nouveau atomiquement
  await prisma.$transaction([
    prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revoked: true, revokedAt: new Date() }
    }),
    prisma.refreshToken.create({
      data: {
        token: newRefreshToken,
        userId: stored.userId,
        expiresAt: newExpiresAt
      }
    })
  ]);

  return { accessToken: newAccessToken, refreshToken: newRefreshToken };
}
