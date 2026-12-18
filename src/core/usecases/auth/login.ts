import { prisma } from "../../../infrastructure/prisma/prismaClient";
import bcrypt from "bcryptjs";
import { createAccessToken, createRefreshToken } from "../../services/tokenService";

interface LoginInput {
  identifier: string; // can be email or phone
  password: string;
}

export async function loginUser(input: LoginInput) {
  const cleanIdentifier = input.identifier ? input.identifier.trim() : "";
  const isEmail = cleanIdentifier.includes('@');

  // Build all possible phone variants to search
  const rawDigits = cleanIdentifier.replace(/[\s\-\+\(\)]/g, '');
  const withoutPrefix = rawDigits.startsWith('221') ? rawDigits.slice(3) : rawDigits;
  const withPrefix = rawDigits.startsWith('221') ? rawDigits : `221${rawDigits}`;
  const withPlusPrefix = `+${withPrefix}`;

  const user = await prisma.user.findFirst({
    where: isEmail
      ? { email: { equals: cleanIdentifier, mode: 'insensitive' } }
      : {
          OR: [
            { phone: cleanIdentifier },
            { phone: rawDigits },
            { phone: withPrefix },
            { phone: withPlusPrefix },
            { phone: withoutPrefix },
          ],
        },
  });

  if (!user) {
    throw new Error("INVALID_CREDENTIALS");
  }

  if (user.isBlocked) {
    throw new Error("USER_BLOCKED");
  }

  if (!user.password) {
    throw new Error("INVALID_CREDENTIALS");
  }

  const match = await bcrypt.compare(input.password, user.password);
  if (!match) {
    throw new Error("INVALID_CREDENTIALS");
  }

  // Create token with format compatible with requireAuth middleware
  // Must include: sub (userId), role, type: "access"
  // Create token using centralized service
  const token = createAccessToken({
      id: user.id,
      email: user.email, // can be null
      role: user.role,
      phone: user.phone
  });

  const refreshToken = createRefreshToken({
      id: user.id,
      email: user.email,
      role: user.role,
      phone: user.phone
  });

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);

  await prisma.refreshToken.create({
    data: {
      token: refreshToken,
      userId: user.id,
      expiresAt
    }
  });

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      createdAt: user.createdAt
    },
    token,
    refreshToken
  };
}
