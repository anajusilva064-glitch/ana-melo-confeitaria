import {
  Ingredient,
  Order,
  OrderItem,
  PublicQuoteData,
  Quote,
  QuoteDefaults,
  QuoteItem,
  Recipe,
  StoreSettings,
} from '@/types';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import { formatCurrency, getLocalDateString } from '@/lib/utils';

export const DEFAULT_QUOTE_DEFAULTS: QuoteDefaults = {
  defaultValidityDays: 7,
  introMessage:
    'Preparamos esta proposta sob medida para a sua comemoração, com produção 100% artesanal, ingredientes selecionados e acabamento cuidadoso para encantar seus convidados.',
  reservationTerms:
    'A vaga na agenda do ateliê é garantida exclusivamente mediante confirmação do sinal de 50% do valor total. Enquanto o sinal não for confirmado, a data permanece sujeita à disponibilidade.',
  paymentTerms:
    'Aceitamos Pix (sem taxas adicionais) e Cartão de Crédito. Para encomendas, trabalhamos com 50% de sinal na confirmação da data e os 50% restantes acertados até a véspera da retirada.',
  pickupCareTerms:
    'Retirada no ateliê em horário combinado (Umuarama - PR). Recomendamos transportar doces e bolos em superfície plana, de preferência no assoalho do carro com ar-condicionado ligado, evitando exposição direta ao sol.',
  cancellationTerms:
    'Ajustes de sabores ou quantidades podem ser solicitados com até 5 dias de antecedência. Em caso de cancelamento com menos de 5 dias, o sinal cobre os insumos e a reserva exclusiva da data.',
  footerNote:
    'Ficou com alguma dúvida ou deseja ajustar sabores, quantidades ou incluir outro item? É só responder pelo WhatsApp — teremos o maior carinho em adaptar tudo para o seu evento.',
};

export function resolveQuoteDefaults(settings?: Partial<StoreSettings> | null): QuoteDefaults {
  const custom = settings?.quoteDefaults;
  return {
    defaultValidityDays:
      typeof custom?.defaultValidityDays === 'number' && custom.defaultValidityDays >= 1
        ? Math.min(90, Math.round(custom.defaultValidityDays))
        : DEFAULT_QUOTE_DEFAULTS.defaultValidityDays,
    introMessage:
      typeof custom?.introMessage === 'string' && custom.introMessage.trim()
        ? custom.introMessage
        : DEFAULT_QUOTE_DEFAULTS.introMessage,
    reservationTerms:
      typeof custom?.reservationTerms === 'string' && custom.reservationTerms.trim()
        ? custom.reservationTerms
        : DEFAULT_QUOTE_DEFAULTS.reservationTerms,
    paymentTerms:
      typeof custom?.paymentTerms === 'string' && custom.paymentTerms.trim()
        ? custom.paymentTerms
        : DEFAULT_QUOTE_DEFAULTS.paymentTerms,
    pickupCareTerms:
      typeof custom?.pickupCareTerms === 'string' && custom.pickupCareTerms.trim()
        ? custom.pickupCareTerms
        : DEFAULT_QUOTE_DEFAULTS.pickupCareTerms,
    cancellationTerms:
      typeof custom?.cancellationTerms === 'string' && custom.cancellationTerms.trim()
        ? custom.cancellationTerms
        : DEFAULT_QUOTE_DEFAULTS.cancellationTerms,
    footerNote:
      typeof custom?.footerNote === 'string' && custom.footerNote.trim()
        ? custom.footerNote
        : DEFAULT_QUOTE_DEFAULTS.footerNote,
  };
}

/** Gera token público aleatório e não-adivinhável para `/orcamento/[token]` */
export function generateQuoteToken(): string {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '');
    }
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random()
    .toString(36)
    .slice(2)}`.slice(0, 32);
}

/** Gera numeração sequencial elegante por ano: ORC-2026-001, ORC-2026-002... */
export function generateQuoteNumber(existingQuotes: Quote[]): string {
  const year = new Date().getFullYear();
  const prefix = `ORC-${year}-`;
  let maxSeq = 0;

  for (const q of existingQuotes) {
    if (q.quoteNumber?.startsWith(prefix)) {
      const num = parseInt(q.quoteNumber.slice(prefix.length), 10);
      if (Number.isFinite(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function addDaysToDateStr(baseDateStr: string, days: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + Math.max(0, Math.round(days)));
  return getLocalDateString(dt);
}

export function formatDateBR(dateStr?: string): string {
  if (!dateStr) return 'A definir';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function isQuoteExpired(quote: Pick<Quote, 'status' | 'validUntil'>): boolean {
  if (quote.status === 'approved' || quote.status === 'declined') return false;
  if (quote.status === 'expired') return true;
  if (!quote.validUntil) return false;
  return quote.validUntil < getLocalDateString();
}

export function daysSinceIsoDate(iso?: string): number {
  if (!iso) return 0;
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24)));
}

export function calculateQuoteTotals(params: {
  items: QuoteItem[];
  discountType: 'fixed' | 'percent';
  discountValue: number;
  deliveryType: 'pickup' | 'delivery';
  deliveryFee: number;
  enableHalfDeposit: boolean;
  depositPercent?: number;
  passCardFeeToCustomer?: boolean;
  cardFeePercent?: number;
}) {
  const subtotal =
    Math.round(
      params.items.reduce((acc, item) => acc + (Number(item.totalPrice) || 0), 0) * 100
    ) / 100;

  const rawDiscount = Math.max(0, Number(params.discountValue) || 0);
  const discountAmount =
    params.discountType === 'percent'
      ? Math.round(subtotal * (Math.min(100, rawDiscount) / 100) * 100) / 100
      : Math.min(subtotal, Math.round(rawDiscount * 100) / 100);

  const deliveryFee =
    params.deliveryType === 'delivery' ? Math.max(0, Math.round((Number(params.deliveryFee) || 0) * 100) / 100) : 0;

  const totalAmount = Math.max(0, Math.round((subtotal - discountAmount + deliveryFee) * 100) / 100);
  const depositPercent = params.enableHalfDeposit ? Math.max(10, Math.min(90, params.depositPercent ?? 50)) : 100;
  const depositAmount = params.enableHalfDeposit
    ? Math.round(totalAmount * (depositPercent / 100) * 100) / 100
    : totalAmount;
  const remainingAmount = params.enableHalfDeposit
    ? Math.max(0, Math.round((totalAmount - depositAmount) * 100) / 100)
    : 0;

  const shouldPassFee = params.passCardFeeToCustomer ?? true;
  const feePct = params.cardFeePercent ?? 4.99;

  const cardTotal = shouldPassFee
    ? calculateCardChargeWithFee(totalAmount, feePct)
    : { netAmount: totalAmount, feeAmount: 0, grossAmount: totalAmount };

  const cardDeposit = shouldPassFee
    ? calculateCardChargeWithFee(depositAmount, feePct)
    : { netAmount: depositAmount, feeAmount: 0, grossAmount: depositAmount };

  return {
    subtotal,
    discountAmount,
    deliveryFee,
    totalAmount,
    depositPercent,
    depositAmount,
    remainingAmount,
    cardTotal,
    cardDeposit,
  };
}

/** Calculadora de referência para eventos (ajuda no atendimento rápido pelo WhatsApp) */
export function calculatePartyRecommendation(guestCount: number) {
  const guests = Math.max(1, Math.round(guestCount));
  const roundTo25 = (n: number) => Math.max(25, Math.ceil(n / 25) * 25);
  const sweetsMin = roundTo25(guests * 5);
  const sweetsIdeal = roundTo25(guests * 6);
  const sweetsAbundant = roundTo25(guests * 7);
  const cakeKg = Math.max(1, Math.ceil((guests * 0.1) * 2) / 2); // 100g por pessoa, passo 0,5 kg

  return {
    guests,
    sweetsMin,
    sweetsIdeal,
    sweetsAbundant,
    cakeKg,
  };
}

/**
 * Estima custo interno e margem de lucro cruzando os itens do orçamento com as Fichas Técnicas.
 * Uso ESTRITAMENTE interno no painel Admin — nunca aparece para o cliente.
 */
export function estimateQuoteInternalCost(
  items: QuoteItem[],
  recipes: Recipe[],
  ingredients: Ingredient[]
): {
  estimatedCost: number;
  matchedItemsCount: number;
  totalItemsCount: number;
} {
  if (items.length === 0 || recipes.length === 0) {
    return { estimatedCost: 0, matchedItemsCount: 0, totalItemsCount: items.length };
  }

  const ingMap = new Map(ingredients.map((i) => [i.id, i]));

  const getRecipeUnitCost = (recipe: Recipe): number => {
    const ingCost = recipe.ingredients.reduce((sum, r) => {
      const ing = ingMap.get(r.ingredientId);
      return sum + (ing ? (Number(r.quantity) || 0) * ing.costPerUnit : 0);
    }, 0);
    const packCost = recipe.packaging.reduce((sum, r) => {
      const ing = ingMap.get(r.ingredientId);
      return sum + (ing ? (Number(r.quantity) || 0) * ing.costPerUnit : 0);
    }, 0);
    const safeYield = recipe.yieldQuantity > 0 ? recipe.yieldQuantity : 1;
    return (ingCost + packCost) / safeYield;
  };

  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  const recipeCostByName = recipes.map((r) => ({
    recipe: r,
    normName: norm(r.name),
    unitCost: getRecipeUnitCost(r),
  }));

  // Custo médio por categoria para fallback quando um sabor específico ainda não tem ficha
  const avgByCat = (cat: Recipe['category']): number | null => {
    const matches = recipeCostByName.filter((x) => x.recipe.category === cat && x.unitCost > 0);
    if (matches.length === 0) return null;
    return matches.reduce((s, x) => s + x.unitCost, 0) / matches.length;
  };

  const avgTrad = avgByCat('sweet_traditional');
  const avgGourmet = avgByCat('sweet_gourmet');
  const avgFine = avgByCat('sweet_fine');
  const avgCake = avgByCat('cake_base');

  let totalCost = 0;
  let matched = 0;

  for (const item of items) {
    let itemCost = 0;
    let itemMatched = false;

    // 1. Pacote de doces com lista detalhada de sabores ("50x Brigadeiro Gourmet (R$ 1,80/un)")
    if (item.kind === 'sweets' && item.customDetails?.selectedFlavors?.length) {
      let flavorsCost = 0;
      let anyMatched = false;
      for (const fl of item.customDetails.selectedFlavors) {
        const m = fl.match(/^\s*(\d+)\s*x\s*([^(]+)/i);
        const qty = m ? parseInt(m[1], 10) : 0;
        const flavorName = norm(m ? m[2] : fl);
        if (qty <= 0) continue;

        const exact = recipeCostByName.find(
          (r) => r.normName === flavorName || r.normName.includes(flavorName) || flavorName.includes(r.normName)
        );
        if (exact && exact.unitCost > 0) {
          flavorsCost += qty * exact.unitCost;
          anyMatched = true;
        } else {
          const fallback =
            item.title.toLowerCase().includes('fino')
              ? avgFine
              : item.title.toLowerCase().includes('tradicional')
              ? avgTrad
              : avgGourmet ?? avgTrad;
          if (fallback !== null) {
            flavorsCost += qty * fallback;
            anyMatched = true;
          }
        }
      }
      if (anyMatched) {
        itemCost = flavorsCost;
        itemMatched = true;
      }
    }

    // 2. Match por productId ou nome da receita
    if (!itemMatched) {
      const titleNorm = norm(item.title);
      const found =
        (item.productId
          ? recipeCostByName.find((r) => r.recipe.linkedProductId === item.productId)
          : undefined) ||
        recipeCostByName.find(
          (r) => r.normName === titleNorm || titleNorm.includes(r.normName) || r.normName.includes(titleNorm)
        );

      if (found && found.unitCost > 0) {
        itemCost = found.unitCost * Math.max(1, item.quantity);
        itemMatched = true;
      } else if (item.kind === 'cake' && avgCake !== null) {
        itemCost = avgCake * Math.max(1, item.quantity);
        itemMatched = true;
      } else if (item.kind === 'sweets') {
        const fallback = avgGourmet ?? avgTrad;
        if (fallback !== null) {
          itemCost = fallback * Math.max(1, item.quantity);
          itemMatched = true;
        }
      }
    }

    if (itemMatched) {
      totalCost += itemCost;
      matched += 1;
    }
  }

  return {
    estimatedCost: Math.round(totalCost * 100) / 100,
    matchedItemsCount: matched,
    totalItemsCount: items.length,
  };
}

/** Remove qualquer campo interno antes de expor o orçamento na API pública `/api/orcamentos/[token]` */
export function sanitizeQuoteForPublic(quote: Quote): PublicQuoteData {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { internalNotes, convertedOrderId, convertedOrderNumber, ...safe } = quote;
  return safe;
}

/** Gera texto limpo e elegante pronto para enviar no WhatsApp junto com o link online da proposta */
export function buildQuoteWhatsAppMessage(
  quote: Quote,
  settings: Pick<StoreSettings, 'storeName' | 'whatsapp'>,
  publicUrl?: string
): string {
  const firstName = quote.customerName.trim().split(/\s+/)[0] || 'Olá';
  const lines: string[] = [];

  lines.push(`Olá, ${firstName}! Tudo bem?`);
  lines.push(
    `Preparamos com muito carinho o seu orçamento da *${settings.storeName || 'Ana Melo Confeitaria'}* (${quote.quoteNumber}):`
  );
  lines.push('');

  if (quote.eventLabel || quote.eventDate) {
    const eventParts: string[] = [];
    if (quote.eventLabel) eventParts.push(quote.eventLabel);
    if (quote.eventDate) eventParts.push(`Data: ${formatDateBR(quote.eventDate)}`);
    if (quote.eventTime) eventParts.push(`Horário: ${quote.eventTime}`);
    lines.push(`*Evento:* ${eventParts.join(' · ')}`);
    lines.push('');
  }

  lines.push('*Resumo dos itens:*');
  for (const item of quote.items) {
    lines.push(`• ${item.quantity} ${item.unitLabel} — ${item.title}: ${formatCurrency(item.totalPrice)}`);
    if (item.description?.trim()) {
      lines.push(`   _${item.description.trim()}_`);
    }
  }

  lines.push('');
  if (quote.discountAmount > 0) {
    lines.push(`Subtotal: ${formatCurrency(quote.subtotal)}`);
    lines.push(`Desconto especial: -${formatCurrency(quote.discountAmount)}`);
  }
  if (quote.deliveryType === 'delivery' && quote.deliveryFee > 0) {
    lines.push(`Entrega: ${formatCurrency(quote.deliveryFee)}`);
  }

  lines.push(`*Total: ${formatCurrency(quote.totalAmount)}*`);
  if (quote.enableHalfDeposit && quote.depositAmount > 0) {
    lines.push(
      `Sinal para reservar a data (${quote.depositPercent}%): *${formatCurrency(quote.depositAmount)}*`
    );
    lines.push(`Restante na véspera: ${formatCurrency(quote.remainingAmount)}`);
  }

  if (quote.validUntil) {
    lines.push(`Validade da proposta: até ${formatDateBR(quote.validUntil)}`);
  }

  if (publicUrl) {
    lines.push('');
    lines.push('Veja a proposta completa e todos os detalhes pelo link abaixo:');
    lines.push(publicUrl);
  }

  lines.push('');
  lines.push('Qualquer dúvida ou ajuste nos sabores e quantidades, é só me chamar por aqui!');

  return lines.join('\n');
}

/** Converte um orçamento aprovado no payload pronto para criar uma Encomenda no Calendário */
export function buildOrderPayloadFromQuote(
  quote: Quote
): Omit<Order, 'id' | 'orderNumber' | 'createdAt' | 'orderStatus'> {
  const orderItems: OrderItem[] = quote.items.map((it, idx) => ({
    id: `qitem-${Date.now()}-${idx}`,
    productId: it.productId || `quote-item-${idx}`,
    productName:
      it.kind === 'sweets' || it.kind === 'cake'
        ? it.title
        : it.description
        ? `${it.title} (${it.description})`
        : it.title,
    quantity: it.kind === 'sweets' || it.kind === 'cake' ? 1 : Math.max(1, it.quantity),
    unitPrice: it.kind === 'sweets' || it.kind === 'cake' ? it.totalPrice : it.unitPrice,
    totalPrice: it.totalPrice,
    customDetails: it.customDetails,
  }));

  const fallbackDate = quote.eventDate || addDaysToDateStr(getLocalDateString(), 3);
  const notesParts = [`Originado do orçamento ${quote.quoteNumber}`];
  if (quote.discountAmount > 0) {
    notesParts.push(`Desconto aplicado: ${formatCurrency(quote.discountAmount)}`);
  }
  if (quote.internalNotes?.trim()) {
    notesParts.push(quote.internalNotes.trim());
  }

  return {
    customerName: quote.customerName.trim(),
    customerPhone: quote.customerPhone.trim(),
    customerEmail: quote.customerEmail?.trim() || undefined,
    eventLabel: quote.eventLabel?.trim() || undefined,
    eventType: quote.eventLabel?.trim() ? quote.eventType || 'birthday_kids' : undefined,
    marketingOptIn: true,
    isPreOrder: true,
    source: 'direct_whatsapp',
    deliveryType: quote.deliveryType,
    deliveryAddress: quote.deliveryType === 'delivery' ? quote.deliveryAddress?.trim() : undefined,
    deliveryFee: quote.deliveryType === 'delivery' ? quote.deliveryFee : 0,
    scheduledDate: fallbackDate,
    scheduledTime: quote.eventTime || '15:00',
    items: orderItems,
    totalAmount: quote.totalAmount,
    paymentMethod: 'pix',
    paymentStatus: 'pending',
    paymentScheme: quote.enableHalfDeposit ? 'half_deposit' : 'full',
    depositAmount: quote.enableHalfDeposit ? quote.depositAmount : quote.totalAmount,
    depositPaid: false,
    remainingAmount: quote.enableHalfDeposit ? quote.remainingAmount : 0,
    remainingPaid: false,
    notes: notesParts.join(' · '),
  };
}
