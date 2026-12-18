import { prisma } from "../../../../infrastructure/prisma/prismaClient";

export async function adminToggleUserBlockUsecase(params: {
  actorId: number;
  userId: number;
  isBlocked: boolean;
}) {
  const { actorId, userId, isBlocked } = params;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("USER_NOT_FOUND");

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      isBlocked
    },
  });

  // Immediately revoke all active sessions when blocking an account
  if (isBlocked) {
    await prisma.refreshToken.updateMany({
      where: { userId, revoked: false },
      data: { revoked: true, revokedAt: new Date() },
    });
  }

  await prisma.auditLog.create({
    data: {
      action: isBlocked ? "USER_BLOCKED" : "USER_UNBLOCKED",
      actorId,
      entityType: "User",
      entityId: String(userId),
      meta: { from: user.isBlocked, to: isBlocked },
    },
  });

  return updated;
}
