import { NextResponse } from 'next/server';
import {
  getSupabaseAdmin,
  hasServiceRoleKey,
  isServerSupabaseConfigured,
  verifyOptionalCustomerRequest,
} from '@/lib/supabase-server';
import {
  getMercadoPagoConfig,
  isMpOrderApproved,
  mpRequest,
  verifyPaymentToken,
} from '@/lib/mercadopago';
import { validateOrderItemsAndAmountAsync } from '@/lib/order-pricing';
import { enviarMensagemWhatsAppDireta } from '@/lib/whatsapp-baileys';
import { CustomerEventType, CustomerProfile, Order, Product } from '@/types';
import { mergeOrderIntoCustomers } from '@/lib/loyalty';
import { formatCurrency } from '@/lib/utils';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

/**
 * Rota BLINDADA de confirmação de pedido da loja online.
 * NUNCA confia no navegador:
 * 1. Exige `paymentToken` assinado por HMAC pelo próprio servidor ao criar a cobrança.
 * 2. Consulta o `paymentId` DIRETAMENTE na API do Mercado Pago e exige status APROVADO.
 * 3. Revalida itens, preços, estoque, agenda, frete, sinal 50% e taxa do cartão usando o catálogo real do Supabase.
 * 4. Deriva `customerUserId` exclusivamente do token JWT autenticado no header (nunca do body).
 * 5. Garante anti-replay e persistência obrigatória no Supabase via service_role (sem vazamento de PII).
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
    const paymentToken = String(body?.paymentToken || '').trim();
    if (!rawPaymentId) {
      return NextResponse.json(
        { success: false, error: 'ID de pagamento inválido.' },
        { status: 400 }
      );
    }

    if (!verifyPaymentToken(rawPaymentId, paymentToken)) {
      return NextResponse.json(
        { success: false, error: 'Token de verificação de pagamento inválido ou expirado.' },
        { status: 403 }
      );
    }

    // Em produção com Supabase configurado, exige SUPABASE_SERVICE_ROLE_KEY para garantir anti-replay e gravação real
    const db = getSupabaseAdmin();
    if (isServerSupabaseConfigured && (!db || !hasServiceRoleKey)) {
      console.error('[Confirm Order] SUPABASE_SERVICE_ROLE_KEY ausente no servidor.');
      return NextResponse.json(
        {
          success: false,
          error: 'Configuração de segurança do servidor incompleta. Contate o atendimento.',
        },
        { status: 503 }
      );
    }

    const paymentMethod: 'pix' | 'card' = body?.paymentMethod === 'card' ? 'card' : 'pix';
    const isPreOrder = Boolean(body?.isPreOrder);
    const deliveryType = isPreOrder ? 'pickup' : body?.deliveryType === 'delivery' ? 'delivery' : 'pickup';

    const todayLocal = new Intl.DateTimeFormat('fr-CA', {
      timeZone: 'America/Sao_Paulo',
    }).format(new Date());

    const scheduledDate = isPreOrder
      ? String(body?.scheduledDate || todayLocal).slice(0, 10)
      : todayLocal;
    const scheduledTime = isPreOrder
      ? String(body?.scheduledTime || '15:00').slice(0, 20)
      : 'Imediato (30-50 min)';

    // 1. Consulta o pagamento DIRETAMENTE no Mercado Pago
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

    // 2. Anti-replay: se este paymentId já gerou pedido no banco, retorna resumo seguro (sem vazar PII)
    if (db) {
      const { data: existingRows, error: replayCheckErr } = await db
        .from('site_orders')
        .select('id, order_number, order_status, payment_status, order_data')
        .filter('order_data->>paymentGatewayId', 'eq', rawPaymentId)
        .limit(1);

      if (replayCheckErr) {
        console.error('[Confirm Order] Erro ao verificar anti-replay:', replayCheckErr.message);
        return NextResponse.json(
          { success: false, error: 'Erro temporário ao verificar confirmação. Tente novamente.' },
          { status: 500 }
        );
      }

      if (existingRows && existingRows.length > 0 && existingRows[0]?.order_data) {
        const existing = existingRows[0].order_data as Order;
        return NextResponse.json({
          success: true,
          alreadyConfirmed: true,
          paidAmount: paidAmountMp,
          order: {
            id: existing.id,
            orderNumber: existing.orderNumber,
            isPreOrder: existing.isPreOrder,
            scheduledDate: existing.scheduledDate,
            scheduledTime: existing.scheduledTime,
            totalAmount: existing.totalAmount,
            remainingAmount: existing.remainingAmount,
            cardFeeAmount: existing.cardFeeAmount,
            paymentScheme: existing.paymentScheme,
            paymentMethod: existing.paymentMethod,
            paymentStatus: existing.paymentStatus,
            orderStatus: existing.orderStatus,
            paymentGatewayId: existing.paymentGatewayId,
          },
        });
      }
    }

    // 3. Validação autoritativa de catálogo, estoque, agenda, frete, sinal 50% e taxa do cartão no servidor
    const priceCheck = await validateOrderItemsAndAmountAsync({
      items: body?.items,
      isPreOrder,
      deliveryType,
      scheduledDate,
      requestedHalfDeposit: Boolean(body?.isHalfDeposit),
      submittedAmount: paidAmountMp,
      isCard: paymentMethod === 'card',
    });

    if (!priceCheck.valid) {
      console.warn('[Confirm Order] Divergência de preço/regra rejeitada:', priceCheck.error, {
        rawPaymentId,
        paidAmountMp,
      });
      return NextResponse.json(
        { success: false, error: priceCheck.error },
        { status: 400 }
      );
    }

    // 4. Deriva `customerUserId` EXCLUSIVAMENTE da sessão JWT verificada no servidor (nunca do body!)
    const verifiedCustomer = await verifyOptionalCustomerRequest(req);
    const customerUserId = verifiedCustomer?.userId;

    const customerName = String(body?.customerName || '').trim().slice(0, 120);
    const customerPhone = String(body?.customerPhone || '').trim().slice(0, 40);
    const customerEmail = (
      verifiedCustomer?.email || String(body?.customerEmail || '')
    )
      .trim()
      .toLowerCase()
      .slice(0, 120);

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

    const marketingOptIn = body?.marketingOptIn !== false;
    const deliveryAddress =
      !isPreOrder && deliveryType === 'delivery'
        ? String(body?.deliveryAddress || '').trim().slice(0, 200)
        : undefined;
    const deliveryNeighborhood =
      !isPreOrder && deliveryType === 'delivery'
        ? String(body?.deliveryNeighborhood || '').trim().slice(0, 100)
        : undefined;
    const notes = String(body?.notes || '').trim().slice(0, 400) || undefined;

    if (!customerName || !customerPhone) {
      return NextResponse.json(
        { success: false, error: 'Nome e telefone do cliente são obrigatórios.' },
        { status: 400 }
      );
    }

    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const orderNumber = `#${String(Date.now()).slice(-4)}`;
    const isHalfDeposit = priceCheck.isHalfDeposit;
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
      items: priceCheck.sanitizedItems,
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

    // 5. Persiste no Supabase (obrigatório quando configurado — nunca confirma sem gravar!)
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
        console.error('[Confirm Order] Falha crítica ao salvar pedido no Supabase:', dbErr.message);
        return NextResponse.json(
          {
            success: false,
            error: 'Não foi possível registrar o pedido no banco de dados. Tente confirmar novamente.',
          },
          { status: 500 }
        );
      }

      // 5b. Para Pronta Entrega, abate o Mini-Estoque da vitrine diretamente no servidor
      if (!isPreOrder && priceCheck.sanitizedItems.length > 0) {
        try {
          const { data: prodRow } = await db
            .from('store_state')
            .select('data')
            .eq('key', 'products')
            .maybeSingle();

          if (Array.isArray(prodRow?.data)) {
            const qtyByProd = new Map<string, number>();
            for (const item of priceCheck.sanitizedItems) {
              qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + item.quantity);
            }
            const nextProducts = (prodRow.data as Product[]).map((p) => {
              const sold = qtyByProd.get(p.id);
              if (!sold || p.isCustomOrder || typeof p.stock !== 'number') return p;
              return { ...p, stock: Math.max(0, p.stock - sold) };
            });
            await db.from('store_state').upsert(
              {
                key: 'products',
                scope: 'public',
                data: nextProducts,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'key' }
            );
          }
        } catch (stockErr) {
          console.warn('[Confirm Order] Aviso ao atualizar estoque de pronta entrega:', stockErr);
        }
      }

      // 5c. Atualiza a base de Clientes & Fidelidade no servidor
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

    // 6. Dispara notificação WhatsApp diretamente do servidor (usando sempre o número oficial do banco/env)
    const storeName = String(priceCheck.storeSettings.storeName || 'Ana Melo Confeitaria').slice(0, 80);
    const storeWhatsapp = String(
      priceCheck.storeSettings.whatsapp || process.env.STORE_WHATSAPP_NUMBER || '44999739472'
    ).trim();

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
    priceCheck.sanitizedItems.forEach((item, idx) => {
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
  } catch (err: unknown) {
    console.error('[Confirm Order] Erro inesperado:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao confirmar pedido.' },
      { status: 500 }
    );
  }
}
