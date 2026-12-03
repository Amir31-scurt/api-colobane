import { Request, Response } from "express";
import { adminListProductsUsecase } from "../../../../core/usecases/admin/products/adminListProductsUsecase";
import { adminUpdateProductUsecase } from "../../../../core/usecases/admin/products/adminUpdateProductUsecase";
import { adminToggleProductActiveUsecase } from "../../../../core/usecases/admin/products/adminToggleProductActiveUsecase";
import { adminCreateProductUsecase } from "../../../../core/usecases/admin/products/adminCreateProductUsecase";
import { uploadImage } from "../../../files/uploadConfig";


export async function adminCreateProductController(req: Request, res: Response) {
  try {
    const actorId = req.auth!.userId;
    const body = req.body || {};

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const brandId = Number(body.brandId);
    const categoryId = Number(body.categoryId);
    const price = Number(body.price);
    const stock = body.stock !== undefined && body.stock !== "" ? Number(body.stock) : 1;

    if (!name || !Number.isFinite(brandId) || !Number.isFinite(categoryId) || !Number.isFinite(price) || price <= 0 || !Number.isFinite(stock) || stock < 0) {
      return res.status(400).json({
        error: "INVALID_FIELDS",
        message: "Nom, boutique, catégorie, prix (> 0) et stock (>= 0) sont requis.",
      });
    }

    let imageUrl = typeof body.imageUrl === "string" ? body.imageUrl.trim() : "";
    if ((req as any).file) {
      const file = (req as any).file;
      if (!file.mimetype || !file.mimetype.startsWith("image/")) {
        return res.status(400).json({
          error: "INVALID_IMAGE_TYPE",
          message: "Le fichier doit être une image (JPG, PNG, WebP).",
        });
      }
      const ext = file.originalname.split(".").pop() || "jpg";
      const key = `products/admin-${brandId}-${Date.now()}.${ext}`;
      imageUrl = await uploadImage(file.buffer, key, file.mimetype);
    }

    if (!imageUrl) {
      return res.status(400).json({
        error: "IMAGE_REQUIRED",
        message: "Une photo du produit est obligatoire.",
      });
    }

    let variants = body.variants;
    if (typeof variants === "string") {
      try {
        variants = JSON.parse(variants);
      } catch {
        variants = [];
      }
    }

    const isActive =
      body.isActive === undefined
        ? true
        : body.isActive === true || body.isActive === "true";

    const product = await adminCreateProductUsecase({
      actorId,
      brandId,
      categoryId,
      name,
      description: typeof body.description === "string" ? body.description : undefined,
      price,
      stock: Math.floor(stock),
      imageUrl,
      isActive,
      variants: Array.isArray(variants) ? variants : undefined,
    });

    return res.status(201).json(product);
  } catch (e: any) {
    console.error("[adminCreateProductController]", e);
    if (e?.message === "BRAND_NOT_FOUND") {
      return res.status(404).json({ error: "BRAND_NOT_FOUND", message: "Boutique introuvable." });
    }
    if (e?.message === "CATEGORY_NOT_FOUND") {
      return res.status(404).json({ error: "CATEGORY_NOT_FOUND", message: "Catégorie introuvable." });
    }
    return res.status(500).json({ error: "INTERNAL_ERROR", message: "Erreur lors de la création du produit." });
  }
}

export async function adminListProductsController(req: Request, res: Response) {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize || 20)));
    const q = req.query.q ? String(req.query.q) : undefined;

    // Support both 'status'/'stock' (new) and 'isActive'/'stockStatus' (legacy)
    const status = req.query.status || req.query.isActive;
    const stock = req.query.stock || req.query.stockStatus;

    const isActive = status === undefined || status === 'ALL' ? undefined : String(status) === "true" || String(status) === "active";
    const stockStatus = stock === undefined || stock === 'ALL' ? undefined : (stock === 'in_stock' || stock === 'IN_STOCK' ? 'IN_STOCK' : 'OUT_OF_STOCK');

    const data = await adminListProductsUsecase({ page, pageSize, q, isActive, stockStatus });
    return res.json(data);
  } catch {
    return res.status(400).json({ error: "UNKNOWN" });
  }
}

export async function adminUpdateProductController(req: Request, res: Response) {
  try {
    const productId = Number(req.params.id);
    if (!Number.isFinite(productId)) return res.status(400).json({ error: "INVALID_ID" });

    const { price, stock, name, description, imageUrl } = req.body || {};
    const data: any = {};

    if (price !== undefined) data.price = Number(price);
    if (stock !== undefined) data.stock = Number(stock);
    if (name !== undefined) data.name = String(name);
    if (description !== undefined) data.description = description === null ? null : String(description);
    if (imageUrl !== undefined) data.imageUrl = imageUrl === null ? null : String(imageUrl);

    const updated = await adminUpdateProductUsecase(
      productId,
      data,
    );

    return res.json(updated);
  } catch (e: any) {
    return res.status(e?.message === "PRODUCT_NOT_FOUND" ? 404 : 400).json({ error: e?.message || "UNKNOWN" });
  }
}

export async function adminToggleProductActiveController(req: Request, res: Response) {
  try {
    const productId = Number(req.params.id);
    const { isActive } = req.body || {};
    if (!Number.isFinite(productId) || typeof isActive !== "boolean") return res.status(400).json({ error: "INVALID_BODY" });

    const updated = await adminToggleProductActiveUsecase({
      actorId: req.auth!.userId,
      productId,
      isActive,
    });

    return res.json(updated);
  } catch (e: any) {
    return res.status(e?.message === "PRODUCT_NOT_FOUND" ? 404 : 400).json({ error: e?.message || "UNKNOWN" });
  }
}
