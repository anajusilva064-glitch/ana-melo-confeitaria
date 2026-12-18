import { NextRequest, NextResponse } from 'next/server';
import { iniciarConexaoWhatsApp } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const rl = checkRateLimit({ req, keyPrefix: 'wa-qr', limit: 15, windowMs: 5 * 60 * 1000 });
  if (!rl.allowed) return rl.response;

  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const forcarNovoQr = Boolean(body?.forcarNovoQr);

    const status = await iniciarConexaoWhatsApp({
      forcarNovoQr,
      timeoutMs: 14000,
    });

    return NextResponse.json(status);
  } catch (err: unknown) {
    console.error('[WhatsApp QR] Erro:', err);
    return NextResponse.json({ success: false, error: 'Erro interno ao gerar QR Code.' }, { status: 500 });
  }
}
