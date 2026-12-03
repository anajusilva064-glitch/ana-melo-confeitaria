import { NextRequest, NextResponse } from 'next/server';
import { desconectarWhatsApp } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const res = await desconectarWhatsApp();
    return NextResponse.json(res);
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : 'Erro ao desconectar';
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}
