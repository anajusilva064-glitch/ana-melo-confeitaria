import {
  CustomerAnniversaryEvent,
  CustomerEventStatus,
  CustomerEventType,
  CustomerProfile,
  Order,
  StoreSettings,
} from '@/types';
import { getLocalDateString } from '@/lib/utils';

export const DEFAULT_LOYALTY_REMINDER_DAYS = 30;

export const DEFAULT_LOYALTY_MESSAGE_TEMPLATE =
  'Oi {nome}! Tudo bem? 💕\n\nVi aqui na nossa agenda que mês que vem está chegando a data especial ({evento} - {data})! 🎂\n{bloco_pedido}\nSe quiser já reservar sua data com calma aqui na *{loja}*, é só me responder por aqui. Vai ser um prazer adoçar esse momento novamente! ✨';

export const CUSTOMER_EVENT_TYPE_LABELS: Record<CustomerEventType, string> = {
  birthday_kids: 'Aniversário Infantil',
  birthday_adult: 'Aniversário Adulto',
  wedding: 'Casamento / Bodas',
  baptism: 'Batizado / Chá',
  corporate: 'Evento / Empresa',
  other: 'Comemoração',
};

/**
 * Normaliza telefone brasileiro para deduplicação consistente (apenas DDD + número).
 */
export function normalizePhoneDigits(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 12 && digits.startsWith('55')) {
    return digits.slice(2);
  }
  return digits;
}

export function hasValidPhone(phone?: string): boolean {
  const digits = normalizePhoneDigits(phone);
  return digits.length >= 10;
}

export function normalizeCustomerNameKey(name?: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Apenas clientes diretos / site / indicação entram na base de fidelidade
 * (ignora pedidos da planilha do parceiro e pedidos cancelados).
 */
export function isEligibleLoyaltyOrder(order: Order): boolean {
  if (!order) return false;
  if (
    order.source === 'partner_excel' ||
    order.id.startsWith('ord-partner-') ||
    order.id.startsWith('partner-')
  ) {
    return false;
  }
  if (order.orderStatus === 'cancelled') return false;
  if (!order.customerName || normalizeCustomerNameKey(order.customerName).length < 2) return false;
  if (!order.scheduledDate || !/^\d{4}-\d{2}-\d{2}$/.test(order.scheduledDate)) return false;
  return true;
}

export function summarizeOrderItems(order: Order): string {
  if (!Array.isArray(order.items) || order.items.length === 0) {
    return 'Encomenda personalizada';
  }
  return order.items
    .map((it) => `${it.quantity}x ${it.productName}`)
    .join(', ')
    .slice(0, 140);
}

export function formatDayMonthBR(day: number, month: number): string {
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

export interface UpcomingReminderInfo {
  targetYear: number;
  nextDateStr: string;
  daysUntil: number;
  effectiveStatus: CustomerEventStatus;
  isDueNow: boolean;
}

/**
 * Calcula a próxima ocorrência da data comemorativa e se está dentro da janela
 * de lembrete (ex: 30 dias antes) para o ano seguinte em diante.
 */
export function getEventUpcomingInfo(
  event: CustomerAnniversaryEvent,
  todayStr: string = getLocalDateString(),
  leadDays: number = DEFAULT_LOYALTY_REMINDER_DAYS,
  optOut: boolean = false
): UpcomingReminderInfo {
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const todayDate = new Date(ty, (tm || 1) - 1, td || 1, 12, 0, 0);

  const safeMonth = Math.max(1, Math.min(12, event.eventMonth || 1));
  const safeDay = Math.max(1, Math.min(31, event.eventDay || 1));

  // Próxima ocorrência >= hoje
  let targetYear = ty;
  let candidate = new Date(targetYear, safeMonth - 1, safeDay, 12, 0, 0);
  if (candidate.getTime() < todayDate.getTime()) {
    targetYear = ty + 1;
    candidate = new Date(targetYear, safeMonth - 1, safeDay, 12, 0, 0);
  }

  // Garante que o lembrete seja para o PRÓXIMO ano em relação ao pedido original
  // (ex: pedido feito para daqui 10 dias em 2026 só entra na fila de lembrete em 2027)
  if (targetYear <= event.originYear) {
    targetYear = event.originYear + 1;
    candidate = new Date(targetYear, safeMonth - 1, safeDay, 12, 0, 0);
  }

  const msPerDay = 24 * 60 * 60 * 1000;
  const daysUntil = Math.round((candidate.getTime() - todayDate.getTime()) / msPerDay);

  const nextDateStr = `${targetYear}-${String(safeMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;

  let effectiveStatus: CustomerEventStatus = 'pending';
  if (event.statusYear === targetYear && event.status) {
    effectiveStatus = event.status;
  } else if (event.lastContactedYear === targetYear) {
    effectiveStatus = 'contacted';
  }

  const isDueNow =
    !optOut &&
    daysUntil >= 0 &&
    daysUntil <= Math.max(1, leadDays) &&
    effectiveStatus === 'pending';

  return {
    targetYear,
    nextDateStr,
    daysUntil,
    effectiveStatus,
    isDueNow,
  };
}

export function buildLoyaltyWhatsAppMessage(
  customer: CustomerProfile,
  event: CustomerAnniversaryEvent,
  settings: StoreSettings
): string {
  const firstName = customer.name.trim().split(/\s+/)[0] || customer.name.trim();
  const dateFormatted = formatDayMonthBR(event.eventDay, event.eventMonth);
  const template = settings.loyaltyMessageTemplate?.trim() || DEFAULT_LOYALTY_MESSAGE_TEMPLATE;

  const orderBlock = event.lastOrderSummary
    ? `No último ano fizemos juntos: *${event.lastOrderSummary}*.`
    : 'Adoramos participar da sua última comemoração!';

  return template
    .replace(/\{nome\}/gi, firstName)
    .replace(/\{nome_completo\}/gi, customer.name.trim())
    .replace(/\{evento\}/gi, event.label || 'sua comemoração')
    .replace(/\{data\}/gi, dateFormatted)
    .replace(/\{pedido_anterior\}/gi, event.lastOrderSummary || 'sua última encomenda')
    .replace(/\{bloco_pedido\}/gi, orderBlock)
    .replace(/\{loja\}/gi, settings.storeName || 'Ana Melo Confeitaria');
}

export function buildWhatsAppWebUrl(phone: string, message: string): string {
  const digits = normalizePhoneDigits(phone);
  const fullNumber = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${fullNumber}?text=${encodeURIComponent(message)}`;
}

/**
 * Insere ou atualiza um cliente e sua data comemorativa a partir de uma encomenda.
 * Função pura e idempotente (nunca duplica cliente nem evento).
 */
export function mergeOrderIntoCustomers(
  existingCustomers: CustomerProfile[],
  order: Order,
  customEventLabel?: string,
  customEventType: CustomerEventType = 'other'
): CustomerProfile[] {
  if (!isEligibleLoyaltyOrder(order)) return existingCustomers;

  const [yearStr, monthStr, dayStr] = order.scheduledDate.split('-');
  const orderYear = parseInt(yearStr, 10);
  const orderMonth = parseInt(monthStr, 10);
  const orderDay = parseInt(dayStr, 10);
  if (!orderYear || !orderMonth || !orderDay) return existingCustomers;

  const phoneDigits = normalizePhoneDigits(order.customerPhone);
  const nameKey = normalizeCustomerNameKey(order.customerName);
  const summary = summarizeOrderItems(order);
  const nowIso = new Date().toISOString();

  // Procura cliente pelo telefone (principal) ou nome exato quando não há telefone
  const matchIdx = existingCustomers.findIndex((c) => {
    if (phoneDigits.length >= 10 && c.phoneDigits === phoneDigits) return true;
    if (phoneDigits.length < 10 && normalizeCustomerNameKey(c.name) === nameKey) return true;
    return false;
  });

  const effectiveEventType: CustomerEventType =
    customEventType !== 'other'
      ? customEventType
      : order.eventType && order.eventType !== 'other'
      ? order.eventType
      : 'other';

  const resolvedLabel =
    customEventLabel?.trim() ||
    order.eventLabel?.trim() ||
    (order.notes && order.notes.trim().length <= 45 ? order.notes.trim() : '') ||
    'Comemoração / Festa';

  if (matchIdx === -1) {
    const newEvent: CustomerAnniversaryEvent = {
      id: `cevt-${order.id}`,
      label: resolvedLabel,
      eventType: effectiveEventType,
      eventMonth: orderMonth,
      eventDay: orderDay,
      originYear: orderYear,
      lastOrderId: order.id,
      lastOrderSummary: summary,
      lastOrderAmount: order.totalAmount || 0,
      status: 'pending',
    };

    const newCustomer: CustomerProfile = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: order.customerName.trim(),
      phone: hasValidPhone(order.customerPhone) ? order.customerPhone.trim() : '',
      phoneDigits,
      optOut: order.marketingOptIn === false,
      totalOrdersCount: 1,
      totalSpent: order.totalAmount || 0,
      lastOrderDate: order.scheduledDate,
      events: [newEvent],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return [newCustomer, ...existingCustomers];
  }

  return existingCustomers.map((cust, idx) => {
    if (idx !== matchIdx) return cust;

    // Verifica se este pedido já foi contabilizado em algum evento do cliente
    const alreadyCountedOrder = cust.events.some((ev) => ev.lastOrderId === order.id);

    // Procura evento na mesma data (mês/dia) ou dentro de +/- 3 dias (festa que caiu no sábado seguinte!)
    const existingEventIdx = cust.events.findIndex(
      (ev) => ev.eventMonth === orderMonth && Math.abs(ev.eventDay - orderDay) <= 3
    );

    let updatedEvents: CustomerAnniversaryEvent[];
    if (existingEventIdx !== -1) {
      updatedEvents = cust.events.map((ev, eIdx) => {
        if (eIdx !== existingEventIdx) return ev;
        const isNewerYear = orderYear > ev.originYear;
        const preferredLabel = customEventLabel?.trim() || order.eventLabel?.trim();
        return {
          ...ev,
          label: preferredLabel || ev.label,
          eventType: effectiveEventType !== 'other' ? effectiveEventType : ev.eventType,
          originYear: Math.max(ev.originYear, orderYear),
          lastOrderId: order.id,
          lastOrderSummary: summary,
          lastOrderAmount: order.totalAmount || ev.lastOrderAmount,
          ...(isNewerYear ? { status: 'booked' as CustomerEventStatus, statusYear: orderYear } : {}),
        };
      });
    } else {
      updatedEvents = [
        ...cust.events,
        {
          id: `cevt-${order.id}`,
          label: resolvedLabel,
          eventType: effectiveEventType,
          eventMonth: orderMonth,
          eventDay: orderDay,
          originYear: orderYear,
          lastOrderId: order.id,
          lastOrderSummary: summary,
          lastOrderAmount: order.totalAmount || 0,
          status: 'pending',
        },
      ];
    }

    const latestDate =
      !cust.lastOrderDate || order.scheduledDate > cust.lastOrderDate
        ? order.scheduledDate
        : cust.lastOrderDate;

    return {
      ...cust,
      name: cust.name || order.customerName.trim(),
      phone: hasValidPhone(order.customerPhone) ? order.customerPhone.trim() : cust.phone,
      phoneDigits: phoneDigits.length >= 10 ? phoneDigits : cust.phoneDigits,
      totalOrdersCount: alreadyCountedOrder ? cust.totalOrdersCount : cust.totalOrdersCount + 1,
      totalSpent: alreadyCountedOrder
        ? cust.totalSpent
        : Math.round((cust.totalSpent + (order.totalAmount || 0)) * 100) / 100,
      lastOrderDate: latestDate,
      events: updatedEvents,
      updatedAt: nowIso,
    };
  });
}

/**
 * Importa retroativamente todas as encomendas elegíveis (direto/site/indicação)
 * sem apagar edições manuais ou flags de opt-out já existentes.
 */
export function backfillCustomersFromOrders(
  existingCustomers: CustomerProfile[],
  orders: Order[]
): CustomerProfile[] {
  const sortedOrders = [...orders]
    .filter(isEligibleLoyaltyOrder)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  let result = [...existingCustomers];
  for (const ord of sortedOrders) {
    result = mergeOrderIntoCustomers(result, ord);
  }
  return result;
}

/**
 * Mescla contas registradas pela loja (`customer_accounts`) e suas "Minhas Datas"
 * dentro da base de fidelidade do painel `/admin/clientes` sem duplicar nem apagar edições.
 */
export function mergeRegisteredAccountsIntoCustomers(
  existingCustomers: CustomerProfile[],
  accounts: Array<{
    id: string;
    email: string;
    fullName: string;
    phone: string;
    phoneDigits: string;
    marketingOptIn?: boolean;
    savedEvents: Array<{
      id: string;
      label: string;
      eventType: CustomerEventType;
      eventDay: number;
      eventMonth: number;
      originYear: number;
    }>;
  }>
): CustomerProfile[] {
  if (!accounts.length) return existingCustomers;
  let result = [...existingCustomers];
  const nowIso = new Date().toISOString();

  for (const acc of accounts) {
    if (!acc.fullName && !acc.email) continue;
    const phoneDigits = normalizePhoneDigits(acc.phone || acc.phoneDigits);
    const nameKey = normalizeCustomerNameKey(acc.fullName || acc.email.split('@')[0]);

    const matchIdx = result.findIndex((c) => {
      if (phoneDigits.length >= 10 && c.phoneDigits === phoneDigits) return true;
      if (nameKey && normalizeCustomerNameKey(c.name) === nameKey) return true;
      return false;
    });

    const mappedEvents: CustomerAnniversaryEvent[] = (acc.savedEvents || []).map((ev) => ({
      id: `acc-${ev.id}`,
      label: ev.label,
      eventType: ev.eventType || 'other',
      eventMonth: ev.eventMonth,
      eventDay: ev.eventDay,
      originYear: ev.originYear,
      status: 'pending',
    }));

    if (matchIdx === -1) {
      result = [
        {
          id: `cust-acc-${acc.id.slice(0, 8)}`,
          name: (acc.fullName || acc.email.split('@')[0]).trim(),
          phone: acc.phone.trim(),
          phoneDigits,
          optOut: acc.marketingOptIn === false,
          notes: acc.email ? `Conta da loja (${acc.email})` : undefined,
          totalOrdersCount: 0,
          totalSpent: 0,
          events: mappedEvents,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        ...result,
      ];
    } else {
      result = result.map((cust, idx) => {
        if (idx !== matchIdx) return cust;
        const nextEvents = [...cust.events];
        for (const ev of mappedEvents) {
          const alreadyHas = nextEvents.some(
            (e) =>
              e.id === ev.id ||
              (e.eventMonth === ev.eventMonth && Math.abs(e.eventDay - ev.eventDay) <= 2)
          );
          if (!alreadyHas) {
            nextEvents.push(ev);
          }
        }
        return {
          ...cust,
          phone: cust.phone || acc.phone.trim(),
          phoneDigits: cust.phoneDigits || phoneDigits,
          events: nextEvents,
        };
      });
    }
  }

  return result;
}
