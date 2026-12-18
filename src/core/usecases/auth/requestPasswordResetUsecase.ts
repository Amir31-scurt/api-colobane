// src/core/usecases/auth/requestPasswordResetUsecase
import { prisma } from "../../../infrastructure/prisma/prismaClient";
import { sendEmail } from "../../../infrastructure/email/resendProvider";
import { resetPasswordTemplate } from "../../../infrastructure/email/templates/resetPasswordTemplate";
import crypto from "crypto";

export async function requestPasswordResetUsecase(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return;

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail }
  });

  if (!user || !user.email || user.isBlocked) {
    // Ne révèle pas l'existence ni le statut du compte
    return;
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const hashedToken = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + 1); // valable 1h

  await prisma.user.update({
    where: { id: user.id },
    data: {
      resetPasswordToken: hashedToken,
      resetPasswordExpiresAt: expiresAt
    }
  });

  // Toujours construire l'URL depuis la configuration serveur (jamais depuis Host/Origin)
  const frontendUrl = (process.env.FRONTEND_URL || "https://mycolobane.com").replace(/\/+$/, "");
  const resetLink = `${frontendUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

  await sendEmail({
    to: user.email,
    subject: "Réinitialisation de votre mot de passe – Colobane",
    html: resetPasswordTemplate(resetLink),
  });
}
