import { initialCustomOptions, initialProducts, initialSettings } from '@/lib/mock-data';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import { getSupabasePublicServer } from '@/lib/supabase-server';
import { PublicStoreSettings } from '@/lib/store-state-db';
import { CustomOrderOption, OrderItem, Product } from '@/types';

const MIN_UNIT_PRICE_BY_SWEET_LINE = {
  traditional: 1.4,
  gourmet: 1.8,
  fine: 3.5,
};

export type AuthoritativeCatalog = {
  products: Product[];
  customOptions: CustomOrderOption[];
  settings: PublicStoreSettings;
};

let cachedCatalog: { data: AuthoritativeCatalog; loadedAt: number } | null = null;
const CATALOG_CACHE_TTL_MS = 15_000;

/**
 * Carrega catálogo e configurações oficiais diretamente do Supabase (`store_state`, scope='public')
 * com cache curto de 15s no servidor. Nunca confia em preços ou flags enviados pelo navegador.
 */
export async function loadAuthoritativeCatalog(): Promise<AuthoritativeCatalog> {
  const now = Date.now();
  if (cachedCatalog && now - cachedCatalog.loadedAt < CATALOG_CACHE_TTL_MS) {
    return cachedCatalog.data;
  }

  let products: Product[] = initialProducts;
  let customOptions: CustomOrderOption[] = initialCustomOptions;
  let settings: PublicStoreSettings = {
    storeName: initialSettings.storeName,
    tagline: initialSettings.tagline,
    whatsapp: initialSettings.whatsapp,
    instagram: initialSettings.instagram,
    instagramUrl: initialSettings.instagramUrl,
    isResidential: initialSettings.isResidential,
    showExactAddressPublicly: initialSettings.showExactAddressPublicly,
    publicAddressText: initialSettings.publicAddressText,
    pixKey: initialSettings.pixKey,
    pixKeyType: initialSettings.pixKeyType,
    pixReceiverName: initialSettings.pixReceiverName,
    pixCity: initialSettings.pixCity,
    enableCardPayment: initialSettings.enableCardPayment,
    cardPaymentLink: initialSettings.cardPaymentLink,
    passCardFeeToCustomer: initialSettings.passCardFeeToCustomer,
    cardFeePercent: initialSettings.cardFeePercent,
    enableHalfDepositForPreOrders: initialSettings.enableHalfDepositForPreOrders,
    minNoticeDaysSweets: initialSettings.minNoticeDaysSweets,
    minNoticeDaysCakes: initialSettings.minNoticeDaysCakes,
    blockedDates: initialSettings.blockedDates,
    defaultDeliveryFee: initialSettings.defaultDeliveryFee,
    freeDeliveryMinAmount: initialSettings.freeDeliveryMinAmount,
    minNoticeHoursReady: initialSettings.minNoticeHoursReady,
    minNoticeHoursCustom: initialSettings.minNoticeHoursCustom,
    businessHours: initialSettings.businessHours,
    isOpen: initialSettings.isOpen,
  };

  const db = getSupabasePublicServer();
  if (db) {
    try {
      const { data: rows } = await db
        .from('store_state')
        .select('key, data')
        .eq('scope', 'public')
        .in('key', ['products', 'custom_options', 'public_settings']);

      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row.key === 'products' && Array.isArray(row.data) && row.data.length > 0) {
            products = row.data as Product[];
          } else if (
            row.key === 'custom_options' &&
            Array.isArray(row.data) &&
            row.data.length > 0
          ) {
            customOptions = row.data as CustomOrderOption[];
          } else if (row.key === 'public_settings' && row.data && typeof row.data === 'object') {
            settings = {
              ...settings,
              ...(row.data as Partial<PublicStoreSettings>),
            };
          }
        }
      }
    } catch (err) {
      console.warn('[Order Pricing] Falha ao ler catálogo do Supabase, usando fallback:', err);
    }
  }

  const data: AuthoritativeCatalog = { products, customOptions, settings };
  cachedCatalog = { data, loadedAt: now };
  return data;
}

function normalizeLabel(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseFlavorSelectionLine(raw: string): { qty: number; flavorName: string } {
  const trimmed = String(raw || '').trim();
  // Formato "50x Ninho com Nutella"
  const prefixMatch = trimmed.match(/^(\d+)\s*x\s+(.+)$/i);
  if (prefixMatch) {
    return {
      qty: Math.max(1, parseInt(prefixMatch[1], 10) || 25),
      flavorName: prefixMatch[2].replace(/\([^)]*\)/g, '').trim(),
    };
  }
  // Formato "Brigadeiro (Tradicional - 50 un)" ou "Brigadeiro - 50 un"
  const suffixQtyMatch = trimmed.match(/(\d+)\s*(?:un(?:d|idades?)?|doces?)\b/i);
  const qty = suffixQtyMatch ? Math.max(1, parseInt(suffixQtyMatch[1], 10) || 25) : 25;
  const flavorName = trimmed
    .replace(/\([^)]*\)/g, '')
    .replace(/[-–:]\s*\d+\s*(?:un(?:d|idades?)?|x)?\s*$/i, '')
    .trim();
  return { qty, flavorName: flavorName || trimmed };
}

function computeMinimumUnitPrice(
  item: OrderItem,
  prod: Product,
  customOptionsByNormName: Map<string, CustomOrderOption>
): number {
  const details = item.customDetails;

  // Caso 1: Doces personalizados com lista de sabores e quantidades
  if (details?.selectedFlavors && details.selectedFlavors.length > 0) {
    let flavorsTotal = 0;
    let totalUnits = 0;

    for (const flv of details.selectedFlavors) {
      const { qty, flavorName } = parseFlavorSelectionLine(flv);
      const opt = customOptionsByNormName.get(normalizeLabel(flavorName));

      let unit = MIN_UNIT_PRICE_BY_SWEET_LINE.traditional;
      if (opt?.type === 'sweet_fine') {
        unit = opt.extraPrice > 0 ? opt.extraPrice : MIN_UNIT_PRICE_BY_SWEET_LINE.fine;
      } else if (opt?.type === 'sweet_gourmet') {
        unit = MIN_UNIT_PRICE_BY_SWEET_LINE.gourmet;
      } else if (opt?.type === 'sweet_traditional') {
        unit = MIN_UNIT_PRICE_BY_SWEET_LINE.traditional;
      } else if (prod.productType === 'sweets' && prod.price >= 170) {
        // Fallback conservador se um sabor novo não casou pelo nome em produto gourmet/fino
        unit = MIN_UNIT_PRICE_BY_SWEET_LINE.gourmet;
      }

      flavorsTotal += qty * unit;
      totalUnits += qty;
    }

    if (totalUnits > 0 && flavorsTotal > 0) {
      let extra = 0;
      if (details.wrapperType) {
        const wrapOpt = customOptionsByNormName.get(normalizeLabel(details.wrapperType));
        if (wrapOpt && wrapOpt.extraPrice > 0) {
          extra += wrapOpt.extraPrice * (totalUnits / 100);
        }
      }
      return Math.round((flavorsTotal + extra) * 100) / 100;
    }
  }

  // Caso 2: Bolo personalizado — base oficial do produto + acréscimo de tamanho/recheio/extras
  if (prod.productType === 'cake' || normalizeLabel(prod.name).includes('bolo')) {
    let total = Number(prod.price) || 0;
    if (details?.size) {
      const sizeOpt = customOptionsByNormName.get(normalizeLabel(details.size));
      if (sizeOpt && sizeOpt.extraPrice > 0) total += sizeOpt.extraPrice;
    }
    if (details?.topping) {
      const topOpt = customOptionsByNormName.get(normalizeLabel(details.topping));
      if (topOpt && topOpt.extraPrice > 0) total += topOpt.extraPrice;
    }
    if (Array.isArray(details?.fillings)) {
      for (const f of details.fillings) {
        const fOpt = customOptionsByNormName.get(normalizeLabel(f));
        if (fOpt && fOpt.extraPrice > 0) total += fOpt.extraPrice;
      }
    }
    if (Array.isArray(details?.extras)) {
      for (const ex of details.extras) {
        const exOpt = customOptionsByNormName.get(normalizeLabel(ex));
        if (exOpt && exOpt.extraPrice > 0) total += exOpt.extraPrice;
      }
    }
    return Math.round(total * 100) / 100;
  }

  // Caso 3: Produto direto do cardápio oficial (nunca aceita valor abaixo do preço cadastrado)
  return Math.round((Number(prod.price) || 0) * 100) / 100;
}

export type PriceValidationResult =
  | {
      valid: true;
      subtotal: number;
      deliveryFee: number;
      grandTotal: number;
      isHalfDeposit: boolean;
      expectedPayNow: number;
      passCardFee: boolean;
      cardFeePercent: number;
      expectedCardGross: number;
      sanitizedItems: OrderItem[];
      storeSettings: PublicStoreSettings;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Validação autoritativa no servidor (lê produtos, opções e configurações diretamente do Supabase):
 * - Bloqueia productIds inexistentes ou indisponíveis (sem fallback R$ 1,00!)
 * - Bloqueia quantidades <= 0, não-inteiras ou acima do estoque (pronta entrega)
 * - Bloqueia encomendas em datas fechadas / férias (`blockedDates`)
 * - Recalcula frete, sinal 50% (só permitido em encomendas se habilitado) e taxa do cartão 100% pelo servidor!
 */
export async function validateOrderItemsAndAmountAsync(params: {
  items: unknown;
  isPreOrder: boolean;
  deliveryType?: 'pickup' | 'delivery';
  scheduledDate?: string;
  requestedHalfDeposit?: boolean;
  submittedAmount: number;
  isCard?: boolean;
}): Promise<PriceValidationResult> {
  const { items, isPreOrder, deliveryType = 'pickup', scheduledDate, submittedAmount, isCard = false } = params;

  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, error: 'Carrinho vazio ou itens inválidos.' };
  }
  if (items.length > 50) {
    return { valid: false, error: 'Número máximo de itens por pedido excedido.' };
  }

  const catalog = await loadAuthoritativeCatalog();
  const productsById = new Map(catalog.products.map((p) => [p.id, p]));
  const customOptionsByNormName = new Map(
    catalog.customOptions.map((o) => [normalizeLabel(o.name), o])
  );

  // Valida bloqueio de agenda / férias no servidor para encomendas
  if (isPreOrder && scheduledDate) {
    const cleanDate = String(scheduledDate).slice(0, 10);
    const blocked = (catalog.settings.blockedDates || []).find((b) => b.date === cleanDate);
    if (blocked) {
      return {
        valid: false,
        error: `A data ${cleanDate.split('-').reverse().join('/')} está fechada na agenda (${
          blocked.reason || 'Indisponível'
        }). Escolha outra data.`,
      };
    }
  }

  let serverMinSubtotal = 0;
  let declaredSubtotal = 0;
  const sanitizedItems: OrderItem[] = [];
  const requestedQtyByReadyProd = new Map<string, number>();

  for (const raw of items) {
    const item = raw as Partial<OrderItem>;
    const productId = String(item?.productId || '').trim();
    const prod = productsById.get(productId);

    // Nunca aceita produto inexistente ou oculto da loja
    if (!prod || !prod.isAvailable) {
      return {
        valid: false,
        error: `O item "${String(item?.productName || 'desconhecido').slice(0, 60)}" não está disponível no cardápio oficial.`,
      };
    }

    const qty = Number(item?.quantity);
    const unitPrice = Number(item?.unitPrice);
    const totalPrice = Number(item?.totalPrice);

    if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
      return {
        valid: false,
        error: 'Quantidade inválida detectada em um item do pedido.',
      };
    }

    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || !Number.isFinite(totalPrice) || totalPrice <= 0) {
      return {
        valid: false,
        error: 'Valor unitário inválido detectado em um item do pedido.',
      };
    }

    // Para Pronta Entrega, valida disponibilidade no Mini-Estoque da vitrine
    if (!isPreOrder && !prod.isCustomOrder && typeof prod.stock === 'number') {
      const accQty = (requestedQtyByReadyProd.get(prod.id) || 0) + qty;
      requestedQtyByReadyProd.set(prod.id, accQty);
      if (accQty > prod.stock) {
        return {
          valid: false,
          error: `Estoque insuficiente de "${prod.name}" para pronta entrega (disponível: ${prod.stock}).`,
        };
      }
    }

    const expectedLineDeclared = Math.round(unitPrice * qty * 100) / 100;
    if (Math.abs(expectedLineDeclared - totalPrice) > 0.05) {
      return {
        valid: false,
        error: 'Divergência no subtotal de um item do carrinho.',
      };
    }

    const minUnit = computeMinimumUnitPrice(item as OrderItem, prod, customOptionsByNormName);
    if (minUnit <= 0 || unitPrice + 0.01 < minUnit) {
      return {
        valid: false,
        error: `Preço abaixo do valor oficial do cardápio para "${prod.name}".`,
      };
    }

    const effectiveUnit = Math.max(unitPrice, minUnit);
    const effectiveLineTotal = Math.round(effectiveUnit * qty * 100) / 100;

    serverMinSubtotal += minUnit * qty;
    declaredSubtotal += effectiveLineTotal;

    sanitizedItems.push({
      id: String(item.id || `it-${Date.now()}-${sanitizedItems.length}`).slice(0, 64),
      productId: prod.id,
      productName: prod.name,
      quantity: qty,
      unitPrice: effectiveUnit,
      totalPrice: effectiveLineTotal,
      customDetails: item.customDetails,
    });
  }

  const authoritativeSubtotal = Math.round(Math.max(declaredSubtotal, serverMinSubtotal) * 100) / 100;

  // Taxa de entrega calculada exclusivamente pelo servidor
  let deliveryFee = 0;
  if (!isPreOrder && deliveryType === 'delivery') {
    const defaultFee = Math.max(0, Number(catalog.settings.defaultDeliveryFee) || 0);
    const freeMin = Math.max(0, Number(catalog.settings.freeDeliveryMinAmount) || 0);
    deliveryFee = freeMin > 0 && authoritativeSubtotal >= freeMin ? 0 : Math.round(defaultFee * 100) / 100;
  }

  const grandTotal = Math.round((authoritativeSubtotal + deliveryFee) * 100) / 100;

  // Sinal 50% só permitido para ENCOMENDAS quando habilitado nas configurações oficiais da loja
  const allowHalfDeposit = Boolean(
    isPreOrder && catalog.settings.enableHalfDepositForPreOrders && params.requestedHalfDeposit
  );
  const expectedPayNow = allowHalfDeposit
    ? Math.round((grandTotal / 2) * 100) / 100
    : grandTotal;

  // Repasse de taxa do cartão definido exclusivamente pelas configurações oficiais do servidor
  const passCardFee = Boolean(catalog.settings.passCardFeeToCustomer ?? true);
  const cardFeePercent = Math.max(0, Math.min(30, Number(catalog.settings.cardFeePercent ?? 4.99)));
  const expectedCardGross =
    isCard && passCardFee && cardFeePercent > 0
      ? calculateCardChargeWithFee(expectedPayNow, cardFeePercent).grossAmount
      : expectedPayNow;

  const targetExpected = isCard ? expectedCardGross : expectedPayNow;
  const cleanSubmitted = Math.round((Number(submittedAmount) || 0) * 100) / 100;

  // Nunca permite pagar menos do que o calculado no servidor
  if (cleanSubmitted <= 0 || cleanSubmitted + 0.05 < targetExpected) {
    return {
      valid: false,
      error: 'O valor enviado para pagamento não corresponde ao valor oficial do pedido.',
    };
  }

  return {
    valid: true,
    subtotal: authoritativeSubtotal,
    deliveryFee,
    grandTotal,
    isHalfDeposit: allowHalfDeposit,
    expectedPayNow,
    passCardFee,
    cardFeePercent,
    expectedCardGross,
    sanitizedItems,
    storeSettings: catalog.settings,
  };
}
