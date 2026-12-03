import { NextResponse } from 'next/server';
import {
  getMercadoPagoConfig,
  mpRequest,
  verifyMercadoPagoWebhookSignature,
} from '@/lib/mercadopago';

/**
 * Webhook oficial do Mercado Pago (Orders API + Payments v1).
 * Valida assinatura `x-signature` (quando MERCADOPAGO_WEBHOOK_SECRET estiver definido)
 * e confirma o status real diretamente na API do Mercado Pago.
 */
export async function POST(req: Request) {
  try {
    const { configured, webhookSecret } = getMercadoPagoConfig();
    if (!configured) {
      return NextResponse.json({ received: true, ignored: 'not_configured' });
    }

    const url = new URL(req.url);
    const body = await req.json().catch(() => ({}));

    const topic = body?.type || body?.topic || url.searchParams.get('type') || url.searchParams.get('topic');
    const dataId =
      body?.data?.id ||
      url.searchParams.get('data.id') ||
      url.searchParams.get('id') ||
      null;

    if (webhookSecret && dataId) {
      const valid = verifyMercadoPagoWebhookSignature({
        xSignature: req.headers.get('x-signature'),
        xRequestId: req.headers.get('x-request-id'),
        dataId: String(dataId),
        secret: webhookSecret,
      });

      if (!valid) {
        console.warn('[MP Webhook] Assinatura inválida rejeitada.');
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
      }
    }

    if (dataId) {
      const cleanId = String(dataId).replace(/[^a-zA-Z0-9_-]/g, '');
      if (topic === 'order' || /^ORD/i.test(cleanId)) {
        const { ok, data } = await mpRequest<any>(`/v1/orders/${cleanId}`, { method: 'GET' });
        if (ok) {
          console.log(`[MP Webhook Order] ${cleanId} -> status=${data.status} ref=${data.external_reference}`);
        }
      } else if (topic === 'payment') {
        const { ok, data } = await mpRequest<any>(`/v1/payments/${cleanId}`, { method: 'GET' });
        if (ok) {
          console.log(`[MP Webhook Payment] ${cleanId} -> status=${data.status} ref=${data.external_reference}`);
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[MP Webhook] Erro ao processar notificação:', err);
    return NextResponse.json({ received: true });
  }
}
