import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { detectMercadoPagoSandbox, getMercadoPagoConfig } from '@/lib/mercadopago';

export async function GET() {
  await headers();
  const { configured, publicKey } = getMercadoPagoConfig();
  const isSandbox = configured ? await detectMercadoPagoSandbox() : false;

  return NextResponse.json(
    {
      configured,
      publicKey: configured ? publicKey : null,
      isSandbox,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
