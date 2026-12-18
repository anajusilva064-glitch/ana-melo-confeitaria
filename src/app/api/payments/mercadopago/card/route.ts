import { NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  getMercadoPagoConfig,
  isMpOrderApproved,
  isMpOrderPending,
  mpRequest,
  signPaymentToken,
  translateMpStatusDetail,
} from '@/lib/mercadopago';
import { validateOrderItemsAndAmountAsync } from '@/lib/order-pricing';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  const rl = checkRateLimit({
    req,
    keyPrefix: 'mp-card',
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) return rl.response;

  try {
    const { configured } = getMercadoPagoConfig();
    if (!configured) {
      return NextResponse.json(
        { success: false, error: 'Gateway de pagamento via cartão não configurado no momento.' },
        { status: 503 }
      );
    }

    const body = await req.json();
    const token = String(body.token || '').trim();
    const paymentMethodId = String(body.payment_method_id || '').trim();
    const paymentTypeId = String(body.payment_type_id || '').trim();
    const installments = Math.max(1, Math.min(12, Math.floor(Number(body.installments) || 1)));
    const amount = Math.round((Number(body.transaction_amount) || 0) * 100) / 100;
    const description = String(body.description || 'Pedido Ana Melo Confeitaria').slice(0, 200);
    const externalReference = String(body.externalReference || `AM-${Date.now()}`).slice(0, 64);
    const payerEmail = String(body.payer?.email || '').trim().toLowerCase();
    const identification = body.payer?.identification;

    if (!token || !paymentMethodId) {
      return NextResponse.json(
        { success: false, error: 'Dados do cartão incompletos ou token inválido.' },
        { status: 400 }
      );
    }
    if (amount <= 0) {
      return NextResponse.json({ success: false, error: 'Valor inválido para cobrança.' }, { status: 400 });
    }
    if (!payerEmail || !payerEmail.includes('@')) {
      return NextResponse.json({ success: false, error: 'Informe um e-mail válido.' }, { status: 400 });
    }

    // Validação autoritativa no servidor (ignora passCardFee/cardFeePercent/deliveryFee enviados pelo navegador)
    const isPreOrder = body.isPreOrder !== undefined ? Boolean(body.isPreOrder) : Boolean(body.isHalfDeposit);
    const deliveryType = body.deliveryType === 'delivery' ? 'delivery' : 'pickup';
    const priceCheck = await validateOrderItemsAndAmountAsync({
      items: body.items,
      isPreOrder,
      deliveryType,
      scheduledDate: body.scheduledDate ? String(body.scheduledDate).slice(0, 10) : undefined,
      requestedHalfDeposit: Boolean(body.isHalfDeposit),
      submittedAmount: amount,
      isCard: true,
    });
    if (!priceCheck.valid) {
      return NextResponse.json({ success: false, error: priceCheck.error }, { status: 400 });
    }

    const amountStr = priceCheck.expectedCardGross.toFixed(2);
    const resolvedType =
      paymentTypeId === 'debit_card' || paymentMethodId.startsWith('deb')
        ? 'debit_card'
        : 'credit_card';

    const payload: Record<string, unknown> = {
      type: 'online',
      processing_mode: 'automatic',
      total_amount: amountStr,
      external_reference: externalReference,
      description,
      payer: {
        email: payerEmail,
        ...(identification?.type && identification?.number
          ? {
              identification: {
                type: String(identification.type).slice(0, 10),
                number: String(identification.number).replace(/\D/g, '').slice(0, 14),
              },
            }
          : {}),
      },
      transactions: {
        payments: [
          {
            amount: amountStr,
            payment_method: {
              id: paymentMethodId,
              type: resolvedType,
              token,
              installments,
            },
          },
        ],
      },
    };

    const idempotencyKey = `card-${externalReference}-${crypto.randomUUID()}`;
    const { ok, status, data } = await mpRequest<any>('/v1/orders', {
      method: 'POST',
      body: payload,
      idempotencyKey,
    });

    if (!ok) {
      console.error('[MP Card Orders] Erro API:', status, data);
      const mpMessage =
        data?.errors?.[0]?.message ||
        data?.cause?.[0]?.description ||
        data?.message ||
        'Não foi possível processar o pagamento no cartão.';
      return NextResponse.json({ success: false, error: mpMessage }, { status: 400 });
    }

    const firstPay = data?.transactions?.payments?.[0] || {};
    const approved = isMpOrderApproved(data);
    const pending = isMpOrderPending(data);
    const resolvedStatus = approved
      ? 'approved'
      : pending
      ? 'in_process'
      : String(firstPay.status || data.status || 'rejected');
    const statusDetail = String(firstPay.status_detail || data.status_detail || '');
    const friendlyMessage = translateMpStatusDetail(resolvedStatus, statusDetail);
    const paymentId = String(data.id);
    const paymentToken = signPaymentToken(paymentId);

    return NextResponse.json({
      success: approved || pending,
      paymentId,
      paymentToken,
      status: resolvedStatus,
      statusDetail,
      friendlyMessage,
      approved,
      transactionAmount: parseFloat(data.total_amount) || priceCheck.expectedCardGross,
      installments,
    });
  } catch (err: unknown) {
    console.error('[MP Card Orders] Falha inesperada:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao processar pagamento no cartão.' },
      { status: 500 }
    );
  }
}
