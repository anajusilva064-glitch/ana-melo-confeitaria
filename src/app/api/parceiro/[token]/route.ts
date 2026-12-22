import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  calculatePartnerPackagePrice,
  resolvePartnerPortalConfig,
} from '@/lib/partner-portal';
import { DEFAULT_PARTNER_PACKAGE_COMPOSITION } from '@/lib/stock-engine';
import { BlockedDate, Order, PartnerPackageCompositionItem, StoreSettings } from '@/types';

const TOKEN_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^\d{2}:\d{2}$/;

function isLocalNetworkHost(req: Request): boolean {
  const host = (req.headers.get('host') || '').toLowerCase();
  return (
    host.startsWith('localhost:') ||
    host.startsWith('127.0.0.1:') ||
    host.startsWith('192.168.') ||
    host.startsWith('172.16.') ||
    host.startsWith('10.')
  );
}

function getTodayBrazil(): string {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function sanitizePartnerOrderForPortal(order: Order) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    eventName: order.partnerInfo?.eventName || order.customerName,
    scheduledDate: order.scheduledDate,
    scheduledTime: order.scheduledTime || '15:00',
    packageType:
      order.partnerInfo?.packageType ||
      order.items?.[0]?.productName ||
      'Pacote de Doces',
    totalAmount: order.totalAmount,
    orderStatus: order.orderStatus,
    notes: order.notes || '',
    submittedBy: order.partnerInfo?.submittedBy || null,
    submittedAt: order.partnerInfo?.submittedAt || order.createdAt,
    submittedVia: order.partnerInfo?.submittedVia || 'partner_excel',
  };
}

async function loadLivePortalContext(cleanToken: string) {
  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) return null;

  const { data: stateRows, error: stateErr } = await supabaseAdmin
    .from('store_state')
    .select('key, data')
    .in('key', ['settings', 'public_settings']);

  if (stateErr) {
    throw new Error(`Erro ao carregar configurações: ${stateErr.message}`);
  }

  let settings: Partial<StoreSettings> = {};
  let publicSettings: Partial<StoreSettings> = {};

  if (Array.isArray(stateRows)) {
    for (const row of stateRows) {
      if (row.key === 'settings' && row.data && typeof row.data === 'object') {
        settings = row.data as Partial<StoreSettings>;
      } else if (row.key === 'public_settings' && row.data && typeof row.data === 'object') {
        publicSettings = row.data as Partial<StoreSettings>;
      }
    }
  }

  const portalConfig = resolvePartnerPortalConfig(settings.partnerPortal);
  const tokenMatches = portalConfig.enabled && portalConfig.token === cleanToken;
  if (!tokenMatches) {
    return { authorized: false as const };
  }

  const blockedDates: BlockedDate[] = Array.isArray(settings.blockedDates)
    ? settings.blockedDates
    : [];

  const packageComposition: PartnerPackageCompositionItem[] =
    Array.isArray(settings.partnerPackageComposition) &&
    settings.partnerPackageComposition.length > 0
      ? settings.partnerPackageComposition
      : DEFAULT_PARTNER_PACKAGE_COMPOSITION;

  // Busca pedidos do parceiro (últimos 30 dias + futuros)
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - 30);
  const cutoffIso = cutoffDate.toISOString().slice(0, 10);

  const { data: orderRows } = await supabaseAdmin
    .from('site_orders')
    .select('order_data')
    .eq('source', 'partner_excel')
    .gte('scheduled_date', cutoffIso)
    .order('scheduled_date', { ascending: true })
    .limit(200);

  const orders = Array.isArray(orderRows)
    ? orderRows
        .map((r: { order_data?: unknown }) => r?.order_data as Order)
        .filter((o): o is Order => Boolean(o && o.id && o.orderStatus !== 'cancelled'))
        .map(sanitizePartnerOrderForPortal)
    : [];

  return {
    authorized: true as const,
    supabaseAdmin,
    portalConfig,
    packageComposition,
    blockedDates,
    orders,
    store: {
      storeName: settings.storeName || publicSettings.storeName || 'Ana Melo Confeitaria',
      whatsapp: settings.whatsapp || publicSettings.whatsapp || '(44) 99973-9472',
    },
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const rate = checkRateLimit({
    req,
    keyPrefix: 'partner-portal-get',
    limit: 60,
    windowMs: 60_000,
  });
  if (!rate.allowed) return rate.response;

  const { token } = await context.params;
  const cleanToken = (token || '').trim();

  if (!TOKEN_REGEX.test(cleanToken)) {
    return NextResponse.json(
      { success: false, error: 'Link do parceiro inválido.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const live = await loadLivePortalContext(cleanToken);

    if (live) {
      if (!live.authorized) {
        return NextResponse.json(
          { success: false, error: 'Link do parceiro não encontrado ou desativado.' },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      return NextResponse.json(
        {
          success: true,
          mode: 'live',
          config: {
            partnerName: live.portalConfig.partnerName,
            staffNames: live.portalConfig.staffNames,
            allowCustomStaffName: live.portalConfig.allowCustomStaffName ?? true,
            unitPricePerSweet: live.portalConfig.unitPricePerSweet,
            packages: live.portalConfig.packages,
            defaultComposition: live.packageComposition,
          },
          blockedDates: live.blockedDates,
          orders: live.orders,
          store: live.store,
        },
        {
          status: 200,
          headers: {
            'Cache-Control': 'no-store, max-age=0',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        }
      );
    }

    // Modo protótipo local (quando rodando em localhost / rede local sem SUPABASE_SERVICE_ROLE_KEY)
    if (isLocalNetworkHost(req)) {
      const demoConfig = resolvePartnerPortalConfig({
        token: cleanToken,
        partnerName: 'Buffet Parceiro',
        staffNames: ['Juliana', 'Carla', 'Marcos', 'Recepção'],
        allowCustomStaffName: true,
      });

      return NextResponse.json(
        {
          success: true,
          mode: 'local_preview',
          config: {
            partnerName: demoConfig.partnerName,
            staffNames: demoConfig.staffNames,
            allowCustomStaffName: demoConfig.allowCustomStaffName ?? true,
            unitPricePerSweet: demoConfig.unitPricePerSweet,
            packages: demoConfig.packages,
            defaultComposition: DEFAULT_PARTNER_PACKAGE_COMPOSITION,
          },
          blockedDates: [],
          orders: [],
          store: {
            storeName: 'Ana Melo Confeitaria',
            whatsapp: '(44) 99973-9472',
          },
        },
        {
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
        }
      );
    }

    return NextResponse.json(
      { success: false, error: 'Serviço temporariamente indisponível.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[GET /api/parceiro/[token]] Erro:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao abrir portal do parceiro.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const rate = checkRateLimit({
    req,
    keyPrefix: 'partner-portal-post',
    limit: 30,
    windowMs: 10 * 60_000,
  });
  if (!rate.allowed) return rate.response;

  const { token } = await context.params;
  const cleanToken = (token || '').trim();

  if (!TOKEN_REGEX.test(cleanToken)) {
    return NextResponse.json(
      { success: false, error: 'Link do parceiro inválido.' },
      { status: 404 }
    );
  }

  try {
    const body = await req.json();
    const submittedBy = String(body?.submittedBy || '').trim().slice(0, 60);
    const eventName = String(body?.eventName || '').trim().slice(0, 100);
    const scheduledDate = String(body?.scheduledDate || '').trim();
    const scheduledTimeRaw = String(body?.scheduledTime || '15:00').trim();
    const scheduledTime = TIME_REGEX.test(scheduledTimeRaw) ? scheduledTimeRaw : '15:00';
    const quantityToDefine = Boolean(body?.quantityToDefine);
    const baseQuantity = Math.max(0, Math.round(Number(body?.baseQuantity ?? body?.quantity) || 0));
    const extraQuantity = Math.max(0, Math.round(Number(body?.extraQuantity) || 0));
    const extraFlavorNote = String(body?.extraFlavorNote || '').trim().slice(0, 160);
    const rawQuantity = baseQuantity + extraQuantity;
    const notes = String(body?.notes || '').trim().slice(0, 300);

    if (!eventName || eventName.length < 2) {
      return NextResponse.json(
        { success: false, error: 'Informe o nome da festa ou cliente.' },
        { status: 400 }
      );
    }

    if (!DATE_REGEX.test(scheduledDate)) {
      return NextResponse.json(
        { success: false, error: 'Escolha uma data válida no calendário.' },
        { status: 400 }
      );
    }

    const todayBrazil = getTodayBrazil();
    if (scheduledDate < todayBrazil) {
      return NextResponse.json(
        { success: false, error: 'Não é possível agendar para uma data que já passou.' },
        { status: 400 }
      );
    }

    if (!quantityToDefine && (rawQuantity < 10 || rawQuantity > 5000)) {
      return NextResponse.json(
        { success: false, error: 'Informe uma quantidade válida (entre 10 e 5.000 doces).' },
        { status: 400 }
      );
    }

    const live = await loadLivePortalContext(cleanToken);

    if (live) {
      if (!live.authorized) {
        return NextResponse.json(
          { success: false, error: 'Link do parceiro inválido ou desativado.' },
          { status: 404 }
        );
      }

      const blockedMatch = live.blockedDates.find((b) => b.date === scheduledDate);
      if (blockedMatch) {
        return NextResponse.json(
          {
            success: false,
            error: `Esta data está indisponível na agenda da confeitaria${
              blockedMatch.reason ? ` (${blockedMatch.reason})` : ''
            }.`,
          },
          { status: 409 }
        );
      }

      const quantity = quantityToDefine ? 0 : rawQuantity;
      const basePrice = quantityToDefine
        ? 0
        : calculatePartnerPackagePrice(baseQuantity, live.portalConfig);
      const extraPrice = quantityToDefine
        ? 0
        : Math.round(extraQuantity * (live.portalConfig.unitPricePerSweet || 1.29) * 100) / 100;
      const totalAmount = Math.round((basePrice + extraPrice) * 100) / 100;
      const packageLabel = quantityToDefine
        ? 'Pacote a Escolher — Quantidade a confirmar'
        : extraQuantity > 0
        ? `Pacote ${baseQuantity} un + ${extraQuantity} adicionais (${quantity} un)`
        : `Pacote de Doces (${quantity} un)`;
      const combinedNotes = [
        extraQuantity > 0 && extraFlavorNote ? `Adicionais (+${extraQuantity} un): ${extraFlavorNote}` : '',
        notes,
      ]
        .filter(Boolean)
        .join(' · ');

      const nowIso = new Date().toISOString();
      const dayPart = scheduledDate.split('-')[2] || '00';
      const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
      const orderId = `ord-portal-${Date.now()}-${suffix.toLowerCase()}`;
      const orderNumber = `#PP-${dayPart}${suffix}`;

      const rawSummary = [
        eventName,
        quantityToDefine ? 'Quantidade a confirmar' : `${quantity} un`,
        submittedBy ? `Registrado por ${submittedBy}` : 'Via Portal do Parceiro',
        notes ? `Obs: ${notes}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      const newOrder: Order = {
        id: orderId,
        orderNumber,
        customerName: eventName,
        customerPhone: submittedBy ? `Portal Parceiro (${submittedBy})` : 'Portal do Parceiro',
        isPreOrder: true,
        source: 'partner_excel',
        deliveryType: 'pickup',
        deliveryFee: 0,
        scheduledDate,
        scheduledTime,
        items: [
          {
            id: `it-${orderId}`,
            productId: 'prod-cento-tradicional',
            productName: packageLabel,
            quantity: 1,
            unitPrice: totalAmount,
            totalPrice: totalAmount,
          },
        ],
        totalAmount,
        paymentMethod: 'pix',
        paymentStatus: 'pending',
        paymentConfirmedByUser: false,
        orderStatus: 'received',
        notes:
          combinedNotes ||
          (submittedBy
            ? `Registrado via Portal do Parceiro por ${submittedBy}`
            : 'Registrado via Portal do Parceiro'),
        createdAt: nowIso,
        partnerInfo: {
          eventName,
          packageType: packageLabel,
          rawText: rawSummary,
          ...(submittedBy ? { submittedBy } : {}),
          submittedAt: nowIso,
          submittedVia: 'partner_portal',
        },
      };

      const { error: upsertError } = await live.supabaseAdmin.from('site_orders').upsert(
        {
          id: newOrder.id,
          order_number: newOrder.orderNumber,
          customer_name: newOrder.customerName,
          scheduled_date: newOrder.scheduledDate,
          source: newOrder.source,
          order_status: newOrder.orderStatus,
          payment_status: newOrder.paymentStatus,
          order_data: newOrder,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );

      if (upsertError) {
        console.error('[POST /api/parceiro/[token]] Erro ao gravar site_orders:', upsertError.message);
        return NextResponse.json(
          { success: false, error: 'Não foi possível salvar a encomenda agora. Tente novamente.' },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          success: true,
          mode: 'live',
          order: sanitizePartnerOrderForPortal(newOrder),
        },
        { status: 201 }
      );
    }

    // Modo protótipo local (sem SUPABASE_SERVICE_ROLE_KEY no .env.local)
    if (isLocalNetworkHost(req)) {
      const demoConfig = resolvePartnerPortalConfig({ token: cleanToken });
      const quantity = quantityToDefine ? 0 : rawQuantity;
      const basePrice = quantityToDefine
        ? 0
        : calculatePartnerPackagePrice(baseQuantity, demoConfig);
      const extraPrice = quantityToDefine
        ? 0
        : Math.round(extraQuantity * (demoConfig.unitPricePerSweet || 1.29) * 100) / 100;
      const totalAmount = Math.round((basePrice + extraPrice) * 100) / 100;
      const packageLabel = quantityToDefine
        ? 'Pacote a Escolher — Quantidade a confirmar'
        : extraQuantity > 0
        ? `Pacote ${baseQuantity} un + ${extraQuantity} adicionais (${quantity} un)`
        : `Pacote de Doces (${quantity} un)`;
      const combinedNotes = [
        extraQuantity > 0 && extraFlavorNote ? `Adicionais (+${extraQuantity} un): ${extraFlavorNote}` : '',
        notes,
      ]
        .filter(Boolean)
        .join(' · ');
      const nowIso = new Date().toISOString();
      const dayPart = scheduledDate.split('-')[2] || '00';
      const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
      const orderId = `ord-portal-${Date.now()}-${suffix.toLowerCase()}`;

      const demoOrder: Order = {
        id: orderId,
        orderNumber: `#PP-${dayPart}${suffix}`,
        customerName: eventName,
        customerPhone: submittedBy ? `Portal Parceiro (${submittedBy})` : 'Portal do Parceiro',
        isPreOrder: true,
        source: 'partner_excel',
        deliveryType: 'pickup',
        deliveryFee: 0,
        scheduledDate,
        scheduledTime,
        items: [
          {
            id: `it-${orderId}`,
            productId: 'prod-cento-tradicional',
            productName: packageLabel,
            quantity: 1,
            unitPrice: totalAmount,
            totalPrice: totalAmount,
          },
        ],
        totalAmount,
        paymentMethod: 'pix',
        paymentStatus: 'pending',
        paymentConfirmedByUser: false,
        orderStatus: 'received',
        notes:
          combinedNotes ||
          (submittedBy
            ? `Registrado via Portal do Parceiro por ${submittedBy}`
            : 'Registrado via Portal do Parceiro'),
        createdAt: nowIso,
        partnerInfo: {
          eventName,
          packageType: packageLabel,
          rawText: submittedBy
            ? `${eventName} · ${packageLabel} · Por ${submittedBy}`
            : `${eventName} · ${packageLabel}`,
          ...(submittedBy ? { submittedBy } : {}),
          submittedAt: nowIso,
          submittedVia: 'partner_portal',
        },
      };

      return NextResponse.json(
        {
          success: true,
          mode: 'local_preview',
          order: sanitizePartnerOrderForPortal(demoOrder),
          fullOrderForLocalPreview: demoOrder,
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      { success: false, error: 'Serviço temporariamente indisponível.' },
      { status: 503 }
    );
  } catch (err) {
    console.error('[POST /api/parceiro/[token]] Erro:', err);
    return NextResponse.json(
      { success: false, error: 'Erro interno ao registrar encomenda.' },
      { status: 500 }
    );
  }
}
