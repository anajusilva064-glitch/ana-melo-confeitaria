import { NextRequest, NextResponse } from 'next/server';
import { desconectarWhatsApp } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const rl = checkRateLimit({ req, keyPrefix: 'wa-disconnect', limit: 10, windowMs: 5 * 60 * 1000 });
  if (!rl.allowed) return rl.response;

  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const res = await desconectarWhatsApp();
    return NextResponse.json(res);
  } catch (error: unknown) {
    console.error('[WhatsApp Disconnect] Erro:', error);
    return NextResponse.json({ success: false, error: 'Erro ao desconectar WhatsApp.' }, { status: 500 });
  }
}
