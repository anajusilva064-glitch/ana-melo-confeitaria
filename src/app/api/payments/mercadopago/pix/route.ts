import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getMercadoPagoConfig, mpRequest, signPaymentToken } from '@/lib/mercadopago';
import { validateOrderItemsAndAmountAsync } from '@/lib/order-pricing';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  const rl = checkRateLimit({
    req,
    keyPrefix: 'mp-pix',
    limit: 15,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) return rl.response;

  try {
    const { configured } = getMercadoPagoConfig();
    if (!configured) {
      return NextResponse.json(
        { success: false, error: 'Gateway de pagamento Pix não configurado no momento.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
    const description = String(body.description || 'Pedido Ana Melo Confeitaria').slice(0, 200);
    const externalReference = String(body.externalReference || `AM-${Date.now()}`).slice(0, 64);

    const payerEmail = String(body.payer?.email || '').trim().toLowerCase();
    const payerName = String(body.payer?.name || 'Cliente').trim().slice(0, 120);
    const payerCpf = String(body.payer?.cpf || '').replace(/\D/g, '');

    if (amount <= 0) {
      return NextResponse.json({ success: false, error: 'Valor inválido para cobrança Pix.' }, { status: 400 });
    }
    if (!payerEmail || !payerEmail.includes('@')) {
      return NextResponse.json({ success: false, error: 'Informe um e-mail válido para gerar o Pix.' }, { status: 400 });
    }

    // Validação autoritativa no servidor (catálogo, estoque, agenda, frete e regra de sinal 50%)
    const isPreOrder = body.isPreOrder !== undefined ? Boolean(body.isPreOrder) : Boolean(body.isHalfDeposit);
    const deliveryType = body.deliveryType === 'delivery' ? 'delivery' : 'pickup';
    const priceCheck = await validateOrderItemsAndAmountAsync({
      items: body.items,
      isPreOrder,
      deliveryType,
      scheduledDate: body.scheduledDate ? String(body.scheduledDate).slice(0, 10) : undefined,
      requestedHalfDeposit: Boolean(body.isHalfDeposit),
      submittedAmount: amount,
      isCard: false,
    });
    if (!priceCheck.valid) {
      return NextResponse.json({ success: false, error: priceCheck.error }, { status: 400 });
    }

    const amountStr = priceCheck.expectedPayNow.toFixed(2);
    const nameParts = payerName.split(/\s+/);
    const firstName = nameParts[0] || 'Cliente';
    const lastName = nameParts.slice(1).join(' ') || 'Confeitaria';

    const payload: Record<string, unknown> = {
      type: 'online',
      processing_mode: 'automatic',
      total_amount: amountStr,
      external_reference: externalReference,
      description,
      payer: {
        email: payerEmail,
        first_name: firstName,
        last_name: lastName,
        ...(payerCpf.length === 11
          ? { identification: { type: 'CPF', number: payerCpf } }
          : {}),
      },
      transactions: {
        payments: [
          {
            amount: amountStr,
            payment_method: {
              id: 'pix',
              type: 'bank_transfer',
            },
            expiration_time: 'PT30M',
          },
        ],
      },
    };

    const idempotencyKey = `pix-${externalReference}-${crypto.randomUUID()}`;
    const { ok, status, data } = await mpRequest<any>('/v1/orders', {
      method: 'POST',
      body: payload,
      idempotencyKey,
    });

    if (!ok) {
      console.error('[MP Pix Orders] Erro API:', status, data);
      const mpMessage =
        data?.errors?.[0]?.message ||
        data?.cause?.[0]?.description ||
        data?.message ||
        'Não foi possível gerar o QR Code Pix no Mercado Pago.';
      return NextResponse.json({ success: false, error: mpMessage }, { status: 400 });
    }

    let orderData = data;
    let firstPay = orderData?.transactions?.payments?.[0] || {};
    let pm = firstPay?.payment_method || {};

    if (!pm.qr_code && orderData?.id) {
      for (let attempt = 0; attempt < 6; attempt++) {
        await new Promise((r) => setTimeout(r, 800));
        const check = await mpRequest<any>(`/v1/orders/${orderData.id}`, { method: 'GET' });
        if (check.ok && check.data) {
          orderData = check.data;
          firstPay = orderData?.transactions?.payments?.[0] || {};
          pm = firstPay?.payment_method || {};
          if (pm.qr_code) break;
        }
      }
    }

    const paymentId = String(orderData.id);
    const paymentToken = signPaymentToken(paymentId);

    return NextResponse.json({
      success: true,
      paymentId,
      paymentToken,
      transactionPaymentId: firstPay.id ? String(firstPay.id) : undefined,
      status: orderData.status || firstPay.status || 'action_required',
      qrCode: pm.qr_code || '',
      qrCodeBase64: pm.qr_code_base64 || '',
      ticketUrl: pm.ticket_url || '',
      expiresAt: firstPay.date_of_expiration || undefined,
      amount: parseFloat(orderData.total_amount) || priceCheck.expectedPayNow,
    });
  } catch (err: unknown) {
    console.error('[MP Pix Orders] Falha inesperada:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao gerar cobrança Pix.' },
      { status: 500 }
    );
  }
}
