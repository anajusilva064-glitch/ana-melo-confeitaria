import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { obterStatusWhatsApp } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  await headers();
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
    const errorMsg = error instanceof Error ? error.message : 'Erro ao obter status';
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}
