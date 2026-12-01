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
import { ArrowUpRight } from 'lucide-react';
import WeeklyProductionTodo from '@/components/admin/WeeklyProductionTodo';

export default function AdminDashboardPage() {
  const { orders, ingredients, transactions, productionTasks } = useStore();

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

  // Financeiro do mês atual
  const currentMonthPrefix = today.slice(0, 7);
  const existingOrderIds = new Set(orders.map((o) => o.id));

  let monthlyOrdersForecast = 0;
  let monthlyOrdersRealized = 0;
  for (const ord of orders) {
    const b = getOrderFinancialBreakdown(ord);
    if (b.status !== 'cancelled' && b.effectiveDate.startsWith(currentMonthPrefix)) {
      monthlyOrdersForecast += b.totalExpected;
      monthlyOrdersRealized += b.receivedAmount;
    }
  }

  const monthlyManualIncome = transactions
    .filter((t) => {
      if (t.type !== 'income') return false;
      if (t.relatedOrderId && existingOrderIds.has(t.relatedOrderId)) return false;
      const parsed = new Date(t.date);
      const localDate = !Number.isNaN(parsed.getTime()) ? getLocalDateString(parsed) : t.date.slice(0, 10);
      return localDate.startsWith(currentMonthPrefix);
    })
    .reduce((sum, t) => sum + t.amount, 0);

  const totalMonthlyExpenses = transactions
    .filter((t) => {
      if (t.type !== 'expense') return false;
      const parsed = new Date(t.date);
      const localDate = !Number.isNaN(parsed.getTime()) ? getLocalDateString(parsed) : t.date.slice(0, 10);
      return localDate.startsWith(currentMonthPrefix);
    })
    .reduce((sum, t) => sum + t.amount, 0);

  const totalMonthlyIncome = monthlyOrdersRealized + monthlyManualIncome;
  const totalMonthlyForecast = monthlyOrdersForecast + monthlyManualIncome;
  const netProfit = totalMonthlyIncome - totalMonthlyExpenses;

  return (
    <div className="space-y-6">
      {/* Cabeçalho limpo */}
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#2E1609]">
          Dashboard
        </h1>
        {todayLabel && (
          <span className="text-xs text-stone-500 capitalize">{todayLabel}</span>
        )}
      </div>

      {/* 4 Indicadores diretos e clicáveis */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Link
          href="/admin/financeiro"
          className="p-4 sm:p-5 rounded-xl bg-white border border-stone-200/90 hover:border-[#C69255] transition-colors block space-y-1.5"
        >
          <span className="text-xs font-medium text-stone-500 block">Caixa do mês</span>
          <span
            className={`text-xl sm:text-2xl font-bold tabular-nums block ${
              netProfit >= 0 ? 'text-stone-900' : 'text-rose-700'
            }`}
          >
            {formatCurrency(netProfit)}
          </span>
          <span className="text-[11px] text-stone-400 block tabular-nums">
            Previsto: {formatCurrency(totalMonthlyForecast)}
          </span>
        </Link>

        <Link
          href="/admin/encomendas-agenda"
          className="p-4 sm:p-5 rounded-xl bg-white border border-stone-200/90 hover:border-[#C69255] transition-colors block space-y-1.5"
        >
          <span className="text-xs font-medium text-stone-500 block">Encomendas</span>
          <span className="text-xl sm:text-2xl font-bold text-stone-900 tabular-nums block">
            {pendingPreOrders.length}
          </span>
          <span className="text-[11px] text-stone-400 block">
            Pronta entrega: {pendingKitchenOrders.length}
          </span>
        </Link>

        <a
          href="#todo-semanal"
          className="p-4 sm:p-5 rounded-xl bg-white border border-stone-200/90 hover:border-[#C69255] transition-colors block space-y-1.5"
        >
          <span className="text-xs font-medium text-stone-500 block">Produção hoje</span>
          <span className="text-xl sm:text-2xl font-bold text-stone-900 tabular-nums block">
            {todayPendingTasks.length}
          </span>
          <span className="text-[11px] text-stone-400 block">
            {todayTasks.length === 0
              ? 'Sem tarefas hoje'
              : todayPendingTasks.length === 0
              ? 'Tudo concluído'
              : `pendente(s) de ${todayTasks.length}`}
          </span>
        </a>

        <Link
          href="/admin/estoque"
          className="p-4 sm:p-5 rounded-xl bg-white border border-stone-200/90 hover:border-[#C69255] transition-colors block space-y-1.5"
        >
          <span className="text-xs font-medium text-stone-500 block">Estoque baixo</span>
          <span
            className={`text-xl sm:text-2xl font-bold tabular-nums block ${
              lowStockItems.length > 0 ? 'text-amber-700' : 'text-stone-900'
            }`}
          >
            {lowStockItems.length}
          </span>
          <span className="text-[11px] text-stone-400 block">
            {lowStockItems.length > 0 ? 'Itens para repor' : 'Estoque em dia'}
          </span>
        </Link>
      </div>

      {/* Produção da Semana (To-Do) */}
      <div id="todo-semanal" className="scroll-mt-20">
        <WeeklyProductionTodo />
      </div>

      {/* Pedidos Recentes & Estoque Crítico */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 p-5 rounded-xl bg-white border border-stone-200/90 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">Últimos pedidos</h2>
            <Link
              href="/admin/encomendas-agenda"
              className="text-xs font-medium text-[#8A5A2B] hover:text-[#3D1F0D] flex items-center gap-1"
            >
              <span>Ver agenda</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-stone-100">
            {orders.slice(0, 5).map((order) => (
              <div key={order.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-stone-900">{order.customerName}</span>
                    <span className="text-[11px] text-stone-400">{order.orderNumber}</span>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                      {isImmediateOrder(order) ? 'Pronta entrega' : 'Encomenda'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 truncate">
                    {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-xs sm:text-sm font-semibold text-stone-900 block tabular-nums">
                    {formatCurrency(order.totalAmount)}
                  </span>
                  <span className="text-[10px] text-stone-400">
                    {order.orderStatus === 'received'
                      ? 'Novo'
                      : order.orderStatus === 'preparing'
                      ? 'Preparo'
                      : order.orderStatus === 'ready'
                      ? 'Pronto'
                      : order.orderStatus === 'cancelled'
                      ? 'Cancelado'
                      : 'Entregue'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white border border-stone-200/90 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">Reposição de estoque</h2>
            <Link
              href="/admin/estoque"
              className="text-xs font-medium text-[#8A5A2B] hover:text-[#3D1F0D]"
            >
              Estoque
            </Link>
          </div>

          {lowStockItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-stone-400">
              Nenhum item abaixo do mínimo.
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {lowStockItems.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-stone-900 truncate">{item.name}</div>
                    <div className="text-[11px] text-stone-400 tabular-nums">
                      {item.currentStock} / {item.minStockAlert} {item.unit}
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded shrink-0">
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
