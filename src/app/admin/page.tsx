'use client';

import React from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import {
  formatCurrency,
  getLocalDateString,
  getOrderFinancialBreakdown,
  isImmediateOrder,
  isScheduledOrder,
} from '@/lib/utils';
import { ArrowUpRight, Heart } from 'lucide-react';
import WeeklyProductionTodo from '@/components/admin/WeeklyProductionTodo';
import { RollingCurrency, RollingNumber } from '@/components/ui/MotionPrimitives';
import {
  DEFAULT_LOYALTY_REMINDER_DAYS,
  formatDayMonthBR,
  getEventUpcomingInfo,
} from '@/lib/loyalty';

export default function AdminDashboardPage() {
  const { orders, ingredients, transactions, productionTasks, customers, settings } = useStore();

  const [today, setToday] = React.useState('2026-12-01');
  const [todayLabel, setTodayLabel] = React.useState('');

  React.useEffect(() => {
    const now = new Date();
    setToday(getLocalDateString(now));
    setTodayLabel(
      now.toLocaleDateString('pt-BR', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
      })
    );
  }, []);

  const todayTasks = productionTasks.filter((t) => t.date === today);
  const todayPendingTasks = todayTasks.filter((t) => !t.completed);

  const pendingKitchenOrders = orders.filter(
    (o) => isImmediateOrder(o) && (o.orderStatus === 'received' || o.orderStatus === 'preparing')
  );

  const pendingPreOrders = orders.filter(
    (o) => isScheduledOrder(o) && (o.orderStatus === 'received' || o.orderStatus === 'preparing')
  );

  const lowStockItems = ingredients.filter((i) => i.currentStock <= i.minStockAlert);

  const loyaltyLeadDays = settings.loyaltyReminderDaysBefore ?? DEFAULT_LOYALTY_REMINDER_DAYS;
  const dueLoyaltyReminders = customers
    .filter((c) => !c.optOut)
    .flatMap((c) =>
      c.events
        .map((ev) => ({
          customer: c,
          event: ev,
          info: getEventUpcomingInfo(ev, today, loyaltyLeadDays, false),
        }))
        .filter((x) => x.info.isDueNow)
    )
    .sort((a, b) => a.info.daysUntil - b.info.daysUntil);

  const currentMonthPrefix = today.slice(0, 7);
  const existingOrderIds = new Set(orders.map((o) => o.id));
  const cashZeroDate = settings.financialCashZeroDate || '2026-12-15';
  const receivableStartDate = settings.financialReceivableStartDate || '2026-11-22';
  const openingBalance = Number(settings.financialOpeningBalance) || 0;

  let monthlyOrdersForecast = 0;
  let monthlyOrdersRealized = 0;
  for (const ord of orders) {
    const b = getOrderFinancialBreakdown(ord);
    if (b.status === 'cancelled') continue;
    const payDate = ord.paidAt || b.effectiveDate;
    const countsRealized =
      b.receivedAmount > 0 && payDate >= cashZeroDate && payDate.startsWith(currentMonthPrefix);
    const countsPending =
      b.pendingAmount > 0 &&
      b.effectiveDate >= receivableStartDate &&
      b.effectiveDate.startsWith(currentMonthPrefix);

    if (countsRealized) {
      monthlyOrdersRealized += b.receivedAmount;
      monthlyOrdersForecast += b.receivedAmount;
    }
    if (countsPending) {
      monthlyOrdersForecast += b.pendingAmount;
    }
  }

  const monthlyManualIncome = transactions
    .filter((t) => {
      if (t.type !== 'income' || t.status === 'pending') return false;
      if (t.relatedOrderId && existingOrderIds.has(t.relatedOrderId)) return false;
      const effectiveStr = t.paidAt || t.date;
      const parsed = new Date(effectiveStr);
      const localDate = /^\d{4}-\d{2}-\d{2}$/.test(effectiveStr)
        ? effectiveStr
        : !Number.isNaN(parsed.getTime())
        ? getLocalDateString(parsed)
        : effectiveStr.slice(0, 10);
      return localDate >= cashZeroDate && localDate.startsWith(currentMonthPrefix);
    })
    .reduce((sum, t) => sum + t.amount, 0);

  const totalMonthlyExpenses = transactions
    .filter((t) => {
      if (t.type !== 'expense' || t.status === 'pending') return false;
      const effectiveStr = t.paidAt || t.date;
      const parsed = new Date(effectiveStr);
      const localDate = /^\d{4}-\d{2}-\d{2}$/.test(effectiveStr)
        ? effectiveStr
        : !Number.isNaN(parsed.getTime())
        ? getLocalDateString(parsed)
        : effectiveStr.slice(0, 10);
      return localDate >= cashZeroDate && localDate.startsWith(currentMonthPrefix);
    })
    .reduce((sum, t) => sum + t.amount, 0);

  const totalMonthlyIncome = Math.round((monthlyOrdersRealized + monthlyManualIncome) * 100) / 100;
  const totalMonthlyForecast = Math.round((monthlyOrdersForecast + monthlyManualIncome) * 100) / 100;
  const effectiveOpening = currentMonthPrefix === cashZeroDate.slice(0, 7) ? openingBalance : 0;
  const netProfit = Math.round((effectiveOpening + totalMonthlyIncome - totalMonthlyExpenses) * 100) / 100;

  const statusBadge = (status: string) => {
    switch (status) {
      case 'received':
        return 'bg-[#FAF2E6] text-[#9B6B36] border-[#EED9BD]';
      case 'preparing':
        return 'bg-amber-50 text-amber-800 border-amber-200/80';
      case 'ready':
        return 'bg-sky-50 text-sky-800 border-sky-200/80';
      case 'cancelled':
        return 'bg-rose-50 text-rose-700 border-rose-200/80';
      default:
        return 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case 'received':
        return 'Novo';
      case 'preparing':
        return 'Preparo';
      case 'ready':
        return 'Pronto';
      case 'cancelled':
        return 'Cancelado';
      default:
        return 'Entregue';
    }
  };

  return (
    <div className="space-y-7">
      {/* Cabeçalho Apple Pro */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em] leading-tight">
            Visão Geral
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Resumo financeiro, produção do dia e encomendas ativas.
          </p>
        </div>
        {todayLabel && (
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-white border border-[#2E1609]/[0.07] text-xs font-medium text-[#6A5545] capitalize self-start sm:self-auto shadow-[0_1px_2px_rgba(46,22,9,0.03)]">
            {todayLabel}
          </span>
        )}
      </div>

      {/* 4 Bento KPI Cards (responsivos + destaque Espresso & Ouro no Caixa) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <Link
          href="/admin/financeiro"
          className="group p-4 sm:p-5 rounded-[22px] apple-hero-espresso text-white apple-card-hover block space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#DDA96D]">Caixa do mês</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#DDA96D]/75 group-hover:text-[#DDA96D] transition-colors" />
          </div>
          <span
            className={`text-2xl sm:text-[26px] font-semibold tracking-[-0.03em] tabular-nums block leading-none ${
              netProfit >= 0 ? 'text-white' : 'text-rose-300'
            }`}
          >
            <RollingCurrency value={netProfit} />
          </span>
          <span className="text-[11px] text-[#CBB59F] block tabular-nums">
            Previsto: <RollingCurrency value={totalMonthlyForecast} />
          </span>
        </Link>

        <Link
          href="/admin/encomendas-agenda"
          className="group p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover block space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Encomendas</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#B59F8B] group-hover:text-[#9B6B36] transition-colors" />
          </div>
          <span className="text-xl sm:text-[26px] font-semibold tracking-[-0.03em] text-[#241208] tabular-nums block leading-none">
            <RollingNumber value={pendingPreOrders.length} />
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            Pronta entrega: {pendingKitchenOrders.length}
          </span>
        </Link>

        <a
          href="#todo-semanal"
          className="group p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover block space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Produção hoje</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#B59F8B] group-hover:text-[#9B6B36] transition-colors" />
          </div>
          <span className="text-xl sm:text-[26px] font-semibold tracking-[-0.03em] text-[#241208] tabular-nums block leading-none">
            <RollingNumber value={todayPendingTasks.length} />
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            {todayTasks.length === 0
              ? 'Sem tarefas hoje'
              : todayPendingTasks.length === 0
              ? 'Tudo concluído'
              : `pendente(s) de ${todayTasks.length}`}
          </span>
        </a>

        <Link
          href="/admin/estoque"
          className="group p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover block space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Estoque baixo</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#B59F8B] group-hover:text-[#9B6B36] transition-colors" />
          </div>
          <span
            className={`text-xl sm:text-[26px] font-semibold tracking-[-0.03em] tabular-nums block leading-none ${
              lowStockItems.length > 0 ? 'text-amber-700' : 'text-[#241208]'
            }`}
          >
            <RollingNumber value={lowStockItems.length} />
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            {lowStockItems.length > 0 ? 'Itens para repor' : 'Estoque em dia'}
          </span>
        </Link>
      </div>

      {/* Alerta de Fidelidade (Datas comemorativas chegando nos próximos 30 dias) */}
      {dueLoyaltyReminders.length > 0 && (
        <Link
          href="/admin/clientes"
          className="group p-4 sm:p-5 rounded-[22px] bg-[#FFFBF4] border border-[#EED9BD] hover:border-[#C69255] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_1px_3px_rgba(46,22,9,0.04)]"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#FAF2E6] border border-[#EED9BD] flex items-center justify-center text-[#A66F33] shrink-0">
              <Heart className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] sm:text-sm font-semibold text-[#241208]">
                {dueLoyaltyReminders.length === 1
                  ? '1 cliente tem data comemorativa chegando!'
                  : `${dueLoyaltyReminders.length} clientes têm datas comemorativas chegando!`}
              </div>
              <p className="text-xs text-[#7A6353] truncate mt-0.5">
                {dueLoyaltyReminders
                  .slice(0, 3)
                  .map(
                    (r) =>
                      `${r.customer.name.split(' ')[0]} (${formatDayMonthBR(
                        r.event.eventDay,
                        r.event.eventMonth
                      )} · ${r.event.label})`
                  )
                  .join(' • ')}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#241208] group-hover:bg-[#3A1E0E] text-white text-xs font-medium shrink-0 self-start sm:self-auto transition-colors">
            <span>Contatar clientes</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </Link>
      )}

      {/* Produção da Semana (To-Do) */}
      <div id="todo-semanal" className="scroll-mt-20">
        <WeeklyProductionTodo />
      </div>

      {/* Pedidos Recentes & Estoque Crítico */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 p-5 sm:p-6 rounded-[24px] apple-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208]">
              Últimos pedidos
            </h2>
            <Link
              href="/admin/encomendas-agenda"
              className="text-xs font-medium text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1 transition-colors"
            >
              <span>Ver agenda</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-[#2E1609]/[0.06]">
            {orders.slice(0, 5).map((order) => (
              <div key={order.id} className="py-3.5 first:pt-1 last:pb-0 flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-semibold text-[#241208]">{order.customerName}</span>
                    <span className="text-[11px] text-[#9A8472] font-mono">{order.orderNumber}</span>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#FAF6F0] text-[#6E5949] border border-[#2E1609]/[0.06]">
                      {isImmediateOrder(order) ? 'Pronta entrega' : 'Encomenda'}
                    </span>
                  </div>
                  <p className="text-xs text-[#7A6353] truncate">
                    {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                  </p>
                </div>

                <div className="text-right shrink-0 space-y-1">
                  <span className="text-[13px] sm:text-sm font-semibold text-[#241208] block tabular-nums">
                    {order.totalAmount > 0 ? formatCurrency(order.totalAmount) : 'A confirmar'}
                  </span>
                  <span
                    className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusBadge(
                      order.orderStatus
                    )}`}
                  >
                    {statusLabel(order.orderStatus)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 sm:p-6 rounded-[24px] apple-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208]">
              Reposição de estoque
            </h2>
            <Link
              href="/admin/estoque"
              className="text-xs font-medium text-[#9B6B36] hover:text-[#241208] transition-colors"
            >
              Ver estoque
            </Link>
          </div>

          {lowStockItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8E7765]">
              Nenhum item abaixo do mínimo.
            </div>
          ) : (
            <div className="divide-y divide-[#2E1609]/[0.06]">
              {lowStockItems.map((item) => (
                <div
                  key={item.id}
                  className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#241208] truncate">{item.name}</div>
                    <div className="text-[11px] text-[#8E7765] tabular-nums mt-0.5">
                      {item.currentStock} / {item.minStockAlert} {item.unit}
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200/80 px-2.5 py-0.5 rounded-full shrink-0">
                    Baixo
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
