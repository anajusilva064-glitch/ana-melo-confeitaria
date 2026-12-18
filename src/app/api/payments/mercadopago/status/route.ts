import { NextResponse } from 'next/server';
import {
  getMercadoPagoConfig,
  isMpOrderApproved,
  isMpOrderPending,
  mpRequest,
  translateMpStatusDetail,
  verifyPaymentToken,
} from '@/lib/mercadopago';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  const rl = checkRateLimit({
    req,
    keyPrefix: 'mp-status',
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rl.response;

  try {
    const { configured } = getMercadoPagoConfig();
    if (!configured) {
      return NextResponse.json({ success: false, error: 'Mercado Pago não configurado.' }, { status: 503 });
    }

    const body = await req.json();
    const rawId = String(body.paymentId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const paymentToken = String(body.paymentToken || '').trim();
    if (!rawId) {
      return NextResponse.json({ success: false, error: 'paymentId inválido.' }, { status: 400 });
    }

    // Impede que terceiros consultem status/valores de pagamentos de outros clientes
    if (!verifyPaymentToken(rawId, paymentToken)) {
      return NextResponse.json(
        { success: false, error: 'Token de verificação de pagamento inválido ou expirado.' },
        { status: 403 }
      );
    }

    const isOrderId = /^ORD/i.test(rawId);
    const endpoint = isOrderId ? `/v1/orders/${rawId}` : `/v1/payments/${rawId}`;

    const { ok, data } = await mpRequest<any>(endpoint, { method: 'GET' });

    if (!ok) {
      return NextResponse.json(
        { success: false, error: 'Pagamento não encontrado no Mercado Pago.' },
        { status: 404 }
      );
    }

    if (isOrderId) {
      const firstPay = data?.transactions?.payments?.[0] || {};
      const approved = isMpOrderApproved(data);
      const pending = isMpOrderPending(data);
      const resolvedStatus = approved
        ? 'approved'
        : pending
        ? 'pending'
        : String(firstPay.status || data.status || 'rejected');
      const statusDetail = String(firstPay.status_detail || data.status_detail || '');

      return NextResponse.json(
        {
          success: true,
          paymentId: String(data.id),
          status: resolvedStatus,
          statusDetail,
          approved,
          friendlyMessage: translateMpStatusDetail(resolvedStatus, statusDetail),
          transactionAmount: parseFloat(data.total_amount) || 0,
        },
        {
          headers: { 'Cache-Control': 'no-store' },
        }
      );
    }

    const paymentStatus = String(data.status || 'pending');
    const statusDetail = String(data.status_detail || '');

    return NextResponse.json(
      {
        success: true,
        paymentId: String(data.id),
        status: paymentStatus,
        statusDetail,
        approved: paymentStatus === 'approved',
        friendlyMessage: translateMpStatusDetail(paymentStatus, statusDetail),
        transactionAmount: data.transaction_amount,
        dateApproved: data.date_approved || null,
      },
      {
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err: unknown) {
    console.error('[MP Status] Falha:', err);
    return NextResponse.json(
      { success: false, error: 'Erro ao consultar status do pagamento.' },
      { status: 500 }
    );
  }
}
