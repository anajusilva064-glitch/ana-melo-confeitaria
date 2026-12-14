import { NextResponse } from 'next/server';
import { getSupabaseAdmin, hasServiceRoleKey } from '@/lib/supabase-server';
import {
  getMercadoPagoConfig,
  isMpOrderApproved,
  mpRequest,
} from '@/lib/mercadopago';
import { validateOrderItemsAndAmount } from '@/lib/order-pricing';
import { enviarMensagemWhatsAppDireta } from '@/lib/whatsapp-baileys';
import { CustomerEventType, CustomerProfile, Order, OrderItem } from '@/types';
import { mergeOrderIntoCustomers } from '@/lib/loyalty';
import { formatCurrency } from '@/lib/utils';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

/**
 * Rota BLINDADA de confirmação de pedido da loja online.
 * NUNCA confia no navegador:
 * 1. Valida itens, quantidades (>= 1) e valores reais do cardápio no servidor.
 * 2. Consulta o `paymentId` DIRETAMENTE na API do Mercado Pago e exige status APROVADO.
 * 3. Confere que o valor realmente pago no Mercado Pago cobre o valor esperado.
 * 4. Impede reuso (replay) do mesmo `paymentId` no banco `site_orders`.
 * 5. Grava o pedido no Supabase pelo servidor (service_role) e dispara o WhatsApp.
 */
export async function POST(req: Request) {
  const rl = checkRateLimit({
    req,
    keyPrefix: 'orders-confirm',
    limit: 15,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) return rl.response;

  try {
    const { configured } = getMercadoPagoConfig();
    if (!configured) {
      return NextResponse.json(
        { success: false, error: 'Gateway de pagamento não configurado.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const rawPaymentId = String(body?.paymentId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!rawPaymentId) {
      return NextResponse.json(
        { success: false, error: 'ID de pagamento inválido.' },
        { status: 400 }
      );
    }

    const paymentMethod: 'pix' | 'card' = body?.paymentMethod === 'card' ? 'card' : 'pix';
    const isHalfDeposit = Boolean(body?.isHalfDeposit);
    const passCardFee = Boolean(body?.passCardFee);
    const cardFeePercent = Number(body?.cardFeePercent) || 0;
    const deliveryFee = Math.max(0, Number(body?.deliveryFee) || 0);
    const items = body?.items as OrderItem[];

    // 1. Consulta o pagamento DIRETAMENTE no Mercado Pago (impossível forjar no navegador)
    const isOrderId = /^ORD/i.test(rawPaymentId);
    const endpoint = isOrderId ? `/v1/orders/${rawPaymentId}` : `/v1/payments/${rawPaymentId}`;
    const mpRes = await mpRequest<any>(endpoint, { method: 'GET' });

    if (!mpRes.ok || !mpRes.data) {
      return NextResponse.json(
        { success: false, error: 'Pagamento não localizado no Mercado Pago.' },
        { status: 402 }
      );
    }

    const approved = isOrderId
      ? isMpOrderApproved(mpRes.data)
      : String(mpRes.data?.status || '').toLowerCase() === 'approved';

    if (!approved) {
      return NextResponse.json(
        { success: false, error: 'Pagamento ainda não foi aprovado pelo Mercado Pago.' },
        { status: 402 }
      );
    }

    const paidAmountMp = isOrderId
      ? parseFloat(mpRes.data?.total_amount || '0')
      : Number(mpRes.data?.transaction_amount || 0);

    // 2. Valida quantidades (>= 1), preços mínimos do cardápio e se o valor pago no MP cobre o pedido
    const priceCheck = validateOrderItemsAndAmount({
      items,
      deliveryFee,
      isHalfDeposit,
      submittedAmount: paidAmountMp,
      isCard: paymentMethod === 'card',
      passCardFee,
      cardFeePercent,
    });

    if (!priceCheck.valid) {
      console.warn('[Confirm Order] Divergência de preço rejeitada:', priceCheck.error, {
        rawPaymentId,
        paidAmountMp,
      });
      return NextResponse.json(
        { success: false, error: priceCheck.error },
        { status: 400 }
      );
    }

    const db = getSupabaseAdmin();

    // 3. Anti-replay: se este paymentId já gerou pedido no banco, retorna o pedido existente sem duplicar
    if (db) {
      const { data: existingRows } = await db
        .from('site_orders')
        .select('order_data')
        .filter('order_data->>paymentGatewayId', 'eq', rawPaymentId)
        .limit(1);

      if (existingRows && existingRows.length > 0 && existingRows[0]?.order_data) {
        return NextResponse.json({
          success: true,
          alreadyConfirmed: true,
          order: existingRows[0].order_data,
        });
      }
    }

    // 4. Monta o pedido oficial validado no servidor
    const customerName = String(body?.customerName || '').trim().slice(0, 120);
    const customerPhone = String(body?.customerPhone || '').trim().slice(0, 40);
    const customerEmail = String(body?.customerEmail || '').trim().toLowerCase().slice(0, 120);
    const rawUserId = String(body?.customerUserId || '').trim();
    const customerUserId = /^[0-9a-f-]{36}$/i.test(rawUserId) ? rawUserId : undefined;
    const eventLabel = String(body?.eventLabel || '').trim().slice(0, 80) || undefined;
    const allowedEventTypes: CustomerEventType[] = [
      'birthday_kids',
      'birthday_adult',
      'wedding',
      'baptism',
      'corporate',
      'other',
    ];
    const rawEventType = String(body?.eventType || '') as CustomerEventType;
    const eventType: CustomerEventType | undefined =
      eventLabel && allowedEventTypes.includes(rawEventType) ? rawEventType : undefined;
    // LGPD: só ativa lembretes de fidelidade se o cliente autorizou (padrão explícito enviado pelo checkout)
    const marketingOptIn = body?.marketingOptIn !== false;
    const isPreOrder = Boolean(body?.isPreOrder);
    const deliveryType = isPreOrder ? 'pickup' : body?.deliveryType === 'delivery' ? 'delivery' : 'pickup';
    const deliveryAddress =
      !isPreOrder && deliveryType === 'delivery'
        ? String(body?.deliveryAddress || '').trim().slice(0, 200)
        : undefined;
    const deliveryNeighborhood =
      !isPreOrder && deliveryType === 'delivery'
        ? String(body?.deliveryNeighborhood || '').trim().slice(0, 100)
        : undefined;

    const todayLocal = new Intl.DateTimeFormat('fr-CA', {
      timeZone: 'America/Sao_Paulo',
    }).format(new Date());

    const scheduledDate = isPreOrder
      ? String(body?.scheduledDate || todayLocal).slice(0, 10)
      : todayLocal;
    const scheduledTime = isPreOrder
      ? String(body?.scheduledTime || '15:00').slice(0, 20)
      : 'Imediato (30-50 min)';
    const notes = String(body?.notes || '').trim().slice(0, 400) || undefined;

    if (!customerName || !customerPhone) {
      return NextResponse.json(
        { success: false, error: 'Nome e telefone do cliente são obrigatórios.' },
        { status: 400 }
      );
    }

    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const orderNumber = `#${String(Date.now()).slice(-4)}`;
    const remainingAmount = isHalfDeposit
      ? Math.max(0, Math.round((priceCheck.grandTotal - priceCheck.expectedPayNow) * 100) / 100)
      : 0;
    const cardFeeAmount =
      paymentMethod === 'card'
        ? Math.max(0, Math.round((paidAmountMp - priceCheck.expectedPayNow) * 100) / 100)
        : 0;

    const confirmedOrder: Order = {
      id: orderId,
      orderNumber,
      customerName,
      customerPhone,
      customerEmail: customerEmail || undefined,
      customerUserId,
      eventLabel,
      eventType,
      marketingOptIn,
      isPreOrder,
      source: 'storefront',
      deliveryType,
      deliveryAddress,
      deliveryNeighborhood,
      deliveryFee: priceCheck.deliveryFee,
      scheduledDate,
      scheduledTime,
      items,
      totalAmount: priceCheck.grandTotal,
      paymentMethod,
      paymentStatus: isHalfDeposit ? 'pending' : 'paid',
      paymentConfirmedByUser: true,
      paidAt: todayLocal,
      orderStatus: 'received',
      notes,
      createdAt: new Date().toISOString(),
      paymentScheme: isHalfDeposit ? 'half_deposit' : 'full',
      depositAmount: isHalfDeposit ? priceCheck.expectedPayNow : undefined,
      depositPaid: isHalfDeposit ? true : undefined,
      remainingAmount: isHalfDeposit ? remainingAmount : undefined,
      remainingPaid: !isHalfDeposit,
      pixPayload: body?.pixCode ? String(body.pixCode).slice(0, 500) : undefined,
      paymentGatewayId: rawPaymentId,
      cardFeeAmount: cardFeeAmount > 0 ? cardFeeAmount : undefined,
    };

    // 5. Persiste no Supabase pelo servidor (usando service_role)
    if (db) {
      const { error: dbErr } = await db.from('site_orders').upsert(
        {
          id: confirmedOrder.id,
          order_number: confirmedOrder.orderNumber,
          customer_name: confirmedOrder.customerName,
          scheduled_date: confirmedOrder.scheduledDate || null,
          source: 'storefront',
          order_status: confirmedOrder.orderStatus,
          payment_status: confirmedOrder.paymentStatus,
          order_data: confirmedOrder,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      if (dbErr) {
        console.warn('[Confirm Order] Erro ao salvar no Supabase:', dbErr.message);
      }

      // 5b. Atualiza a base de Clientes & Fidelidade no servidor (quando service_role está configurada)
      if (hasServiceRoleKey) {
        try {
          const { data: custRow } = await db
            .from('store_state')
            .select('data')
            .eq('key', 'customers')
            .maybeSingle();

          const currentCustomers = Array.isArray(custRow?.data)
            ? (custRow.data as CustomerProfile[])
            : [];

          const updatedCustomers = mergeOrderIntoCustomers(
            currentCustomers,
            confirmedOrder,
            eventLabel,
            eventType || 'other'
          );

          await db.from('store_state').upsert(
            {
              key: 'customers',
              scope: 'private',
              data: updatedCustomers,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'key' }
          );
        } catch (loyaltyErr) {
          console.warn('[Confirm Order] Aviso ao atualizar fidelidade:', loyaltyErr);
        }
      }
    }

    // 6. Dispara notificação WhatsApp diretamente do servidor (loja + cliente) — somente após pagamento aprovado!
    // SEGURANÇA: nunca confia em número de WhatsApp da loja enviado pelo navegador (evita desvio de alertas).
    let storeName = 'Ana Melo Confeitaria';
    let storeWhatsapp = (process.env.STORE_WHATSAPP_NUMBER || '44999739472').trim();
    if (db) {
      try {
        const { data: pubSettingsRow } = await db
          .from('store_state')
          .select('data')
          .eq('key', 'public_settings')
          .maybeSingle();
        const pubData = pubSettingsRow?.data as { storeName?: string; whatsapp?: string } | undefined;
        if (pubData?.storeName) storeName = String(pubData.storeName).slice(0, 80);
        if (pubData?.whatsapp) storeWhatsapp = String(pubData.whatsapp).trim();
      } catch {}
    }

    let storeMsg = isPreOrder
      ? `*NOVA ENCOMENDA PAGA ${orderNumber} - ${storeName.toUpperCase()}*\n\n`
      : `*NOVO PEDIDO PAGO (PRONTA ENTREGA) ${orderNumber} - ${storeName.toUpperCase()}*\n\n`;

    storeMsg += `*Cliente:* ${customerName}\n`;
    storeMsg += `*Telefone:* ${customerPhone}\n`;
    if (customerEmail) storeMsg += `*E-mail:* ${customerEmail}\n`;
    if (eventLabel) storeMsg += `*Ocasião / Evento:* ${eventLabel}\n`;

    if (isPreOrder) {
      storeMsg += `*Data de Retirada:* ${scheduledDate.split('-').reverse().join('/')} às ${scheduledTime}\n\n`;
    } else if (deliveryType === 'delivery') {
      storeMsg += `*Delivery:* ${deliveryAddress || ''}, ${deliveryNeighborhood || ''} - Umuarama\n\n`;
    } else {
      storeMsg += `*Retirada:* Balcão no ateliê (~30 min)\n\n`;
    }

    storeMsg += `*ITENS DO PEDIDO:*\n`;
    items.forEach((item, idx) => {
      storeMsg += `${idx + 1}. ${item.quantity}x ${item.productName} - ${formatCurrency(item.totalPrice)}\n`;
      if (item.customDetails?.selectedFlavors?.length) {
        storeMsg += `   - Sabores: ${item.customDetails.selectedFlavors.join(', ')}\n`;
      }
      if (item.customDetails?.dough) storeMsg += `   - Massa: ${item.customDetails.dough}\n`;
      if (item.customDetails?.fillings?.length) {
        storeMsg += `   - Recheios: ${item.customDetails.fillings.join(' + ')}\n`;
      }
    });

    storeMsg += `\n*VALOR DO PEDIDO:* ${formatCurrency(priceCheck.grandTotal)}\n`;
    storeMsg += `*PAGAMENTO APROVADO (Mercado Pago #${rawPaymentId}):* ${formatCurrency(paidAmountMp)} (${paymentMethod === 'card' ? 'Cartão' : 'Pix'})\n`;
    if (isHalfDeposit) {
      storeMsg += `*RESTANTE NA VÉSPERA (50%):* ${formatCurrency(remainingAmount)}\n`;
    }
    if (notes) {
      storeMsg += `\n*Observações:* ${notes}\n`;
    }

    const customerMsg =
      `Olá, *${customerName}*! Pagamento confirmado para o pedido *${orderNumber}* na *${storeName}*.\n\n` +
      `*Pago agora:* ${formatCurrency(paidAmountMp)} (${paymentMethod === 'card' ? 'Cartão' : 'Pix'})\n` +
      (isHalfDeposit ? `*Restante (50%) na véspera:* ${formatCurrency(remainingAmount)}\n` : '') +
      (isPreOrder ? `*Retirada agendada:* ${scheduledDate.split('-').reverse().join('/')} às ${scheduledTime}\n` : '') +
      `\nSua encomenda já está garantida na nossa agenda!`;

    // Dispara WhatsApp sem derrubar a confirmação caso o WhatsApp esteja desconectado
    try {
      if (storeWhatsapp) {
        await enviarMensagemWhatsAppDireta(storeWhatsapp, storeMsg);
      }
      if (customerPhone && customerPhone !== storeWhatsapp) {
        await enviarMensagemWhatsAppDireta(customerPhone, customerMsg);
      }
    } catch (waErr) {
      console.warn('[Confirm Order] Aviso no disparo WhatsApp:', waErr);
    }

    return NextResponse.json({
      success: true,
      order: confirmedOrder,
      paidAmount: paidAmountMp,
    });
  } catch (err: any) {
    console.error('[Confirm Order] Erro inesperado:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro interno ao confirmar pedido.' },
      { status: 500 }
    );
  }
}
