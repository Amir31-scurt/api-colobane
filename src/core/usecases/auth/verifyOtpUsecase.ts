import { createAccessToken, createRefreshToken } from "../../services/tokenService";
import { prisma } from "../../../infrastructure/prisma/prismaClient";

export async function verifyOtpUseCase(phone: string, code: string) {
  const user = await prisma.user.findUnique({ where: { phone } });
  if (!user) throw new Error("USER_NOT_FOUND");
  if (user.isBlocked) throw new Error("USER_BLOCKED");

  const otp = await prisma.oTPCode.findFirst({
    where: {
      userId: user.id,
      code,
      used: false,
      expiresAt: { gt: new Date() },
    },
  });

  if (!otp) throw new Error("OTP_INVALID");

  const payload = {
    id: user.id,
    email: user.email,
    role: user.role,
    phone: user.phone,
  };

  const accessToken = createAccessToken(payload);
  const refreshToken = createRefreshToken(payload);
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);

  await prisma.$transaction([
    prisma.oTPCode.update({
      where: { id: otp.id },
      data: { used: true },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: { isActive: true, phoneVerified: true },
    }),
    prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId: user.id,
        expiresAt,
      },
    }),
  ]);

  return {
    accessToken,
    refreshToken,
  };
}
