import { NextRequest, NextResponse } from 'next/server';
import { iniciarConexaoWhatsApp } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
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
    const errorMsg = err instanceof Error ? err.message : 'Erro ao gerar QR Code';
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}
