// src/infrastructure/http/controllers/admin/adminBrandController.ts
import { Request, Response } from "express";
import { prisma } from "../../../prisma/prismaClient";
import { sendEmail } from "../../../email/resendProvider";
import { sendShopApprovedWhatsApp } from "../../../whatsapp/whatsappCloudService";

/**
 * List all brands for admin (with pagination and filtering)
 */
export async function listAllBrandsController(req: Request, res: Response) {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 20));
        const status = req.query.status as string | undefined;
        const q = req.query.q as string | undefined;

        const where: any = {};

        // Filter by approval status
        if (status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
            where.approvalStatus = status;
        }

        // Search by name or slug
        if (q) {
            where.OR = [
                { name: { contains: q, mode: 'insensitive' } },
                { slug: { contains: q, mode: 'insensitive' } },
                { owner: { name: { contains: q, mode: 'insensitive' } } }
            ];
        }

        const [brands, total] = await Promise.all([
            prisma.brand.findMany({
                where,
                include: {
                    owner: {
                        select: { id: true, name: true, email: true, phone: true, role: true }
                    },
                    _count: { select: { products: true } }
                },
                orderBy: { createdAt: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize
            }),
            prisma.brand.count({ where })
        ]);

        return res.json({
            items: brands,
            total,
            page,
            pageSize,
            totalPages: Math.ceil(total / pageSize)
        });
    } catch (err: any) {
        console.error("[listAllBrands]", err);
        return res.status(500).json({ error: "INTERNAL_ERROR" });
    }
}

/**
 * List all brands pending approval
 */
export async function listPendingBrandsController(req: Request, res: Response) {
    try {
        const brands = await prisma.brand.findMany({
            where: { approvalStatus: "PENDING" },
            include: {
                owner: {
                    select: { id: true, name: true, email: true, phone: true }
                }
            },
            orderBy: { submittedAt: "asc" }
        });

        return res.json({ items: brands, total: brands.length });
    } catch (err: any) {
        console.error("[listPendingBrands]", err);
        return res.status(500).json({ error: "INTERNAL_ERROR" });
    }
}

/**
 * Approve a brand and promote owner to SELLER role
 */
export async function approveBrandController(req: Request, res: Response) {
    try {
        const brandId = Number(req.params.brandId);
        const adminId = (req as any).auth?.userId;

        if (!Number.isFinite(brandId)) {
            return res.status(400).json({ error: "INVALID_BRAND_ID" });
        }

        const brand = await prisma.brand.findUnique({
            where: { id: brandId },
            include: { owner: true }
        });

        if (!brand) {
            return res.status(404).json({ error: "BRAND_NOT_FOUND" });
        }

        if (brand.approvalStatus !== "PENDING") {
            return res.status(400).json({ error: "BRAND_ALREADY_REVIEWED" });
        }

        // Update brand to approved
        const updatedBrand = await prisma.brand.update({
            where: { id: brandId },
            data: {
                approvalStatus: "APPROVED",
                isActive: true,
                reviewedAt: new Date(),
                reviewedBy: adminId
            }
        });

        // Promote owner to SELLER role
        await prisma.user.update({
            where: { id: brand.ownerId },
            data: { role: "SELLER" }
        });

        // Send approval email
        if (brand.owner.email) {
            try {
                await sendEmail({
                    to: brand.owner.email,
                    subject: "🎉 Votre boutique a été approuvée - Colobane",
                    html: getApprovalEmailTemplate(brand.owner.name, brand.name),
                    text: getApprovalEmailTemplateText(brand.owner.name, brand.name)
                });
            } catch (emailErr) {
                console.error("[approveBrand] Email failed:", emailErr);
                // Don't fail the request if email fails
            }
        }

        // Send Kolu WhatsApp approval message (non-blocking)
        const sellerWhatsApp = brand.whatsappNumber || brand.phone || brand.owner.phone;
        if (sellerWhatsApp) {
            sendShopApprovedWhatsApp({
                phone: sellerWhatsApp,
                userName: brand.owner.name,
                brandName: brand.name,
            }).catch((waErr) => {
                console.error("[approveBrand] WhatsApp approval failed:", waErr);
            });
        }

        return res.json({
            message: "Brand approved and seller activated",
            brand: updatedBrand
        });
    } catch (err: any) {
        console.error("[approveBrand]", err);
        return res.status(500).json({ error: "INTERNAL_ERROR" });
    }
}

/**
 * Reject a brand application
 */
export async function rejectBrandController(req: Request, res: Response) {
    try {
        const brandId = Number(req.params.brandId);
        const adminId = (req as any).auth?.userId;
        const { reason } = req.body || {};

        if (!Number.isFinite(brandId)) {
            return res.status(400).json({ error: "INVALID_BRAND_ID" });
        }

        const brand = await prisma.brand.findUnique({
            where: { id: brandId },
            include: { owner: true }
        });

        if (!brand) {
            return res.status(404).json({ error: "BRAND_NOT_FOUND" });
        }

        if (brand.approvalStatus !== "PENDING") {
            return res.status(400).json({ error: "BRAND_ALREADY_REVIEWED" });
        }

        // Update brand to rejected
        const updatedBrand = await prisma.brand.update({
            where: { id: brandId },
            data: {
                approvalStatus: "REJECTED",
                isActive: false,
                reviewedAt: new Date(),
                reviewedBy: adminId,
                rejectedReason: reason || "Votre demande n'a pas été approuvée."
            }
        });

        // Send rejection email
        if (brand.owner.email) {
            try {
                await sendEmail({
                    to: brand.owner.email,
                    subject: "Mise à jour de votre demande - Colobane",
                    html: getRejectionEmailTemplate(brand.owner.name, brand.name, reason),
                    text: getRejectionEmailTemplateText(brand.owner.name, brand.name, reason)
                });
            } catch (emailErr) {
                console.error("[rejectBrand] Email failed:", emailErr);
            }
        }

        return res.json({
            message: "Brand rejected",
            brand: updatedBrand
        });
    } catch (err: any) {
        console.error("[rejectBrand]", err);
        return res.status(500).json({ error: "INTERNAL_ERROR" });
    }
}

/**
 * Disapprove (suspend) an already-approved brand — hides it from the marketplace
 * and downgrades the owner back to USER role.
 */
export async function disapproveBrandController(req: Request, res: Response) {
    try {
        const brandId = Number(req.params.brandId);
        const adminId = (req as any).auth?.userId;

        if (!Number.isFinite(brandId)) {
            return res.status(400).json({ error: "INVALID_BRAND_ID" });
        }

        const brand = await prisma.brand.findUnique({
            where: { id: brandId },
            include: { owner: true }
        });

        if (!brand) {
            return res.status(404).json({ error: "BRAND_NOT_FOUND" });
        }

        if (brand.approvalStatus !== "APPROVED") {
            return res.status(400).json({ error: "BRAND_NOT_APPROVED" });
        }

        // Suspend: revert to PENDING so it is hidden, deactivate
        const updatedBrand = await prisma.brand.update({
            where: { id: brandId },
            data: {
                approvalStatus: "PENDING",
                isActive: false,
                reviewedAt: new Date(),
                reviewedBy: adminId
            }
        });

        // Downgrade owner back to CUSTOMER
        await prisma.user.update({
            where: { id: brand.ownerId },
            data: { role: "CUSTOMER" }
        });

        return res.json({
            message: "Brand disapproved and hidden from marketplace",
            brand: updatedBrand
        });
    } catch (err: any) {
        console.error("[disapproveBrand]", err);
        return res.status(500).json({ error: "INTERNAL_ERROR" });
    }
}

/**
 * Toggle certification status for a brand (Admin certification badge)
 */
export async function toggleCertifyBrandController(req: Request, res: Response) {
    try {
        const brandId = Number(req.params.brandId);

        if (!Number.isFinite(brandId)) {
            return res.status(400).json({ error: "INVALID_BRAND_ID" });
        }

        const brand = await prisma.brand.findUnique({
            where: { id: brandId }
        });

        if (!brand) {
            return res.status(404).json({ error: "BRAND_NOT_FOUND" });
        }

        const nextCertified = !brand.isCertified;

        const updatedBrand = await prisma.brand.update({
            where: { id: brandId },
            data: {
                isCertified: nextCertified
            }
        });

        return res.json({
            message: nextCertified ? "Brand certified successfully" : "Brand decertified successfully",
            brand: updatedBrand
        });
    } catch (err: any) {
        console.error("[toggleCertifyBrand]", err);
        return res.status(500).json({ error: "INTERNAL_ERROR" });
    }
}

/**
 * Permanently delete a brand (e.g. test shops) and its dependent catalog data (Admin only)
 * Protects shops with order history unless ?force=true is explicitly passed.
 */
export async function deleteBrandController(req: Request, res: Response) {
    try {
        const brandId = Number(req.params.brandId);
        const adminId = (req as any).auth?.userId;
        const force = String(req.query.force || req.body?.force || "false") === "true";

        if (!Number.isFinite(brandId)) {
            return res.status(400).json({ error: "INVALID_BRAND_ID", message: "Identifiant de boutique invalide." });
        }

        const brand = await prisma.brand.findUnique({
            where: { id: brandId },
            include: {
                owner: { select: { id: true, role: true, name: true } },
                products: { select: { id: true } },
            },
        });

        if (!brand) {
            return res.status(404).json({ error: "BRAND_NOT_FOUND", message: "Boutique introuvable." });
        }

        const productIds = brand.products.map((p) => p.id);

        // Safety check: protect shops with existing order items unless force=true
        const linkedOrderItemsCount =
            productIds.length > 0
                ? await prisma.orderItem.count({ where: { productId: { in: productIds } } })
                : 0;

        if (linkedOrderItemsCount > 0 && !force) {
            return res.status(409).json({
                error: "BRAND_HAS_ORDERS",
                orderItemsCount: linkedOrderItemsCount,
                message: `Cette boutique est liée à ${linkedOrderItemsCount} ligne(s) de commande. Utilisez la suppression forcée uniquement s'il s'agit d'une boutique de test.`,
            });
        }

        await prisma.$transaction(async (tx) => {
            if (productIds.length > 0) {
                if (linkedOrderItemsCount > 0 && force) {
                    await tx.orderItem.deleteMany({ where: { productId: { in: productIds } } });
                }
                await tx.favorite.deleteMany({ where: { productId: { in: productIds } } });
                await tx.productImage.deleteMany({ where: { productId: { in: productIds } } });
                await tx.productVariant.deleteMany({ where: { productId: { in: productIds } } });

                // Disconnect implicit M2M relations on products before deleting them
                for (const pid of productIds) {
                    await tx.product.update({
                        where: { id: pid },
                        data: {
                            categories: { set: [] },
                            promotions: { set: [] },
                        },
                    });
                }

                await tx.product.deleteMany({ where: { id: { in: productIds } } });
            }

            // Clear optional references in SellerOnboarding
            await tx.sellerOnboarding.updateMany({
                where: { brandId },
                data: { brandId: null, firstProductId: null },
            });

            // Disconnect implicit M2M relations on brand
            await tx.brand.update({
                where: { id: brandId },
                data: {
                    categories: { set: [] },
                    promotions: { set: [] },
                },
            });

            // Delete the brand itself
            await tx.brand.delete({ where: { id: brandId } });

            // Downgrade owner back to CUSTOMER only if SELLER and has no remaining brands
            if (brand.owner.role === "SELLER") {
                const remainingBrands = await tx.brand.count({ where: { ownerId: brand.ownerId } });
                if (remainingBrands === 0) {
                    await tx.user.update({
                        where: { id: brand.ownerId },
                        data: { role: "CUSTOMER" },
                    });
                }
            }

            if (adminId) {
                await tx.auditLog.create({
                    data: {
                        action: "USER_ROLE_UPDATED",
                        actorId: adminId,
                        entityType: "Brand",
                        entityId: String(brandId),
                        meta: {
                            event: "BRAND_DELETED",
                            brandName: brand.name,
                            brandSlug: brand.slug,
                            deletedProducts: productIds.length,
                            deletedOrderItems: force ? linkedOrderItemsCount : 0,
                        },
                    },
                });
            }
        });

        return res.json({
            success: true,
            message: `Boutique « ${brand.name} » supprimée définitivement.`,
            deletedProducts: productIds.length,
        });
    } catch (err: any) {
        console.error("[deleteBrand]", err);
        return res.status(500).json({
            error: "INTERNAL_ERROR",
            message: "Erreur lors de la suppression de la boutique.",
        });
    }
}

// =====================
//    EMAIL TEMPLATES
// =====================

function getApprovalEmailTemplate(userName: string, brandName: string): string {
    return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
      <div style="text-align: center; margin-bottom: 30px;">
        <h1 style="color: #f59e0b; margin: 0;">🎉 Félicitations !</h1>
      </div>
      
      <p style="font-size: 16px; color: #333;">Bonjour <strong>${userName}</strong>,</p>
      
      <p style="font-size: 16px; color: #333;">
        Nous avons le plaisir de vous informer que votre boutique 
        <strong style="color: #f59e0b;">${brandName}</strong> a été approuvée !
      </p>
      
      <p style="font-size: 16px; color: #333;">
        Vous pouvez maintenant :
      </p>
      
      <ul style="font-size: 16px; color: #333;">
        <li>Ajouter vos produits</li>
        <li>Gérer votre boutique</li>
        <li>Gérer vos commandes</li>
      </ul>
      
      <div style="text-align: center; margin: 30px 0;">
        <a href="${process.env.SELLER_DASHBOARD_URL || 'https://www.mycolobane.com/seller/shop'}" 
           style="background: linear-gradient(135deg, #f59e0b, #ea580c); color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
          Accéder à mon tableau de bord
        </a>
      </div>
      
      <p style="font-size: 14px; color: #666; margin-top: 30px;">
        Bienvenue dans la famille Colobane !<br/>
        L'équipe Colobane
      </p>
      
      <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;"/>
      
      <p style="font-size: 12px; color: #999; text-align: center;">
        🇸🇳 Colobane - La marketplace du Sénégal
      </p>
    </div>
  `;
}

function getRejectionEmailTemplate(userName: string, brandName: string, reason?: string): string {
    return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
      <p style="font-size: 16px; color: #333;">Bonjour <strong>${userName}</strong>,</p>
      
      <p style="font-size: 16px; color: #333;">
        Nous avons examiné votre demande pour la boutique 
        <strong>${brandName}</strong>.
      </p>
      
      <p style="font-size: 16px; color: #333;">
        Malheureusement, nous ne pouvons pas approuver votre demande pour le moment.
      </p>
      
      ${reason ? `
        <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 15px; margin: 20px 0;">
          <strong>Raison :</strong> ${reason}
        </div>
      ` : ''}
      
      <p style="font-size: 16px; color: #333;">
        Vous pouvez soumettre une nouvelle demande après avoir corrigé les points mentionnés.
      </p>
      
      <p style="font-size: 16px; color: #333;">
        Si vous avez des questions, n'hésitez pas à nous contacter.
      </p>
      
      <p style="font-size: 14px; color: #666; margin-top: 30px;">
        Cordialement,<br/>
        L'équipe Colobane
      </p>
      
      <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;"/>
      
      <p style="font-size: 12px; color: #999; text-align: center;">
        🇸🇳 Colobane - La marketplace du Sénégal
      </p>
    </div>
  `;
}

function getApprovalEmailTemplateText(userName: string, brandName: string): string {
    return `Bonjour ${userName},

Félicitations ! Nous avons le plaisir de vous informer que votre boutique ${brandName} a été approuvée !

Vous pouvez maintenant :
- Ajouter vos produits
- Gérer votre boutique
- Gérer vos commandes

Accédez à votre tableau de bord ici : ${process.env.SELLER_DASHBOARD_URL || 'https://www.mycolobane.com/seller/shop'}

Bienvenue dans la famille Colobane !
L'équipe Colobane
🇸🇳 Colobane - La marketplace du Sénégal
`;
}

function getRejectionEmailTemplateText(userName: string, brandName: string, reason?: string): string {
    return `Bonjour ${userName},

Nous avons examiné votre demande pour la boutique ${brandName}.

Malheureusement, nous ne pouvons pas approuver votre demande pour le moment.
${reason ? `\nRaison : ${reason}\n` : ''}
Vous pouvez soumettre une nouvelle demande après avoir corrigé les points mentionnés.

Si vous avez des questions, n'hésitez pas à nous contacter.

Cordialement,
L'équipe Colobane
🇸🇳 Colobane - La marketplace du Sénégal
`;
}
