import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { BlockedDate, FinancialTransaction, Order } from '@/types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

/**
 * Retorna a data no formato YYYY-MM-DD usando o fuso horário local (evita virada de dia às 21h no Brasil com UTC).
 */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDate(dateString: string): string {
  if (!dateString) return '';
  const [year, month, day] = dateString.split('-');
  if (!year || !month || !day) return dateString;
  return `${day}/${month}/${year}`;
}

export function formatDateTime(dateTimeString: string): string {
  if (!dateTimeString) return '';
  try {
    const date = new Date(dateTimeString);
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateTimeString;
  }
}

export function cleanPhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function createWhatsAppLink(phone: string, message: string): string {
  const cleaned = cleanPhone(phone);
  const target = cleaned.startsWith('55') ? cleaned : `55${cleaned}`;
  return `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
}

/**
 * Determina se um pedido é uma Encomenda Programada (Calendário de Encomendas).
 * Encomendas são:
 * - Pedidos agendados antecipadamente (isPreOrder = true)
 * - Pedidos sincronizados da planilha do parceiro (source = 'partner_excel' ou #EX-)
 * - Pedidos de bolos comemorativos e doces de festa (centos, pacotes de festa)
 */
export function isScheduledOrder(order: Order): boolean {
  if (order.source === 'partner_excel') return true;
  if (order.orderNumber?.startsWith('#EX-')) return true;
  if (order.isPreOrder) return true;

  // Checa itens de encomenda festiva
  const hasScheduledItems = order.items?.some((item) => {
    if (item.customDetails) return true;
    const name = item.productName?.toLowerCase() || '';
    const id = item.productId?.toLowerCase() || '';
    return (
      name.includes('cento') ||
      name.includes('meio cento') ||
      name.includes('doces tradicionais') ||
      name.includes('doces gourmet') ||
      name.includes('doces finos') ||
      name.includes('doces sortidos') ||
      name.includes('encomenda') ||
      name.includes('pacote de doces') ||
      name.includes('pacote especial') ||
      name.includes('pacote a escolher') ||
      name.includes('festa') ||
      name.includes('aniversário') ||
      name.includes('decorado') ||
      name.includes('personalizado') ||
      id.includes('cento') ||
      id.includes('meio-') ||
      id.includes('bolo')
    );
  });

  return Boolean(hasScheduledItems);
}

export function getOrderSourceLabel(source?: Order['source']): string {
  switch (source) {
    case 'partner_excel':
      return 'Planilha Parceiro';
    case 'direct_whatsapp':
      return 'Contato Direto';
    case 'referral':
      return 'Indicação';
    case 'storefront':
    default:
      return 'Loja Online';
  }
}

/**
 * Determina se um pedido é de Pronta Entrega (Cozinha Imediata / Delivery na hora).
 * São pedidos feitos durante o horário da loja para consumo imediato (fatias, potes, sobremesas prontas).
 */
export function isImmediateOrder(order: Order): boolean {
  return !isScheduledOrder(order);
}

/**
 * Identifica se um texto vindo da planilha do calendário do parceiro é apenas um
 * acontecimento/aviso (ex: "SEM DOCES", "INICIO FÉRIAS", "FERIADO", "RECESSO", "FECHADO", "CANCELADO")
 * e NÃO uma encomenda real.
 */
export function isNonOrderCalendarEvent(rawText: string): boolean {
  const text = (rawText || '').trim();
  if (!text) return true;

  // Ignora células contendo apenas pontuação, traços ou número de dia solto
  if (/^[\s\-–—_./\\|,;:!?*+]+$/.test(text) || /^\d{1,2}$/.test(text)) {
    return true;
  }

  const normalized = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Regras de exclusão explícita têm PRIORIDADE MÁXIMA (mesmo que a célula também diga "ANIVER", "FESTA", etc.)
  // Ex: "MARIA ANIVER SEM DOCES", "JOAO S/ DOCE", "FESTA CANCELADA", "CLIENTE TRAZ DOCES"
  const explicitExclusionPatterns = [
    /\bsem\s+doces?\b/,
    /\bs\s*\/\s*doces?\b/,
    /\bnao\s+(?:vai|tem|leva|quer|precisa|tera|havera|inclui)\s+(?:de\s+)?(?:os\s+)?doces?\b/,
    /\bdoces?\s+(?:por\s+conta|de\s+fora|do\s+cliente|com\s+o\s+cliente|externos?)\b/,
    /\b(?:cliente|clientes)\s+traz(?:em)?\b/,
    /\btraz(?:em)?\s+(?:os\s+)?doces?\b/,
    /\b(?:so|somente|apenas)\s+salgados?\b/,
    /\bsem\s+(?:encomenda|pedido|festa|evento)s?\b/,
    /\bcancelad[oa]\b/,
    /\bdesmarcad[oa]\b/,
    /\bnao\s+(?:fechou|confirmou|confirmad[oa])\b/,
  ];

  if (explicitExclusionPatterns.some((pattern) => pattern.test(normalized))) {
    return true;
  }

  // Se tiver sinal claro de encomenda (valor em reais, unidades, pacote, bolo, festa, aniversário...), é encomenda
  const hasOrderSignal =
    /R\$\s*\d/i.test(text) ||
    /\b\d+\s*(?:UND|UN|UNI|UNID|UNIDADES?|DOCES?|DOCINHOS?|CENTOS?)\b/i.test(text) ||
    /\b(?:PCT|PACOTE|CENTO|MEIO\s+CENTO|BOLO|TORTA|BRIGADEIRO|BEIJINHO|ANIVER|ANIVE|ANIV|CASAMENTO|BATIZADO|FORMATURA|MESVERS[AÁ]RIO|CH[AÁ]\s+DE)\b/i.test(
      text
    );

  if (hasOrderSignal) return false;

  const nonOrderPatterns = [
    /\bferias\b/,
    /\brecesso\b/,
    /\bferiado\b/,
    /\bponto\s+facultativo\b/,
    /\bfolga\b/,
    /\bfechado\b/,
    /\bsem\s+atendimento\b/,
    /\bnao\s+atendemos\b/,
    /\bagenda\s+fechada\b/,
    /\bbloqueado\b/,
    /\blivre\b/,
    /\bvag[oa]\b/,
    /\bdisponivel\b/,
    /\bsem\s+reserva\b/,
    /\bnatal\b/,
    /\bano\s+novo\b/,
    /\breveillon\b/,
    /\bcarnaval\b/,
    /\bpascoa\b/,
    /\bfinados\b/,
    /\btiradentes\b/,
    /\bproclamacao\b/,
    /\bindependencia\b/,
    /\bconfraternizacao\b/,
    /\bviagem\b/,
    /\breuniao\b/,
    /\blembrete\b/,
    /\baviso\b/,
    /\bmanutencao\b/,
    /\bvolta\s+as\s+aulas\b/,
    /\binicio\s+(?:de|das|dos)?\s*ferias\b/,
    /\bfim\s+(?:de|das|dos)?\s*ferias\b/,
    /\bretorno\s+(?:de|das|dos)?\s*ferias\b/,
  ];

  return nonOrderPatterns.some((pattern) => pattern.test(normalized));
}

/**
 * Indica se uma data bloqueada deve ocultar/ignorar encomendas da planilha do parceiro
 * (ex: período de Férias ou Recesso).
 */
export function shouldIgnorePartnerOrdersOnBlockedDate(blocked?: BlockedDate | null): boolean {
  if (!blocked) return false;
  if (typeof blocked.ignorePartnerOrders === 'boolean') {
    return blocked.ignorePartnerOrders;
  }
  const reason = (blocked.reason || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /\b(?:ferias|recesso|fechado|folga)\b/.test(reason);
}

/**
 * Retorna o conjunto de datas (YYYY-MM-DD) em que encomendas da planilha do parceiro
 * devem ser ignoradas (ex: Férias / Recesso do Ateliê).
 */
export function getPartnerIgnoredDatesSet(blockedDates?: BlockedDate[]): Set<string> {
  const set = new Set<string>();
  if (!Array.isArray(blockedDates)) return set;
  for (const b of blockedDates) {
    if (b?.date && shouldIgnorePartnerOrdersOnBlockedDate(b)) {
      set.add(b.date);
    }
  }
  return set;
}

export type OrderFinancialBreakdown = {
  totalExpected: number;
  receivedAmount: number;
  pendingAmount: number;
  status: 'paid' | 'partial' | 'pending' | 'cancelled';
  effectiveDate: string; // YYYY-MM-DD (data de competência: scheduledDate ou data local do createdAt)
};

/**
 * Calcula exatamente quanto de um pedido/encomenda está previsto vs. já entrou no caixa.
 */
export function getOrderFinancialBreakdown(order: Order): OrderFinancialBreakdown {
  let effectiveDate = order.scheduledDate || '';
  if (!effectiveDate && order.createdAt) {
    const parsed = new Date(order.createdAt);
    effectiveDate = !Number.isNaN(parsed.getTime())
      ? getLocalDateString(parsed)
      : order.createdAt.slice(0, 10);
  }

  if (order.orderStatus === 'cancelled') {
    return {
      totalExpected: 0,
      receivedAmount: 0,
      pendingAmount: 0,
      status: 'cancelled',
      effectiveDate,
    };
  }

  const total = Number(order.totalAmount) || 0;

  if (order.paymentStatus === 'paid') {
    return {
      totalExpected: total,
      receivedAmount: total,
      pendingAmount: 0,
      status: 'paid',
      effectiveDate,
    };
  }

  if (order.paymentScheme === 'half_deposit') {
    const deposit =
      typeof order.depositAmount === 'number'
        ? order.depositAmount
        : Math.round((total / 2) * 100) / 100;
    const remaining =
      typeof order.remainingAmount === 'number'
        ? order.remainingAmount
        : Math.max(0, Math.round((total - deposit) * 100) / 100);

    if (order.depositPaid && order.remainingPaid) {
      return {
        totalExpected: total,
        receivedAmount: total,
        pendingAmount: 0,
        status: 'paid',
        effectiveDate,
      };
    }

    if (order.depositPaid) {
      return {
        totalExpected: total,
        receivedAmount: deposit,
        pendingAmount: Math.max(0, Math.round((total - deposit) * 100) / 100),
        status: 'partial',
        effectiveDate,
      };
    }

    if (order.remainingPaid) {
      return {
        totalExpected: total,
        receivedAmount: remaining,
        pendingAmount: Math.max(0, Math.round((total - remaining) * 100) / 100),
        status: 'partial',
        effectiveDate,
      };
    }
  }

  return {
    totalExpected: total,
    receivedAmount: 0,
    pendingAmount: total,
    status: 'pending',
    effectiveDate,
  };
}

/**
 * Extrai a data local (YYYY-MM-DD) de uma string ISO ou YYYY-MM-DD sem sofrer virada de fuso UTC.
 */
export function extractLocalDateYmd(dateStr?: string | null): string {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const parsed = new Date(dateStr);
  return !Number.isNaN(parsed.getTime()) ? getLocalDateString(parsed) : dateStr.slice(0, 10);
}

/**
 * Indica se uma transação financeira está pendente / futura (ex: compra no crédito em fatura aberta).
 */
export function isPendingTransaction(tx: FinancialTransaction): boolean {
  return tx.status === 'pending';
}

/**
 * Retorna a data efetiva em que uma transação impacta o caixa (para pagas: paidAt || date; para futuras: dueDate || date).
 */
export function getTransactionCashDate(tx: FinancialTransaction): string {
  if (tx.status === 'pending') {
    return extractLocalDateYmd(tx.dueDate || tx.date);
  }
  return extractLocalDateYmd(tx.paidAt || tx.date);
}

/**
 * Soma meses a uma data (YYYY-MM-DD) respeitando o último dia válido do mês (ex: 31/01 + 1 mês = 28/02).
 */
export function addMonthsToYmd(baseYmd: string, monthsToAdd: number, targetDay?: number): string {
  const [yStr, mStr, dStr] = baseYmd.split('-');
  const y = parseInt(yStr, 10) || new Date().getFullYear();
  const m = (parseInt(mStr, 10) || 1) - 1;
  const d = targetDay ?? (parseInt(dStr, 10) || 1);

  const rawDate = new Date(y, m + monthsToAdd, 1, 12, 0, 0);
  const targetYear = rawDate.getFullYear();
  const targetMonth = rawDate.getMonth();
  const lastDayOfMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const clampedDay = Math.min(Math.max(1, d), lastDayOfMonth);

  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Calcula a data de vencimento da 1ª fatura de uma compra no cartão de crédito,
 * considerando o dia de fechamento e o dia de vencimento configurados.
 */
export function calculateCreditCardFirstDueDate(
  purchaseYmd: string,
  closingDay = 3,
  dueDay = 10
): string {
  const safeClosing = Math.min(28, Math.max(1, Math.round(closingDay)));
  const safeDue = Math.min(28, Math.max(1, Math.round(dueDay)));
  const purchaseDay = parseInt(purchaseYmd.split('-')[2] || '1', 10) || 1;

  // Se o vencimento é depois do fechamento (ex: fecha dia 3, vence dia 10):
  // compra antes do dia 3 vence neste mesmo mês; compra a partir do dia 3 vence no mês seguinte.
  // Se o vencimento é antes/igual ao fechamento (ex: fecha dia 25, vence dia 5):
  // compra antes do dia 25 vence no mês seguinte; compra a partir do dia 25 vence em 2 meses.
  let monthsOffset = 0;
  if (safeDue > safeClosing) {
    monthsOffset = purchaseDay < safeClosing ? 0 : 1;
  } else {
    monthsOffset = purchaseDay < safeClosing ? 1 : 2;
  }

  return addMonthsToYmd(purchaseYmd, monthsOffset, safeDue);
}

/**
 * Divide um valor total em N parcelas exatas somando centavo por centavo o total original.
 */
export function splitInstallmentAmounts(totalAmount: number, installments: number): number[] {
  const count = Math.max(1, Math.min(24, Math.round(installments)));
  const totalCents = Math.round((Number(totalAmount) || 0) * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainder = totalCents - baseCents * count;
  return Array.from({ length: count }, (_, idx) => (baseCents + (idx === 0 ? remainder : 0)) / 100);
}

