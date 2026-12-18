import { NextRequest, NextResponse } from 'next/server';
import { enviarMensagemWhatsAppDireta } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const rl = checkRateLimit({ req, keyPrefix: 'wa-loyalty', limit: 30, windowMs: 10 * 60 * 1000 });
  if (!rl.allowed) return rl.response;

  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const phone = String(body?.phone || '').trim().slice(0, 30);
    const message = String(body?.message || '').trim().slice(0, 4000);
    const customerName = String(body?.customerName || '').trim().slice(0, 120);

    if (!phone || !message) {
      return NextResponse.json(
        { success: false, error: 'Telefone e mensagem são obrigatórios.' },
        { status: 400 }
      );
    }

    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      return NextResponse.json(
        { success: false, error: 'Número de WhatsApp inválido para este cliente.' },
        { status: 400 }
      );
    }

    const res = await enviarMensagemWhatsAppDireta(digits, message);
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
    console.error('[WhatsApp Loyalty] Erro:', error);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao enviar lembrete via WhatsApp.' },
      { status: 500 }
    );
  }
}
