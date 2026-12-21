import { prisma } from "../../../infrastructure/prisma/prismaClient";
import { NotificationType } from "../../constants/notificationTypes";
import { buildNotificationContent } from "../../factories/notificationFactory";
import { calculateFinalPrice } from "../../helpers/calculateFinalPrice";
import { sendNotification } from "../../services/notificationService";
import { calculateDistance, calculateDeliveryFee } from "../../helpers/geoUtils";
import { generateUniqueOrderNumber } from "../../helpers/orderNumberGenerator";
import { buildSellerOrderMagicUrl } from "../../helpers/sellerOrderToken";

interface OrderItemInput {
  productId: number;
  variantId?: number;
  quantity: number;
}

interface CreateOrderInput {
  userId?: number;
  items: OrderItemInput[];
  // New Delivery Inputs
  deliveryMethodId: number;
  deliveryLocationId?: number; // Optional if Self-Collect, but good to have
  shippingAddress: string;
  paymentProvider: 'WAVE' | 'ORANGE_MONEY' | 'CASH';
  customerName?: string;
  customerPhone?: string;
}

export async function createOrderUsecase(input: CreateOrderInput) {
  const { userId, items, deliveryMethodId, deliveryLocationId, shippingAddress, paymentProvider, customerName, customerPhone } = input;

  if (!items || items.length === 0) {
    throw new Error("EMPTY_ORDER");
  }

  // 1. Fetch Delivery Method
  const deliveryMethod = await prisma.deliveryMethod.findUnique({
    where: { id: deliveryMethodId }
  });

  if (!deliveryMethod) throw new Error("INVALID_DELIVERY_METHOD");

  // 2. Fetch Products with Brand & Location Info
  const productIds = items.map((i) => i.productId);

  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    include: {
      brand: { 
        include: { 
          promotions: true,
          location: { include: { deliveryZone: true } }, // Fetch Brand Location
          owner: { select: { id: true, name: true, email: true, phone: true } }
        } 
      },
      promotions: true,
      categories: { include: { promotions: true } },
      variants: true
    }
  });

  if (products.length !== productIds.length) {
    throw new Error("INVALID_PRODUCT");
  }

  // 3. Delivery Fee Calculation Logic
  let totalDeliveryFee = 0;
  let deliveryZoneId: number | null = null;
  let deliveryZoneName: string | null = null;
  
  if (deliveryMethod.code === 'SELF_COLLECT') {
     // Fee is always 0 for pickup
     totalDeliveryFee = 0;
  } else {
     // STANDARD DELIVERY
     if (!deliveryLocationId) throw new Error("DELIVERY_LOCATION_REQUIRED");

     const deliveryLocation = await prisma.referenceLocation.findUnique({
       where: { id: deliveryLocationId },
       include: { deliveryZone: true }
     });

     if (!deliveryLocation) throw new Error("INVALID_DELIVERY_LOCATION");
     
     // Set primary zone for order reference (e.g. for analytics)
     deliveryZoneId = deliveryLocation.deliveryZoneId;
     deliveryZoneName = deliveryLocation.deliveryZone?.name || deliveryLocation.name || null;

     // Group products by Brand to calculate distance per vendor
     // (Simple version: Sum of distances or Max distance? Usually sum of separate deliveries)
     const brandIds = new Set(products.map(p => p.brandId));
     
     for (const brandId of brandIds) {
        const brandProduct = products.find(p => p.brandId === brandId);
        const brand = brandProduct?.brand;

        if (!brand || !brand.location) {
           // Fallback if brand has no location set yet: Use a default or throw
           // For migration safety: use default fee
           console.warn(`Brand ${brandId} has no location. Using fallback fee.`);
           totalDeliveryFee += 1500; 
           continue;
        }

        const distance = calculateDistance(
           brand.location.latitude, brand.location.longitude,
           deliveryLocation.latitude, deliveryLocation.longitude
        );

        // Use Zone base fee from the Brand's zone or Delivery Zone? 
        // Usually, the cost depends on the trip. Let's use Delivery Zone base fee.
        const baseFee = deliveryLocation.deliveryZone?.baseFee || 1500; // Fallback
        const fee = calculateDeliveryFee(distance, baseFee);
        
        totalDeliveryFee += fee;
     }
  }

  // 4. Calculate Order Total
  let itemsTotal = 0;
  const orderItemsData = [];

  for (const item of items) {
    const product = products.find((p) => p.id === item.productId)!;

    // Identifier variant si variantId fourni
    let variant = null;
    if (item.variantId) {
      variant = product.variants.find((v) => v.id === item.variantId);
      if (!variant) throw new Error("INVALID_VARIANT");
    }

    // Prix catalogue
    const basePrice = variant?.price ?? product.price;

    // Collecte promotions
    const promotions = [
      ...(product.promotions ?? []),
      ...(product.brand?.promotions ?? []),
      ...(product.categories ?? []).flatMap((c) => c.promotions ?? [])
    ].map((promo) => ({
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      isActive: promo.isActive,
      startsAt: promo.startsAt,
      endsAt: promo.endsAt
    }));

    const finalUnitPrice = calculateFinalPrice(basePrice, promotions);

    const lineTotal = finalUnitPrice * item.quantity;
    itemsTotal += lineTotal;

    // Vérification stock
    if (variant) {
      if (variant.stock < item.quantity) {
        throw new Error(`INSUFFICIENT_STOCK_VARIANT_${variant.id}`);
      }
    } else {
      if (product.stock < item.quantity) {

        if (product.stock <= 5) {
          const content = buildNotificationContent({
            type: NotificationType.LOW_STOCK,
            orderId: product.id,
            productName: product.name
          });

          await sendNotification({
            userId: product.brand.ownerId,
            type: NotificationType.LOW_STOCK,
            title: content.title,
            message: content.message,
            metadata: { productId: product.id, productName: product.name }
          });

          // Notify Admins about low stock
          try {
             const { broadcastToAdmins } = await import("../../services/notificationService");
             await broadcastToAdmins(
                NotificationType.LOW_STOCK,
                "Stock Critique",
                `Le produit "${product.name}" (ID: ${product.id}) est presque épuisé (${product.stock} restants).`,
                { productId: product.id, productName: product.name, currentStock: product.stock }
             );
          } catch (err) {
              console.error("Failed to notify admins of low stock:", err);
          }
        }
        throw new Error(`INSUFFICIENT_STOCK_PRODUCT_${product.id}`);
      }
    }

    orderItemsData.push({
      productId: product.id,
      variantId: variant?.id ?? null,
      quantity: item.quantity,
      unitPrice: finalUnitPrice
    });
  }

  // 5. Update Stock (batched in a single pipelined transaction — no sequential N+1 loop)
  await prisma.$transaction(
    items.map((item) =>
      item.variantId
        ? prisma.productVariant.update({
            where: { id: item.variantId },
            data: { stock: { decrement: item.quantity } },
          })
        : prisma.product.update({
            where: { id: item.productId },
            data: { stock: { decrement: item.quantity } },
          })
    )
  );

  // 6. Generate Unique Order Number
  const orderNumber = await generateUniqueOrderNumber(prisma);

  // 7. Create Order
  const finalTotalAmount = itemsTotal + totalDeliveryFee;

  const order = await prisma.order.create({
    data: {
      orderNumber,
      userId,
      customerName,
      customerPhone,
      totalAmount: finalTotalAmount,
      deliveryFee: totalDeliveryFee,
      deliveryMethodId: deliveryMethod.id,
      deliveryLocationId: deliveryLocationId,
      deliveryZoneId: deliveryZoneId,
      shippingAddress: shippingAddress,
      items: {
        create: orderItemsData
      },
      Payment: {
        create: {
          provider: paymentProvider,
          amount: finalTotalAmount,
          currency: 'XOF',
          status: paymentProvider === 'CASH' ? 'PENDING' : 'INITIATED'
        }
      },
      status: "PENDING"
    },
    include: {
      items: true,
      Payment: true
    }
  });

  // 8. Notifications
  const customer = userId
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, phone: true, email: true },
      })
    : null;
  const finalCustomerName = customerName || customer?.name || 'Client';
  const finalCustomerPhone = customerPhone || customer?.phone || null;
  const finalCustomerEmail = customer?.email || null;

  // Group items by Brand to notify each seller & include 1-click seller WhatsApp/magic links in admin email
  const brandMap = new Map<
    number,
    {
      brandId: number;
      brandName: string;
      ownerId: number;
      ownerEmail: string | null;
      phone: string | null;
      items: Array<{ name: string; quantity: number; price: number }>;
      subtotal: number;
      magicUrl: string;
    }
  >();

  for (const item of orderItemsData) {
    const product = products.find((p) => p.id === item.productId);
    if (!product?.brand) continue;
    const b = product.brand;
    let entry = brandMap.get(b.id);
    if (!entry) {
      entry = {
        brandId: b.id,
        brandName: b.name,
        ownerId: b.ownerId,
        ownerEmail: b.owner?.email || null,
        phone: b.phone || b.owner?.phone || null,
        items: [],
        subtotal: 0,
        magicUrl: buildSellerOrderMagicUrl(orderNumber, b.id),
      };
      brandMap.set(b.id, entry);
    }
    entry.items.push({
      name: product.name,
      quantity: item.quantity,
      price: item.unitPrice,
    });
    entry.subtotal += item.unitPrice * item.quantity;
  }

  const sellerSummaries = Array.from(brandMap.values()).map((s) => ({
    brandId: s.brandId,
    brandName: s.brandName,
    phone: s.phone,
    subtotal: s.subtotal,
    magicUrl: s.magicUrl,
    itemsSummary: s.items.map((i) => `${i.name} (x${i.quantity})`).join(", "),
  }));

  const emailMetadata = {
    orderId: order.id,
    orderNumber,
    totalAmount: finalTotalAmount,
    deliveryFee: totalDeliveryFee,
    customerName: finalCustomerName,
    customerPhone: finalCustomerPhone,
    customerEmail: finalCustomerEmail,
    deliveryZoneName,
    deliveryMethodName: deliveryMethod.name,
    items: orderItemsData.map(item => {
      const product = products.find(p => p.id === item.productId);
      return {
        name: product?.name || 'Produit',
        brandName: product?.brand?.name || undefined,
        quantity: item.quantity,
        price: item.unitPrice
      };
    }),
    sellers: sellerSummaries,
    deliveryAddress: shippingAddress,
    paymentMethod: paymentProvider,
  };

  if (userId) {
    await sendNotification({
      userId,
      recipientEmail: finalCustomerEmail,
      type: NotificationType.ORDER_CREATED,
      title: "Commande créée",
      message: `Votre commande #${orderNumber} a été créée avec succès. Montant total: ${finalTotalAmount} FCFA.`,
      metadata: emailMetadata
    });
  }

  // Notify each Seller in parallel (in-app + email with 1-click magic link — no redundant user lookups)
  await Promise.allSettled(
    Array.from(brandMap.values()).map((seller) =>
      sendNotification({
        userId: seller.ownerId,
        recipientEmail: seller.ownerEmail,
        type: NotificationType.NEW_ORDER_FOR_SELLER,
        title: `Nouvelle commande #${orderNumber}`,
        message: `${seller.items.map((i) => `${i.name} (x${i.quantity})`).join(", ")} — ${seller.subtotal.toLocaleString("fr-FR")} FCFA.`,
        metadata: {
          orderId: order.id,
          orderNumber,
          brandId: seller.brandId,
          brandName: seller.brandName,
          customerName: finalCustomerName,
          sellerSubtotal: seller.subtotal,
          deliveryZoneName,
          deliveryMethodName: deliveryMethod.name,
          items: seller.items,
          sellerMagicUrl: seller.magicUrl,
        },
      }).catch((err) => {
        console.error(`Failed to notify seller (brand ${seller.brandId}) of new order:`, err);
      })
    )
  );

  // Notify Admins
  try {
     const { broadcastToAdmins } = await import("../../services/notificationService");
     await broadcastToAdmins(
        NotificationType.NEW_ORDER_ADMIN,
        "Nouvelle Commande",
        `Nouvelle commande #${orderNumber} par ${finalCustomerName}${finalCustomerPhone ? ` (${finalCustomerPhone})` : ''} — ${finalTotalAmount.toLocaleString('fr-FR')} FCFA.`,
        emailMetadata
     );
  } catch (err) {
      console.error("Failed to notify admins of new order:", err);
  }

  return order;
}
