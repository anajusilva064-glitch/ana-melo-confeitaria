import { NextRequest, NextResponse } from 'next/server';
import { executarPareamentoWhatsAppAoVivo } from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const rl = checkRateLimit({ req, keyPrefix: 'wa-qr-stream', limit: 20, windowMs: 5 * 60 * 1000 });
  if (!rl.allowed) return rl.response;

  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => ({}));
  const forcarNovoQr = Boolean(body?.forcarNovoQr);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      // Keep-alive a cada 5s para evitar timeout/buffering de proxy durante a leitura do QR
      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          closed = true;
        }
      }, 5000);

      try {
        await executarPareamentoWhatsAppAoVivo({
          forcarNovoQr,
          maxDurationMs: 54000,
          signal: req.signal,
          onEvent: (ev) => send(ev),
        });
      } catch (err) {
        console.error('[WhatsApp QR Stream] Erro:', err);
        send({ type: 'error', message: 'Erro interno ao manter sessão de pareamento.' });
      } finally {
        clearInterval(heartbeat);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {}
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
