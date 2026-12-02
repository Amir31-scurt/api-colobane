import type { Response } from "express";
import { prisma } from "../../../prisma/prismaClient";
import { AuthRequest } from "../../middlewares/authMiddleware";
import { uploadImage } from "../../../files/uploadConfig";
import multer from "multer";
import slugify from "slugify";
import { parseSenegalPhone } from "../../../../utils/senegalPhone";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
export const uploadMiddleware = upload.single("logo");

/**
 * GET /api/brands/seller/me
 * Returns the brand owned by the current user
 */
export async function getMyBrandController(req: AuthRequest, res: Response) {
  try {
    const ownerId = (req as any).auth?.userId;
    if (!ownerId) return res.status(401).json({ error: "Non autorisé" });
    const brand = await prisma.brand.findFirst({
      where: { ownerId },
      include: {
        categories: true,
        location: true,
        _count: { select: { products: true } },
      },
    });

    if (!brand) {
      return res.status(404).json({ error: "Vous n'avez pas encore de boutique." });
    }

    return res.json(brand);
  } catch (err: any) {
    console.error("[getMyBrand]", err);
    return res.status(500).json({ error: "Erreur interne" });
  }
}

/**
 * PATCH /api/brands/seller/me
 * Owner updates their brand: name, description, colors, template, bannerUrl
 */
export async function updateMyBrandController(req: AuthRequest, res: Response) {
  try {
    const ownerId = (req as any).auth?.userId;
    if (!ownerId) return res.status(401).json({ error: "Non autorisé" });
    const brand = await prisma.brand.findFirst({
      where: { ownerId },
    });

    if (!brand) {
      return res.status(404).json({ error: "Vous n'avez pas encore de boutique." });
    }

    const allowed = ["name", "description", "phone", "whatsappNumber", "primaryColor", "secondaryColor", "website", "template"];
    const updates: Record<string, any> = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    if (updates.phone && String(updates.phone).trim() !== "") {
      const parsedPhone = parseSenegalPhone(updates.phone);
      if (!parsedPhone.valid) {
        return res.status(400).json({ error: parsedPhone.error, message: parsedPhone.error });
      }
      updates.phone = parsedPhone.e164;
    }

    if (updates.whatsappNumber && String(updates.whatsappNumber).trim() !== "") {
      const parsedWa = parseSenegalPhone(updates.whatsappNumber);
      if (!parsedWa.valid) {
        return res.status(400).json({ error: parsedWa.error, message: parsedWa.error });
      }
      updates.whatsappNumber = parsedWa.e164;
    }

    if (updates.name && updates.name !== brand.name) {
      let baseSlug = slugify(updates.name, { lower: true, strict: true });
      let newSlug = baseSlug;

      let counter = 1;
      while (await prisma.brand.findUnique({ where: { slug: newSlug } })) {
          newSlug = `${baseSlug}-${counter}`;
          counter++;
      }
      updates.slug = newSlug;
    }

    // Logo upload if file attached
    if (req.file) {
      const ext = req.file.originalname.split(".").pop() || "jpg";
      const key = `logos/${brand.id}-${Date.now()}.${ext}`;
      const logoUrl = await uploadImage(req.file.buffer, key, req.file.mimetype);
      updates.logoUrl = logoUrl;
    }

    const updated = await prisma.brand.update({
      where: { id: brand.id },
      data: updates,
    });

    return res.json(updated);
  } catch (err: any) {
    console.error("[updateMyBrand]", err);
    return res.status(500).json({ error: "Erreur interne" });
  }
}
