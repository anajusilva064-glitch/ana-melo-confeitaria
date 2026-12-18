import { NextResponse } from 'next/server';
import {
  getMercadoPagoConfig,
  mpRequest,
  verifyMercadoPagoWebhookSignature,
} from '@/lib/mercadopago';
import { checkRateLimit } from '@/lib/rate-limit';

/**
 * Webhook oficial do Mercado Pago (Orders API + Payments v1).
 * Exige assinatura criptográfica válida `x-signature` (com janela de timestamp ±5 min)
 * quando MERCADOPAGO_WEBHOOK_SECRET está definido (obrigatório em produção).
 */
export async function POST(req: Request) {
  const rl = checkRateLimit({
    req,
    keyPrefix: 'mp-webhook',
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) return rl.response;

  try {
    const { configured, webhookSecret } = getMercadoPagoConfig();
    if (!configured) {
      return NextResponse.json({ received: true, ignored: 'not_configured' });
    }

    // Em produção, nunca aceita webhooks sem segredo configurado
    if (!webhookSecret) {
      if (process.env.NODE_ENV === 'production') {
        console.error('[MP Webhook] MERCADOPAGO_WEBHOOK_SECRET não configurado em produção.');
        return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 503 });
      }
      return NextResponse.json({ received: true, ignored: 'no_secret_dev' });
    }

    const url = new URL(req.url);
    const body = await req.json().catch(() => ({}));

    const topic = body?.type || body?.topic || url.searchParams.get('type') || url.searchParams.get('topic');
    const dataId =
      body?.data?.id ||
      url.searchParams.get('data.id') ||
      url.searchParams.get('id') ||
      null;

    if (!dataId) {
      return NextResponse.json({ error: 'Missing notification data id' }, { status: 400 });
    }

    const valid = verifyMercadoPagoWebhookSignature({
      xSignature: req.headers.get('x-signature'),
      xRequestId: req.headers.get('x-request-id'),
      dataId: String(dataId),
      secret: webhookSecret,
    });

    if (!valid) {
      console.warn('[MP Webhook] Assinatura inválida ou expirada rejeitada.');
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const cleanId = String(dataId).replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanId) {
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
