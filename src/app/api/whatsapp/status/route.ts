import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { obterStatusWhatsApp } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  await headers();
  const rl = checkRateLimit({ req, keyPrefix: 'wa-status', limit: 60, windowMs: 60 * 1000 });
  if (!rl.allowed) return rl.response;

  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const status = await obterStatusWhatsApp();
    return NextResponse.json(status, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    });
  } catch (error: unknown) {
    console.error('[WhatsApp Status] Erro:', error);
    return NextResponse.json({ success: false, error: 'Erro ao obter status do WhatsApp.' }, { status: 500 });
  }
}
