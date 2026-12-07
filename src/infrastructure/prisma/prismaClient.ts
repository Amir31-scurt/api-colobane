// src/infrastructure/prisma/prismaClient.ts
import { PrismaClient } from "@prisma/client";

function buildSafeDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;

  try {
    const url = new URL(raw);
    const isSupabasePooler = url.hostname.includes("pooler.supabase.com");

    // Cap per-process Prisma connection pool so we never exhaust Supabase's pooler limit
    if (!url.searchParams.has("connection_limit")) {
      url.searchParams.set(
        "connection_limit",
        process.env.PRISMA_CONNECTION_LIMIT || (isSupabasePooler ? "5" : "10")
      );
    }

    if (!url.searchParams.has("pool_timeout")) {
      url.searchParams.set("pool_timeout", "20");
    }

    // Ensure pgbouncer=true when using Supabase Transaction Mode (port 6543)
    if (isSupabasePooler && url.port === "6543" && !url.searchParams.has("pgbouncer")) {
      url.searchParams.set("pgbouncer", "true");
    }

    return url.toString();
  } catch {
    return raw;
  }
}

const globalForPrisma = globalThis as unknown as {
  __colobanePrisma?: PrismaClient;
  __colobanePrismaHooksRegistered?: boolean;
};

const safeUrl = buildSafeDatabaseUrl();

export const prisma =
  globalForPrisma.__colobanePrisma ??
  new PrismaClient(
    safeUrl
      ? {
          datasources: {
            db: { url: safeUrl },
          },
        }
      : undefined
  );

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__colobanePrisma = prisma;
}

if (!globalForPrisma.__colobanePrismaHooksRegistered) {
  globalForPrisma.__colobanePrismaHooksRegistered = true;

  const gracefulDisconnect = async () => {
    try {
      await prisma.$disconnect();
    } catch {
      // Ignore disconnect error during shutdown
    }
  };

  process.once("SIGINT", () => {
    gracefulDisconnect().finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    gracefulDisconnect().finally(() => process.exit(0));
  });
}
