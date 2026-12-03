import { NextRequest, NextResponse } from 'next/server';
import { enviarMensagemWhatsAppDireta } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  // Apenas administradores aprovados podem disparar mensagens arbitrárias pelo WhatsApp do ateliê.
  // Confirmações automáticas de clientes acontecem exclusivamente via /api/orders/confirm após pagamento aprovado.
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const {
      phone,
      message,
      orderNumber,
      status,
      customerName,
      customerPhone,
      customerMessage,
    } = body;

    if (!phone || !message) {
      return NextResponse.json(
        { error: 'Telefone e mensagem são obrigatórios.' },
        { status: 400 }
      );
    }

    const res = await enviarMensagemWhatsAppDireta(phone, message);

    if (!res.success) {
      console.warn(`[WhatsApp Notification Falha] Pedido: ${orderNumber} - ${res.error}`);
    } else {
      console.log(`[WhatsApp Notification Enviado] Para: ${phone} | Pedido: ${orderNumber} | Status: ${status}`);
    }

    let customerSent = false;
    if (customerPhone && customerMessage && customerPhone !== phone) {
      try {
        const resCust = await enviarMensagemWhatsAppDireta(customerPhone, customerMessage);
        customerSent = resCust.success;
      } catch (errCust) {
        console.warn(`[WhatsApp Cliente Aviso] Falha para ${customerPhone}:`, errCust);
      }
    }

    return NextResponse.json({
      success: res.success || customerSent,
      messageId: res.messageId,
      phone,
      orderNumber,
      customerName,
      status,
      customerNotified: customerSent,
    });
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : 'Erro no processamento da notificação';
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
