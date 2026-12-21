import { prisma } from "../../infrastructure/prisma/prismaClient";
import { sendExpoPush } from "./push/expoPushService";
import { sendEmail } from "../../infrastructure/email/resendProvider";
import { getEmailTemplate } from "../../infrastructure/email/templates/notificationTemplates";

interface SendNotificationInput {
  userId: number;
  type: string;
  title: string;
  message: string;
  metadata?: any;
  skipEmail?: boolean;
  /** Optional pre-fetched email to avoid an extra user.findUnique query */
  recipientEmail?: string | null;
}

export async function sendNotification(input: SendNotificationInput) {
  const notification = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  });

  // 📧 EMAIL
  if (!input.skipEmail) {
    try {
      const template = getEmailTemplate(input.type, input.metadata || {});
      if (template) {
        let email = input.recipientEmail;
        if (email === undefined) {
          const user = await prisma.user.findUnique({
            where: { id: input.userId },
            select: { email: true },
          });
          email = user?.email ?? null;
        }
        if (email) {
          await sendEmail({
            to: email,
            subject: template.subject,
            html: template.html,
          });
        }
      }
    } catch (err) {
      console.error("Email notification error:", err);
    }
  }

  // 🔔 PUSH (side effect)
  await sendExpoPush({
    userId: input.userId,
    title: input.title,
    body: input.message,
    data: {
      notificationId: notification.id,
      type: input.type,
      ...input.metadata,
    },
  });

  return notification;
}

/**
 * Broadcasts a notification to all ADMIN users in a single batched DB insert
 * (createMany) + parallel email/push delivery — eliminates 2N+1 queries.
 */
export async function broadcastToAdmins(
  type: string,
  title: string,
  message: string,
  metadata: any,
  options?: { skipEmail?: boolean }
): Promise<Set<string>> {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN" },
    select: { id: true, email: true },
  });
  const emailedAddresses = new Set<string>();
  if (admins.length === 0) return emailedAddresses;

  // 1 single DB insert for all admins instead of N sequential creates
  await prisma.notification.createMany({
    data: admins.map((admin) => ({
      userId: admin.id,
      type,
      title,
      message,
      ...(metadata !== undefined ? { metadata } : {}),
    })),
  });

  const template = !options?.skipEmail ? getEmailTemplate(type, metadata || {}) : null;

  await Promise.allSettled(
    admins.map(async (admin) => {
      if (template && admin.email) {
        try {
          await sendEmail({
            to: admin.email,
            subject: template.subject,
            html: template.html,
          });
          emailedAddresses.add(admin.email.trim().toLowerCase());
        } catch (err) {
          console.error(`[broadcastToAdmins] Email failed for admin ${admin.id}:`, err);
        }
      }

      try {
        await sendExpoPush({
          userId: admin.id,
          title,
          body: message,
          data: { type, ...metadata },
        });
      } catch (err) {
        console.error(`[broadcastToAdmins] Push failed for admin ${admin.id}:`, err);
      }
    })
  );

  return emailedAddresses;
}
