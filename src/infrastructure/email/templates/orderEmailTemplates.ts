import { baseEmailTemplate } from './baseTemplate';

interface OrderSellerSummary {
  brandId: number;
  brandName: string;
  phone?: string | null;
  subtotal: number;
  magicUrl: string;
  itemsSummary: string;
}

interface OrderEmailData {
  orderId?: number;
  orderNumber: string;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  totalAmount: number;
  deliveryFee: number;
  deliveryZoneName?: string | null;
  deliveryMethodName?: string | null;
  items?: Array<{
    name: string;
    brandName?: string;
    quantity: number;
    price: number;
  }>;
  sellers?: OrderSellerSummary[];
  deliveryAddress?: string;
  paymentMethod?: string;
  trackingUrl?: string;
}

/**
 * Order Confirmation Email
 * Sent when a new order is created
 */
export function orderConfirmationEmail(data: OrderEmailData): { subject: string; html: string } {
  const itemsHtml = data.items?.map(item => `
    <tr>
      <td style="padding: 12px 0; border-bottom: 1px solid #f0f0f0;">
        <strong>${item.name}</strong><br>
        <span style="color: #999; font-size: 13px;">Quantité: ${item.quantity}</span>
      </td>
      <td style="padding: 12px 0; border-bottom: 1px solid #f0f0f0; text-align: right;">
        ${formatPrice(item.price * item.quantity)}
      </td>
    </tr>
  `).join('') || '';

  const subtotal = data.totalAmount - data.deliveryFee;

  const content = `
    <p>Bonjour ${data.customerName},</p>
    
    <p>Merci pour votre commande ! Nous avons bien reçu votre commande <strong>#${data.orderNumber}</strong> et nous commençons à la préparer.</p>

    <div class="info-box">
      <h3 style="margin: 0 0 15px 0; font-size: 16px; color: #333;">Résumé de la commande</h3>
      <table style="width: 100%; border-collapse: collapse;">
        ${itemsHtml}
        <tr>
          <td style="padding: 12px 0; font-size: 14px; color: #666;">Sous-total</td>
          <td style="padding: 12px 0; text-align: right; color: #666;">${formatPrice(subtotal)}</td>
        </tr>
        <tr>
          <td style="padding: 12px 0; font-size: 14px; color: #666;">Frais de livraison</td>
          <td style="padding: 12px 0; text-align: right; color: #666;">${formatPrice(data.deliveryFee)}</td>
        </tr>
        <tr style="border-top: 2px solid #f59e0b;">
          <td style="padding: 15px 0; font-size: 18px; font-weight: bold;">Total</td>
          <td style="padding: 15px 0; text-align: right; font-size: 18px; font-weight: bold; color: #f59e0b;">${formatPrice(data.totalAmount)}</td>
        </tr>
      </table>
    </div>

    ${data.deliveryAddress ? `
      <div style="margin: 25px 0;">
        <h3 style="font-size: 16px; color: #333; margin-bottom: 10px;">📍 Adresse de livraison</h3>
        <p style="color: #666; margin: 0; padding: 12px; background-color: #f8f9fa; border-radius: 6px;">
          ${data.deliveryAddress}
        </p>
      </div>
    ` : ''}

    ${data.paymentMethod ? `
      <div style="margin: 25px 0;">
        <h3 style="font-size: 16px; color: #333; margin-bottom: 10px;">💳 Mode de paiement</h3>
        <p style="color: #666; margin: 0;">${data.paymentMethod}</p>
      </div>
    ` : ''}

    <p style="margin-top: 30px;">Nous vous tiendrons informé de l'avancement de votre commande par email et notification.</p>
    
    <p style="color: #999; font-size: 14px; margin-top: 25px;">
      Une question ? Notre équipe est là pour vous aider !
    </p>
  `;

  return {
    subject: `✓ Commande confirmée #${data.orderNumber}`,
    html: baseEmailTemplate({
      title: 'Commande confirmée ! 🎉',
      preheader: `Votre commande #${data.orderNumber} a bien été enregistrée`,
      content,
      ctaButton: data.trackingUrl ? {
        text: 'Suivre ma commande',
        url: data.trackingUrl
      } : undefined
    })
  };
}

/**
 * Order Shipped Email
 */
export function orderShippedEmail(data: OrderEmailData): { subject: string; html: string } {
  const content = `
    <p>Bonjour ${data.customerName},</p>
    
    <p>Bonne nouvelle ! Votre commande <strong>#${data.orderNumber}</strong> est en route et sera bientôt chez vous ! 📦</p>

    <div class="info-box">
      <h3 style="margin: 0 0 10px 0; font-size: 16px; color: #333;">Informations d'expédition</h3>
      <p style="margin: 5px 0; color: #666;">
        <strong>Numéro de commande:</strong> ${data.orderNumber}<br>
        <strong>Montant total:</strong> ${formatPrice(data.totalAmount)}
      </p>
    </div>

    ${data.deliveryAddress ? `
      <div style="margin: 25px 0;">
        <h3 style="font-size: 16px; color: #333; margin-bottom: 10px;">📍 Adresse de livraison</h3>
        <p style="color: #666; margin: 0; padding: 12px; background-color: #f8f9fa; border-radius: 6px;">
          ${data.deliveryAddress}
        </p>
      </div>
    ` : ''}

    <p style="margin-top: 30px;">Assurez-vous d'être disponible pour réceptionner votre colis.</p>
  `;

  return {
    subject: `📦 Votre commande #${data.orderNumber} est en route !`,
    html: baseEmailTemplate({
      title: 'Votre commande est en route ! 🚚',
      preheader: `Votre commande #${data.orderNumber} a été expédiée`,
      content,
      ctaButton: data.trackingUrl ? {
        text: 'Suivre ma livraison',
        url: data.trackingUrl
      } : undefined
    })
  };
}

/**
 * Order Delivered Email
 */
export function orderDeliveredEmail(data: OrderEmailData): { subject: string; html: string } {
  const content = `
    <p>Bonjour ${data.customerName},</p>
    
    <p>Votre commande <strong>#${data.orderNumber}</strong> a été livrée avec succès ! ✨</p>

    <div class="info-box" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); border: none; color: white;">
      <h3 style="margin: 0 0 10px 0; font-size: 18px; color: white;">🎉 Livraison réussie !</h3>
      <p style="margin: 5px 0; color: rgba(255,255,255,0.9);">
        Nous espérons que vous êtes satisfait de votre achat.
      </p>
    </div>

    <p style="margin-top: 25px;">Nous serions ravis d'avoir votre avis sur cette commande ! Votre retour nous aide à améliorer notre service.</p>

    <p style="margin-top: 30px; color: #666;">
      Merci de votre confiance et à très bientôt sur Colobane ! 💜
    </p>
  `;

  return {
    subject: `✅ Commande #${data.orderNumber} livrée !`,
    html: baseEmailTemplate({
      title: 'Commande livrée ! 🎊',
      preheader: `Votre commande #${data.orderNumber} a été livrée`,
      content,
      ctaButton: {
        text: 'Découvrir nos produits',
        url: 'https://www.mycolobane.com/products'
      }
    })
  };
}

/**
 * Order Cancelled Email
 */
export function orderCancelledEmail(data: OrderEmailData & { reason?: string }): { subject: string; html: string } {
  const content = `
    <p>Bonjour ${data.customerName},</p>
    
    <p>Votre commande <strong>#${data.orderNumber}</strong> a été annulée.</p>

    ${data.reason ? `
      <div class="info-box">
        <h3 style="margin: 0 0 10px 0; font-size: 16px; color: #333;">Motif de l'annulation</h3>
        <p style="margin: 0; color: #666;">${data.reason}</p>
      </div>
    ` : ''}

    <p style="margin-top: 25px;">Si vous avez effectué un paiement, le remboursement sera traité dans les prochains jours ouvrables.</p>

    <p style="margin-top: 20px; color: #666;">
      Si vous avez des questions concernant cette annulation, n'hésitez pas à nous contacter.
    </p>
  `;

  return {
    subject: `❌ Commande #${data.orderNumber} annulée`,
    html: baseEmailTemplate({
      title: 'Commande annulée',
      preheader: `Votre commande #${data.orderNumber} a été annulée`,
      content,
      ctaButton: {
        text: 'Nous contacter',
        url: 'https://www.mycolobane.com/contact'
      }
    })
  };
}

/**
 * Payment Confirmation Email
 */
export function paymentConfirmedEmail(data: OrderEmailData): { subject: string; html: string } {
  const content = `
    <p>Bonjour ${data.customerName},</p>
    
    <p>Votre paiement pour la commande <strong>#${data.orderNumber}</strong> a été confirmé avec succès ! 💚</p>

    <div class="info-box">
      <h3 style="margin: 0 0 10px 0; font-size: 16px; color: #333;">Détails du paiement</h3>
      <p style="margin: 5px 0; color: #666;">
        <strong>Numéro de commande:</strong> ${data.orderNumber}<br>
        <strong>Montant payé:</strong> ${formatPrice(data.totalAmount)}<br>
        ${data.paymentMethod ? `<strong>Méthode:</strong> ${data.paymentMethod}` : ''}
      </p>
    </div>

    <p style="margin-top: 25px;">Nous préparons maintenant votre commande et vous tiendrons informé à chaque étape.</p>
  `;

  return {
    subject: `✓ Paiement confirmé pour la commande #${data.orderNumber}`,
    html: baseEmailTemplate({
      title: 'Paiement confirmé ! ✓',
      preheader: `Votre paiement de ${formatPrice(data.totalAmount)} a été reçu`,
      content,
      ctaButton: data.trackingUrl ? {
        text: 'Suivre ma commande',
        url: data.trackingUrl
      } : undefined
    })
  };
}

/**
 * Order Admin Notification Email
 */
export function orderAdminNotificationEmail(data: OrderEmailData): { subject: string; html: string } {
  const itemsHtml = data.items?.map(item => `
    <tr>
      <td style="padding: 12px 0; border-bottom: 1px solid #f0f0f0;">
        <strong>${item.name}</strong>${item.brandName ? ` <span style="color: #666; font-size: 12px;">(${item.brandName})</span>` : ''}<br>
        <span style="color: #999; font-size: 13px;">Quantité: ${item.quantity}</span>
      </td>
      <td style="padding: 12px 0; border-bottom: 1px solid #f0f0f0; text-align: right;">
        ${formatPrice(item.price * item.quantity)}
      </td>
    </tr>
  `).join('') || '';

  const rawPhone = (data.customerPhone || '').trim();
  const cleanDigits = rawPhone.replace(/[^\d]/g, '');
  const waDigits = cleanDigits
    ? (cleanDigits.length === 9 ? `221${cleanDigits}` : cleanDigits)
    : '';
  const telHref = rawPhone ? `tel:${rawPhone.replace(/\s+/g, '')}` : '';
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Bonjour ${data.customerName}, nous confirmons la réception de votre commande #${data.orderNumber} sur Colobane.`)}`
    : '';

  const adminBase = (process.env.ADMIN_URL || process.env.ADMIN_DASHBOARD_URL || 'https://admin.mycolobane.com').replace(/\/+$/, '');
  const orderAdminUrl = data.orderNumber
    ? `${adminBase}/dashboard/orders/${encodeURIComponent(data.orderNumber)}`
    : `${adminBase}/dashboard/orders`;

  const sellersHtml = (data.sellers && data.sellers.length > 0)
    ? `
      <div style="margin: 25px 0;">
        <h3 style="font-size: 16px; color: #333; margin-bottom: 10px;">Boutiques à prévenir (WhatsApp 1-clic + lien vendeur)</h3>
        ${data.sellers.map((s) => {
          const sDigits = (s.phone || '').replace(/[^\d]/g, '');
          const sWa = sDigits ? (sDigits.length === 9 ? `221${sDigits}` : sDigits) : '';
          const sMsg = `Bonjour ${s.brandName}, vous avez reçu une commande Colobane #${data.orderNumber} : ${s.itemsSummary} (${formatPrice(s.subtotal)}). Confirmez en 1 clic si le colis est prêt (sans connexion) : ${s.magicUrl}`;
          const sWaHref = sWa ? `https://wa.me/${sWa}?text=${encodeURIComponent(sMsg)}` : '';
          return `
            <div style="padding: 12px; background-color: #f8f9fa; border: 1px solid #e5e7eb; border-radius: 8px; margin-bottom: 10px;">
              <p style="margin: 0 0 6px 0;"><strong>${s.brandName}</strong>${s.phone ? ` · ${s.phone}` : ''} — <strong>${formatPrice(s.subtotal)}</strong></p>
              <p style="margin: 0 0 10px 0; color: #666; font-size: 13px;">${s.itemsSummary}</p>
              ${sWaHref ? `
                <a href="${sWaHref}" style="display: inline-block; background-color: #16a34a; color: #ffffff; padding: 8px 14px; border-radius: 6px; text-decoration: none; font-weight: bold; font-size: 12px; margin-right: 8px;">
                  Prévenir sur WhatsApp
                </a>
              ` : ''}
              <a href="${s.magicUrl}" style="display: inline-block; background-color: #f47738; color: #ffffff; padding: 8px 14px; border-radius: 6px; text-decoration: none; font-weight: bold; font-size: 12px;">
                Lien vendeur
              </a>
            </div>
          `;
        }).join('')}
      </div>
    `
    : '';

  const content = `
    <p>Une nouvelle commande vient d'être passée sur Colobane !</p>
    
    <div class="info-box">
      <h3 style="margin: 0 0 15px 0; font-size: 16px; color: #333;">Détails & Contact Client</h3>
      <p style="margin: 6px 0;"><strong>Commande :</strong> #${data.orderNumber}</p>
      <p style="margin: 6px 0;"><strong>Client :</strong> ${data.customerName}</p>
      ${rawPhone ? `
        <p style="margin: 6px 0;">
          <strong>Téléphone :</strong>
          <a href="${telHref}" style="color: #f47738; font-weight: bold; text-decoration: none;">${rawPhone}</a>
        </p>
      ` : ''}
      ${data.customerEmail ? `
        <p style="margin: 6px 0;">
          <strong>Email :</strong>
          <a href="mailto:${data.customerEmail}" style="color: #333; text-decoration: underline;">${data.customerEmail}</a>
        </p>
      ` : ''}
      <p style="margin: 6px 0;"><strong>Montant Total :</strong> ${formatPrice(data.totalAmount)}</p>
      <p style="margin: 6px 0;"><strong>Frais Livraison :</strong> ${formatPrice(data.deliveryFee)}${data.deliveryZoneName ? ` (${data.deliveryZoneName})` : ''}</p>
      ${data.deliveryMethodName ? `<p style="margin: 6px 0;"><strong>Mode :</strong> ${data.deliveryMethodName}</p>` : ''}
      ${waHref ? `
        <div style="margin-top: 14px;">
          <a href="${waHref}" style="display: inline-block; background-color: #16a34a; color: #ffffff; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 13px; margin-right: 8px;">
            Contacter sur WhatsApp
          </a>
          <a href="${telHref}" style="display: inline-block; background-color: #171717; color: #ffffff; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 13px;">
            Appeler le client
          </a>
        </div>
      ` : ''}
    </div>

    ${sellersHtml}

    <table style="width: 100%; border-collapse: collapse;">
      <thead>
        <tr>
          <th style="text-align: left; border-bottom: 2px solid #eee; padding-bottom: 10px;">Article</th>
          <th style="text-align: right; border-bottom: 2px solid #eee; padding-bottom: 10px;">Prix</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div style="margin: 25px 0;">
      <h3 style="font-size: 16px; color: #333; margin-bottom: 10px;">Adresse de livraison</h3>
      <p style="color: #666; margin: 0; padding: 12px; background-color: #f8f9fa; border-radius: 6px; white-space: pre-line;">
        ${data.deliveryAddress || 'Non spécifiée'}
      </p>
    </div>

    ${data.paymentMethod ? `
      <div style="margin: 25px 0;">
        <h3 style="font-size: 16px; color: #333; margin-bottom: 10px;">Mode de paiement</h3>
        <p style="color: #666; margin: 0;">${data.paymentMethod}</p>
      </div>
    ` : ''}
  `;

  return {
    subject: `NOUVELLE COMMANDE #${data.orderNumber} — ${data.customerName}`,
    html: baseEmailTemplate({
      title: 'Nouvelle commande reçue',
      preheader: `Commande #${data.orderNumber} par ${data.customerName}${rawPhone ? ` (${rawPhone})` : ''}`,
      content,
      ctaButton: {
        text: 'Voir sur le Dashboard',
        url: orderAdminUrl
      }
    })
  };
}

/**
 * Seller New Order Notification Email (with 1-click magic link — no dashboard login required)
 */
export function orderSellerNotificationEmail(data: {
  orderNumber: string;
  brandName: string;
  customerName: string;
  sellerSubtotal: number;
  deliveryZoneName?: string | null;
  deliveryMethodName?: string | null;
  items: Array<{ name: string; quantity: number; price: number }>;
  sellerMagicUrl: string;
}): { subject: string; html: string } {
  const itemsHtml = data.items
    .map(
      (item) => `
    <tr>
      <td style="padding: 12px 0; border-bottom: 1px solid #f0f0f0;">
        <strong>${item.name}</strong><br>
        <span style="color: #999; font-size: 13px;">Quantité : ${item.quantity}</span>
      </td>
      <td style="padding: 12px 0; border-bottom: 1px solid #f0f0f0; text-align: right; font-weight: 600;">
        ${formatPrice(item.price * item.quantity)}
      </td>
    </tr>
  `
    )
    .join("");

  const supportWa = (process.env.COLOBANE_WHATSAPP_NUMBER || "221707813382").replace(/[^\d]/g, "");
  const waReadyHref = `https://wa.me/${supportWa}?text=${encodeURIComponent(
    `Bonjour Colobane, je suis ${data.brandName}. Je confirme que la commande #${data.orderNumber} est prête pour le livreur.`
  )}`;

  const content = `
    <p>Bonjour <strong>${data.brandName}</strong>,</p>
    <p>Bonne nouvelle ! Vous venez de recevoir une commande sur Colobane (<strong>#${data.orderNumber}</strong>).</p>

    <div class="info-box">
      <h3 style="margin: 0 0 12px 0; font-size: 16px; color: #333;">Vos articles commandés</h3>
      <table style="width: 100%; border-collapse: collapse;">
        ${itemsHtml}
        <tr style="border-top: 2px solid #f47738;">
          <td style="padding: 14px 0; font-size: 16px; font-weight: bold;">Montant de vos articles</td>
          <td style="padding: 14px 0; text-align: right; font-size: 16px; font-weight: bold; color: #f47738;">
            ${formatPrice(data.sellerSubtotal)}
          </td>
        </tr>
      </table>
      <p style="margin: 10px 0 0 0; font-size: 13px; color: #666;">
        <strong>Client :</strong> ${data.customerName}<br>
        ${data.deliveryZoneName ? `<strong>Zone de livraison :</strong> ${data.deliveryZoneName}<br>` : ""}
        ${data.deliveryMethodName ? `<strong>Mode :</strong> ${data.deliveryMethodName}` : ""}
      </p>
    </div>

    <p style="margin-top: 20px; font-size: 14px; color: #333;">
      Cliquez ci-dessous pour confirmer en 1 clic que le colis est prêt pour le passage du livreur (aucune connexion requise) :
    </p>

    <p style="margin-top: 16px; font-size: 13px; color: #666;">
      Vous préférez répondre sur WhatsApp ?
      <a href="${waReadyHref}" style="color: #16a34a; font-weight: bold; text-decoration: underline;">
        Confirmer directement sur WhatsApp Colobane
      </a>
    </p>
  `;

  return {
    subject: `Nouvelle commande Colobane #${data.orderNumber} — ${formatPrice(data.sellerSubtotal)}`,
    html: baseEmailTemplate({
      title: "Nouvelle commande reçue",
      preheader: `${data.brandName} : commande #${data.orderNumber} (${formatPrice(data.sellerSubtotal)})`,
      content,
      ctaButton: {
        text: "Confirmer le colis (sans connexion)",
        url: data.sellerMagicUrl,
      },
    }),
  };
}

/**
 * Helper function to format prices
 */
function formatPrice(amount: number): string {
  return new Intl.NumberFormat('fr-SN', {
    style: 'currency',
    currency: 'XOF',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(amount);
}
