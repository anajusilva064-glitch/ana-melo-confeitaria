'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import {
  formatCurrency,
  formatDate,
  getLocalDateString,
  getTransactionCashDate,
  isImmediateOrder,
  isPendingTransaction,
  isScheduledOrder,
} from '@/lib/utils';
import { DEFAULT_LOYALTY_REMINDER_DAYS, formatDayMonthBR, getEventUpcomingInfo } from '@/lib/loyalty';
import {
  AlertTriangle,
  Bell,
  Boxes,
  Calendar,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Heart,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';

type AlertSeverity = 'urgent' | 'warning' | 'info';
type AlertCategory = 'finance' | 'orders' | 'stock' | 'loyalty' | 'system';

type AdminAlertItem = {
  id: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  description: string;
  meta?: string;
  href: string;
};

const READ_ALERTS_STORAGE_KEY = 'ana_melo_read_alerts_v1';

export default function AdminNotificationCenter() {
  const { orders, ingredients, transactions, customers, settings, cloudSyncState, cloudSyncError } =
    useStore();

  const [isOpen, setIsOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [readIds, setReadIds] = useState<string[]>([]);
  const [todayStr, setTodayStr] = useState<string>('');
  const [tomorrowStr, setTomorrowStr] = useState<string>('');
  const [inFiveDaysStr, setInFiveDaysStr] = useState<string>('');

  useEffect(() => {
    const now = new Date();
    const today = getLocalDateString(now);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const fiveDays = new Date(now);
    fiveDays.setDate(fiveDays.getDate() + 5);

    setTodayStr(today);
    setTomorrowStr(getLocalDateString(tomorrow));
    setInFiveDaysStr(getLocalDateString(fiveDays));

    try {
      const saved = localStorage.getItem(READ_ALERTS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setReadIds(parsed);
      }
    } catch {}
  }, []);

  // Fecha com tecla ESC
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const persistReadIds = (next: string[]) => {
    // Limita o histórico armazenado aos 120 IDs mais recentes
    const trimmed = next.slice(-120);
    setReadIds(trimmed);
    try {
      localStorage.setItem(READ_ALERTS_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {}
  };

  const alerts = useMemo<AdminAlertItem[]>(() => {
    if (!todayStr) return [];
    const list: AdminAlertItem[] = [];

    // 1. Alerta de sincronização (se houver erro temporário)
    if (cloudSyncState === 'error' && cloudSyncError) {
      list.push({
        id: `sync-err-${todayStr}`,
        category: 'system',
        severity: 'urgent',
        title: 'Falha temporária na sincronização',
        description: cloudSyncError,
        meta: 'Reconectando automaticamente',
        href: '/admin/configuracoes',
      });
    }

    // 2. Pedidos de Pronta Entrega aguardando preparo
    const newReadyOrders = orders.filter(
      (o) => isImmediateOrder(o) && o.orderStatus === 'received'
    );
    if (newReadyOrders.length > 0) {
      list.push({
        id: `ready-orders-${newReadyOrders.map((o) => o.id).sort().join(',')}`,
        category: 'orders',
        severity: 'urgent',
        title:
          newReadyOrders.length === 1
            ? '1 pedido de Pronta Entrega novo'
            : `${newReadyOrders.length} pedidos de Pronta Entrega novos`,
        description: newReadyOrders
          .slice(0, 2)
          .map((o) => `${o.customerName} (${formatCurrency(o.totalAmount)})`)
          .join(' • '),
        meta: 'Aguardando preparo na cozinha',
        href: '/admin/pedidos',
      });
    }

    // 3. Faturas de Crédito / Boletos vencidos ou vencendo nos próximos 5 dias
    const dueSoonTxs = transactions.filter((t) => {
      if (t.type !== 'expense' || !isPendingTransaction(t)) return false;
      const due = getTransactionCashDate(t);
      return Boolean(due) && due <= inFiveDaysStr;
    });
    if (dueSoonTxs.length > 0) {
      const overdue = dueSoonTxs.filter((t) => getTransactionCashDate(t) < todayStr);
      const totalAmt = dueSoonTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const earliestDue = dueSoonTxs
        .map((t) => getTransactionCashDate(t))
        .sort()[0];

      list.push({
        id: `credit-due-${earliestDue}-${dueSoonTxs.length}-${Math.round(totalAmt)}`,
        category: 'finance',
        severity: overdue.length > 0 ? 'urgent' : 'warning',
        title:
          overdue.length > 0
            ? `Fatura vencida (${formatCurrency(totalAmt)})`
            : `Fatura vence em breve (${formatCurrency(totalAmt)})`,
        description: `${dueSoonTxs.length} lançamento(s) futuro(s) com vencimento em ${formatDate(earliestDue)}.`,
        meta: overdue.length > 0 ? 'Regularize no Financeiro' : 'Lembrete de vencimento',
        href: '/admin/financeiro',
      });
    }

    // 4. Encomendas para Hoje e Amanhã
    const todayOrders = orders.filter(
      (o) =>
        isScheduledOrder(o) &&
        o.orderStatus !== 'cancelled' &&
        o.orderStatus !== 'finished' &&
        o.scheduledDate === todayStr
    );
    if (todayOrders.length > 0) {
      list.push({
        id: `agenda-today-${todayStr}-${todayOrders.map((o) => o.id).sort().join(',')}`,
        category: 'orders',
        severity: 'warning',
        title:
          todayOrders.length === 1
            ? '1 encomenda agendada para hoje'
            : `${todayOrders.length} encomendas agendadas para hoje`,
        description: todayOrders
          .slice(0, 3)
          .map((o) => `${o.customerName}${o.scheduledTime ? ` (${o.scheduledTime})` : ''}`)
          .join(' • '),
        meta: 'Agenda de hoje',
        href: '/admin/encomendas-agenda',
      });
    }

    const tomorrowOrders = orders.filter(
      (o) =>
        isScheduledOrder(o) &&
        o.orderStatus !== 'cancelled' &&
        o.orderStatus !== 'finished' &&
        o.scheduledDate === tomorrowStr
    );
    if (tomorrowOrders.length > 0) {
      list.push({
        id: `agenda-tomorrow-${tomorrowStr}-${tomorrowOrders.length}`,
        category: 'orders',
        severity: 'info',
        title:
          tomorrowOrders.length === 1
            ? '1 encomenda para amanhã'
            : `${tomorrowOrders.length} encomendas para amanhã`,
        description: tomorrowOrders
          .slice(0, 3)
          .map((o) => o.customerName)
          .join(' • '),
        meta: 'Prepare a produção',
        href: '/admin/encomendas-agenda',
      });
    }

    // 5. Estoque Baixo / Zerado
    const lowStock = ingredients.filter((i) => i.currentStock <= i.minStockAlert);
    if (lowStock.length > 0) {
      const zeroStock = lowStock.filter((i) => i.currentStock <= 0);
      list.push({
        id: `low-stock-${lowStock.map((i) => `${i.id}:${i.currentStock}`).sort().join(',')}`,
        category: 'stock',
        severity: zeroStock.length > 0 ? 'urgent' : 'warning',
        title:
          lowStock.length === 1
            ? `Estoque baixo: ${lowStock[0].name}`
            : `${lowStock.length} insumos com estoque baixo`,
        description: lowStock
          .slice(0, 3)
          .map((i) => `${i.name} (${i.currentStock}${i.unit})`)
          .join(' • '),
        meta: zeroStock.length > 0 ? `${zeroStock.length} zerado(s) — repor` : 'Abaixo do mínimo',
        href: '/admin/estoque',
      });
    }

    // 6. Clientes de Fidelidade com data comemorativa chegando
    const leadDays = settings.loyaltyReminderDaysBefore ?? DEFAULT_LOYALTY_REMINDER_DAYS;
    const dueLoyalty: { name: string; label: string; day: number; month: number; id: string }[] = [];
    for (const c of customers) {
      if (c.optOut) continue;
      for (const ev of c.events) {
        const info = getEventUpcomingInfo(ev, todayStr, leadDays, false);
        if (info.isDueNow) {
          dueLoyalty.push({
            id: `${c.id}-${ev.id}`,
            name: c.name.split(' ')[0],
            label: ev.label,
            day: ev.eventDay,
            month: ev.eventMonth,
          });
        }
      }
    }
    if (dueLoyalty.length > 0) {
      list.push({
        id: `loyalty-${todayStr.slice(0, 7)}-${dueLoyalty.length}`,
        category: 'loyalty',
        severity: 'info',
        title:
          dueLoyalty.length === 1
            ? '1 cliente com data chegando'
            : `${dueLoyalty.length} clientes com datas chegando`,
        description: dueLoyalty
          .slice(0, 2)
          .map((d) => `${d.name} (${formatDayMonthBR(d.day, d.month)} · ${d.label})`)
          .join(' • '),
        meta: 'Oportunidade de recompra',
        href: '/admin/clientes',
      });
    }

    return list;
  }, [
    todayStr,
    tomorrowStr,
    inFiveDaysStr,
    orders,
    ingredients,
    transactions,
    customers,
    settings.loyaltyReminderDaysBefore,
    cloudSyncState,
    cloudSyncError,
  ]);

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadAlerts = useMemo(
    () => alerts.filter((a) => !readSet.has(a.id)),
    [alerts, readSet]
  );

  const visibleAlerts = filterMode === 'unread' ? unreadAlerts : alerts;

  const markAsRead = (id: string) => {
    if (readSet.has(id)) return;
    persistReadIds([...readIds, id]);
  };

  const markAllAsRead = () => {
    const merged = Array.from(new Set([...readIds, ...alerts.map((a) => a.id)]));
    persistReadIds(merged);
  };

  const renderIcon = (alert: AdminAlertItem) => {
    const base = 'w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border';
    if (alert.category === 'system') {
      return (
        <div className={`${base} bg-rose-50 border-rose-200 text-rose-700`}>
          <WifiOff className="w-4 h-4" />
        </div>
      );
    }
    if (alert.category === 'finance') {
      return (
        <div
          className={`${base} ${
            alert.severity === 'urgent'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-[#FAF2E6] border-[#EED9BD] text-[#9B6B36]'
          }`}
        >
          <CreditCard className="w-4 h-4" />
        </div>
      );
    }
    if (alert.category === 'stock') {
      return (
        <div
          className={`${base} ${
            alert.severity === 'urgent'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-amber-50 border-amber-200 text-amber-700'
          }`}
        >
          {alert.severity === 'urgent' ? (
            <AlertTriangle className="w-4 h-4" />
          ) : (
            <Boxes className="w-4 h-4" />
          )}
        </div>
      );
    }
    if (alert.category === 'loyalty') {
      return (
        <div className={`${base} bg-[#FAF2E6] border-[#EED9BD] text-[#A66F33]`}>
          <Heart className="w-4 h-4" />
        </div>
      );
    }
    return (
      <div className={`${base} bg-[#241208] border-[#241208] text-[#DDA96D]`}>
        {alert.href === '/admin/pedidos' ? (
          <ClipboardList className="w-4 h-4" />
        ) : (
          <Calendar className="w-4 h-4" />
        )}
      </div>
    );
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-label="Central de notificações"
        title="Central de notificações e alertas"
        className={`apple-pill-btn relative w-9 h-9 flex items-center justify-center cursor-pointer ${
          isOpen ? 'bg-[#241208] text-white border-[#241208]' : ''
        }`}
      >
        <Bell className={`w-4 h-4 ${isOpen ? 'text-[#DDA96D]' : 'text-[#241208]'}`} />
        {unreadAlerts.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C69255] text-[#1A0D06] text-[10px] font-bold flex items-center justify-center shadow-xs ring-2 ring-[#FAF7F2] tabular-nums">
            {unreadAlerts.length > 9 ? '9+' : unreadAlerts.length}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />

          <div className="apple-popover fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-auto sm:mt-2.5 sm:w-[392px] z-50 rounded-[24px] overflow-hidden">
            {/* Topo do Popover */}
            <div className="px-4 py-3.5 border-b border-[#2E1609]/[0.07] bg-[#FAF7F2]/80 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-[13px] font-semibold text-[#241208] tracking-[-0.01em]">
                    Central de Alertas
                  </h3>
                  {unreadAlerts.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#8C5A2B] text-[10px] font-semibold tabular-nums">
                      {unreadAlerts.length} novo(s)
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#7A6353] mt-0.5">
                  Pedidos, agenda, faturas, estoque e clientes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-7 h-7 rounded-full bg-white hover:bg-[#EFE8DF] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5A4435] cursor-pointer shrink-0"
                aria-label="Fechar notificações"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Barra de Filtros + Marcar tudo como lido */}
            {alerts.length > 0 && (
              <div className="px-4 py-2 border-b border-[#2E1609]/[0.06] bg-white/70 flex items-center justify-between gap-2">
                <div className="inline-flex items-center bg-[#EFE8DF] p-0.5 rounded-full text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFilterMode('all')}
                    className={`px-2.5 py-0.5 rounded-full font-medium transition-all cursor-pointer ${
                      filterMode === 'all'
                        ? 'bg-white text-[#241208] shadow-2xs'
                        : 'text-[#7A6353]'
                    }`}
                  >
                    Todos ({alerts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('unread')}
                    className={`px-2.5 py-0.5 rounded-full font-medium transition-all cursor-pointer ${
                      filterMode === 'unread'
                        ? 'bg-white text-[#241208] shadow-2xs'
                        : 'text-[#7A6353]'
                    }`}
                  >
                    Não lidos ({unreadAlerts.length})
                  </button>
                </div>

                {unreadAlerts.length > 0 && (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="text-[11px] font-semibold text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Marcar lidos</span>
                  </button>
                )}
              </div>
            )}

            {/* Lista de Alertas */}
            <div className="max-h-[min(62vh,400px)] overflow-y-auto divide-y divide-[#2E1609]/[0.06] bg-white/60">
              {visibleAlerts.length === 0 ? (
                <div className="py-10 px-6 text-center space-y-2">
                  <div className="w-10 h-10 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] flex items-center justify-center text-[#9B6B36] mx-auto">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-semibold text-[#241208]">
                    {alerts.length === 0 ? 'Tudo em dia por aqui!' : 'Todos os alertas foram lidos'}
                  </p>
                  <p className="text-[11px] text-[#7A6353]">
                    {alerts.length === 0
                      ? 'Nenhum pedido pendente, fatura vencendo ou estoque baixo.'
                      : 'Troque para "Todos" se quiser rever algum alerta ativo.'}
                  </p>
                </div>
              ) : (
                visibleAlerts.map((alert) => {
                  const isUnread = !readSet.has(alert.id);
                  return (
                    <Link
                      key={alert.id}
                      href={alert.href}
                      onClick={() => {
                        markAsRead(alert.id);
                        setIsOpen(false);
                      }}
                      className={`px-4 py-3 flex items-start gap-3 transition-colors group ${
                        isUnread ? 'bg-[#FFFBF4]/80 hover:bg-[#FAF2E6]/70' : 'hover:bg-[#FAF7F2]/70 opacity-80'
                      }`}
                    >
                      {renderIcon(alert)}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          {isUnread && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#C69255] shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-[#241208] truncate">
                            {alert.title}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6E5949] line-clamp-2 leading-snug">
                          {alert.description}
                        </p>
                        {alert.meta && (
                          <span className="text-[10px] font-medium text-[#9B6B36] block pt-0.5">
                            {alert.meta}
                          </span>
                        )}
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#B59F8B] group-hover:text-[#241208] group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
