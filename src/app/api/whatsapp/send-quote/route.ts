import { NextRequest, NextResponse } from 'next/server';
import {
  enviarDocumentoWhatsAppDireto,
  enviarMensagemWhatsAppDireta,
} from '@/lib/whatsapp-baileys';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

const MAX_PDF_BASE64_LENGTH = 5_500_000; // ~4 MB em base64

export async function POST(req: NextRequest) {
  const rl = checkRateLimit({ req, keyPrefix: 'wa-quote', limit: 30, windowMs: 10 * 60 * 1000 });
  if (!rl.allowed) return rl.response;

  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const phone = String(body?.phone || '').trim().slice(0, 30);
    const message = String(body?.message || '').trim().slice(0, 4000);
    const pdfBase64Raw = typeof body?.pdfBase64 === 'string' ? body.pdfBase64.trim() : '';
    const fileNameRaw = String(body?.fileName || 'Orcamento-Ana-Melo.pdf')
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .slice(0, 100);

    if (!phone) {
      return NextResponse.json(
        { success: false, error: 'Informe o número de WhatsApp do cliente (com DDD).' },
        { status: 400 }
      );
    }

    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      return NextResponse.json(
        { success: false, error: 'Número de WhatsApp inválido. Informe DDD + número.' },
        { status: 400 }
      );
    }

    if (!message && !pdfBase64Raw) {
      return NextResponse.json(
        { success: false, error: 'Mensagem ou PDF do orçamento é obrigatório.' },
        { status: 400 }
      );
    }

    // Quando o PDF em base64 é enviado, dispara o documento PDF direto com a mensagem + link na legenda
    if (pdfBase64Raw) {
      if (pdfBase64Raw.length > MAX_PDF_BASE64_LENGTH) {
        return NextResponse.json(
          { success: false, error: 'Arquivo PDF excede o limite permitido.' },
          { status: 400 }
        );
      }

      const cleanedBase64 = pdfBase64Raw.includes(',')
        ? pdfBase64Raw.split(',')[1] || ''
        : pdfBase64Raw;
      const pdfBuffer = Buffer.from(cleanedBase64, 'base64');

      // Valida assinatura mágica %PDF-
      if (pdfBuffer.length < 100 || pdfBuffer.subarray(0, 4).toString('ascii') !== '%PDF') {
        return NextResponse.json(
          { success: false, error: 'Arquivo PDF inválido.' },
          { status: 400 }
        );
      }

      const docRes = await enviarDocumentoWhatsAppDireto({
        telefone: digits,
        pdfBuffer,
        fileName: fileNameRaw.endsWith('.pdf') ? fileNameRaw : `${fileNameRaw}.pdf`,
        caption: message,
      });

      if (docRes.success) {
        return NextResponse.json({
          success: true,
          sentAs: 'document',
          messageId: docRes.messageId,
        });
      }

      return NextResponse.json(
        {
          success: false,
          error:
            docRes.error ||
            'WhatsApp do ateliê não está conectado. Conecte lendo o QR Code em Configurações.',
        },
        { status: 503 }
      );
    }

    const textRes = await enviarMensagemWhatsAppDireta(digits, message);
    if (!textRes.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            textRes.error ||
            'WhatsApp do ateliê não está conectado. Conecte lendo o QR Code em Configurações.',
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      sentAs: 'text',
      messageId: textRes.messageId,
    });
  } catch (error: unknown) {
    console.error('[WhatsApp Quote] Erro:', error);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao enviar orçamento via API do WhatsApp.' },
      { status: 500 }
    );
  }
}
