import { prisma } from "../../../../infrastructure/prisma/prismaClient";
import slugify from "slugify";

interface AdminVariantInput {
  name: string;
  price?: number;
  stock: number;
  option1?: string;
  option2?: string;
  option3?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
}

export interface AdminCreateProductInput {
  actorId: number;
  brandId: number;
  categoryId: number;
  name: string;
  description?: string;
  price: number;
  stock: number;
  imageUrl: string;
  thumbnailUrl?: string;
  isActive?: boolean;
  variants?: AdminVariantInput[];
}

export async function adminCreateProductUsecase(input: AdminCreateProductInput) {
  const [brand, category] = await Promise.all([
    prisma.brand.findUnique({ where: { id: input.brandId }, select: { id: true, name: true } }),
    prisma.category.findUnique({ where: { id: input.categoryId }, select: { id: true, name: true } }),
  ]);

  if (!brand) {
    throw new Error("BRAND_NOT_FOUND");
  }
  if (!category) {
    throw new Error("CATEGORY_NOT_FOUND");
  }

  const baseSlug = slugify(input.name, { lower: true, strict: true }) || "produit";
  const slug = `${baseSlug}-${Date.now()}`;

  const product = await prisma.product.create({
    data: {
      name: input.name.trim(),
      slug,
      description: input.description?.trim() || null,
      price: input.price,
      stock: input.stock,
      imageUrl: input.imageUrl,
      thumbnailUrl: input.thumbnailUrl ?? null,
      brandId: input.brandId,
      isActive: input.isActive ?? true,
      categories: {
        connect: { id: input.categoryId },
      },
      ...(input.variants && input.variants.length > 0 && {
        variants: {
          create: input.variants.map((v) => ({
            name: v.name,
            price: v.price ?? null,
            stock: v.stock,
            option1: v.option1,
            option2: v.option2,
            option3: v.option3,
            imageUrl: v.imageUrl ?? null,
            thumbnailUrl: v.thumbnailUrl ?? null,
          })),
        },
      }),
    },
    include: {
      brand: { select: { id: true, name: true, slug: true } },
      categories: { select: { id: true, name: true, slug: true } },
    },
  });

  await prisma.auditLog.create({
    data: {
      action: "PRODUCT_CREATED",
      actorId: input.actorId,
      entityType: "Product",
      entityId: product.id.toString(),
      meta: {
        createdByAdmin: true,
        brandId: brand.id,
        brandName: brand.name,
        categoryId: category.id,
        name: product.name,
        price: product.price,
      },
    },
  });

  return product;
}
