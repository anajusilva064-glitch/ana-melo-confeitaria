import { NextRequest, NextResponse } from 'next/server';
import { enviarMensagemWhatsAppDireta } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const rl = checkRateLimit({ req, keyPrefix: 'wa-notify', limit: 40, windowMs: 10 * 60 * 1000 });
  if (!rl.allowed) return rl.response;

  // Apenas administradores aprovados podem disparar mensagens arbitrárias pelo WhatsApp do ateliê.
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const phone = String(body?.phone || '').trim().slice(0, 30);
    const message = String(body?.message || '').trim().slice(0, 4000);
    const orderNumber = String(body?.orderNumber || '').trim().slice(0, 30);
    const status = String(body?.status || '').trim().slice(0, 30);
    const customerName = String(body?.customerName || '').trim().slice(0, 120);
    const customerPhone = String(body?.customerPhone || '').trim().slice(0, 30);
    const customerMessage = String(body?.customerMessage || '').trim().slice(0, 4000);

    const digits = phone.replace(/\D/g, '');
    if (!digits || digits.length < 10 || digits.length > 15 || !message) {
      return NextResponse.json(
        { error: 'Telefone válido (10-15 dígitos) e mensagem são obrigatórios.' },
        { status: 400 }
      );
    }

    const res = await enviarMensagemWhatsAppDireta(digits, message);

    if (!res.success) {
      console.warn(`[WhatsApp Notification Falha] Pedido: ${orderNumber} - ${res.error}`);
    } else {
      console.log(`[WhatsApp Notification Enviado] Pedido: ${orderNumber} | Status: ${status}`);
    }

    let customerSent = false;
    const custDigits = customerPhone.replace(/\D/g, '');
    if (custDigits.length >= 10 && custDigits.length <= 15 && customerMessage && custDigits !== digits) {
      try {
        const resCust = await enviarMensagemWhatsAppDireta(custDigits, customerMessage);
        customerSent = resCust.success;
      } catch (errCust) {
        console.warn('[WhatsApp Cliente Aviso] Falha ao notificar cliente:', errCust);
      }
    }

    const overallSuccess = res.success || customerSent;
    return NextResponse.json(
      {
        success: overallSuccess,
        messageId: res.messageId,
        error: overallSuccess ? undefined : res.error || 'Falha ao enviar mensagem pelo WhatsApp.',
        phone: digits,
        orderNumber,
        customerName,
        status,
        customerNotified: customerSent,
      },
      { status: overallSuccess ? 200 : 503 }
    );
  } catch (error: unknown) {
    console.error('[WhatsApp Notification] Erro inesperado:', error);
    return NextResponse.json({ error: 'Erro interno no processamento da notificação.' }, { status: 500 });
  }
}
