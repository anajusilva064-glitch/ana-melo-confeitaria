import { NextRequest, NextResponse } from 'next/server';
import { enviarMensagemWhatsAppDireta } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const phone = String(body?.phone || '').trim();
    const message = String(body?.message || '').trim();
    const customerName = String(body?.customerName || '').trim();

    if (!phone || !message) {
      return NextResponse.json(
        { success: false, error: 'Telefone e mensagem são obrigatórios.' },
        { status: 400 }
      );
    }

    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      return NextResponse.json(
        { success: false, error: 'Número de WhatsApp inválido para este cliente.' },
        { status: 400 }
      );
    }

    const res = await enviarMensagemWhatsAppDireta(phone, message);
    if (!res.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            res.error ||
            'WhatsApp do ateliê não está conectado no Baileys. Use o envio em 1 clique ou conecte em Configurações.',
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      messageId: res.messageId,
      customerName,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Erro ao enviar lembrete via WhatsApp.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
