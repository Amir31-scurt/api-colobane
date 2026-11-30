// src/core/usecases/products/searchProductsUsecase
import { prisma } from "../../../infrastructure/prisma/prismaClient";

export async function searchProductsUsecase(q: string) {
  const now = new Date();
  return prisma.product.findMany({
    where: {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } }
      ]
    },
    include: {
      images: true,
      promotions: {
        where: {
          isActive: true,
          startsAt: { lte: now },
          endsAt: { gte: now },
        },
        select: {
          id: true,
          name: true,
          discountType: true,
          discountValue: true,
          startsAt: true,
          endsAt: true,
          isActive: true,
        },
      },
      brand: {
        include: {
          owner: {
            select: {
              id: true,
              name: true,
              phone: true
            }
          }
        }
      }
    }
  });
}
