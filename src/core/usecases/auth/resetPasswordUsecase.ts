// src/core/usecases/auth/resetPasswordUsecase
import { prisma } from "../../../infrastructure/prisma/prismaClient";
import bcrypt from "bcrypt";

export async function resetPasswordUsecase(token: string, newPassword: string) {
  const user = await prisma.user.findFirst({
    where: {
      resetPasswordToken: token,
      resetPasswordExpiresAt: {
        gt: new Date()
      }
    }
  });

  if (!user) {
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
