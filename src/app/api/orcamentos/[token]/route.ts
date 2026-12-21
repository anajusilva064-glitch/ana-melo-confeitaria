import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';
import { sanitizeQuoteForPublic } from '@/lib/quotes';
import { PublicStoreSettings } from '@/lib/store-state-db';
import { Quote } from '@/types';

const TOKEN_REGEX = /^[a-zA-Z0-9_-]{16,64}$/;

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const rate = checkRateLimit({
    req,
    keyPrefix: 'public-quote-view',
    limit: 40,
    windowMs: 60_000,
  });
  if (!rate.allowed) return rate.response;

  const { token } = await context.params;
  const cleanToken = (token || '').trim();

  if (!TOKEN_REGEX.test(cleanToken)) {
    return NextResponse.json(
      { success: false, error: 'Orçamento não encontrado.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return NextResponse.json(
      { success: false, error: 'Serviço temporariamente indisponível.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('store_state')
      .select('key, data')
      .in('key', ['quotes', 'public_settings']);

    if (error) {
      console.error('[GET /api/orcamentos/[token]] Erro Supabase:', error.message);
      return NextResponse.json(
        { success: false, error: 'Não foi possível carregar este orçamento.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let quotesList: Quote[] = [];
    let publicSettings: Partial<PublicStoreSettings> = {};

    if (Array.isArray(data)) {
      for (const row of data) {
        if (row.key === 'quotes' && Array.isArray(row.data)) {
          quotesList = row.data as Quote[];
        } else if (row.key === 'public_settings' && row.data && typeof row.data === 'object') {
          publicSettings = row.data as Partial<PublicStoreSettings>;
        }
      }
    }

    const found = quotesList.find((q) => q?.publicToken === cleanToken);
    if (!found) {
      return NextResponse.json(
        { success: false, error: 'Orçamento não encontrado ou link expirado.' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        success: true,
        quote: sanitizeQuoteForPublic(found),
        store: {
          storeName: publicSettings.storeName || 'Ana Melo Confeitaria',
          tagline: publicSettings.tagline || 'Doces finos, gourmet e bolos artesanais sob encomenda',
          whatsapp: publicSettings.whatsapp || '(44) 99973-9472',
          instagram: publicSettings.instagram || '@anameloconfeitaria',
          instagramUrl: publicSettings.instagramUrl || 'https://instagram.com',
          publicAddressText: publicSettings.publicAddressText || 'Umuarama - PR',
          address: publicSettings.showExactAddressPublicly ? publicSettings.address : undefined,
        },
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      }
    );
  } catch (err) {
    console.error('[GET /api/orcamentos/[token]] Falha inesperada:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao buscar orçamento.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
