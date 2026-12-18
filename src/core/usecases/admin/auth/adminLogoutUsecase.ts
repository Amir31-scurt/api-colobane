import { prisma } from "../../../../infrastructure/prisma/prismaClient";

export async function adminLogoutUsecase(actorId: number) {
  const now = new Date();

  await prisma.$transaction([
    prisma.refreshToken.updateMany({
      where: {
        userId: actorId,
        revoked: false,
        revokedAt: null,
      },
      data: {
        revoked: true,
        revokedAt: now,
      },
    }),
    prisma.auditLog.create({
      data: {
        action: "ADMIN_LOGOUT",
        actorId,
        entityType: "User",
        entityId: String(actorId),
        meta: { revokedAllSessions: true },
      },
    }),
  ]);

  return { ok: true };
}
