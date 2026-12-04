'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '@/context/StoreContext';
import { Order, FinancialTransaction, TransactionType } from '@/types';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  getLocalDateString,
  getOrderFinancialBreakdown,
} from '@/lib/utils';
import {
  Plus,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
  Check,
  RefreshCw,
} from 'lucide-react';

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

type CashflowRow =
  | {
      kind: 'order';
      id: string;
      sortDate: string;
      order: Order;
      totalExpected: number;
      receivedAmount: number;
      pendingAmount: number;
      status: 'paid' | 'partial' | 'pending' | 'cancelled';
      effectiveDate: string;
    }
  | {
      kind: 'transaction';
      id: string;
      sortDate: string;
      transaction: FinancialTransaction;
    };

export default function AdminFinanceiroPage() {
  const {
    orders,
    transactions,
    addTransaction,
    deleteTransaction,
    markOrderPaymentStatus,
    markOrderDepositPaid,
    markOrderRemainingPaid,
    settlePartnerFortnight,
    syncPartnerSpreadsheet,
    isSyncingPartnerSpreadsheet,
  } = useStore();

  const [todayYear, setTodayYear] = useState<number>(2026);
  const [todayMonth, setTodayMonth] = useState<number>(11);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedMonth, setSelectedMonth] = useState<number>(11);
  const [scope, setScope] = useState<'month' | 'all'>('month');
  const [activeTab, setActiveTab] = useState<'all' | 'realized' | 'forecast' | 'partner' | 'expenses'>('all');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modal de Lançamento Manual (Entrada / Despesa)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [type, setType] = useState<TransactionType>('expense');
  const [category, setCategory] = useState('Insumos & Matéria-Prima');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [txDate, setTxDate] = useState('2026-12-01');

  useEffect(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const todayLocal = getLocalDateString(now);
    setTodayYear(y);
    setTodayMonth(m);
    setSelectedYear(y);
    setSelectedMonth(m);
    setTxDate(todayLocal);
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const selectedMonthPrefix = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`;

  const handlePrevMonth = () => {
    setScope('month');
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    setScope('month');
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear((y) => y + 1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  const handleCurrentMonth = () => {
    setScope('month');
    setSelectedYear(todayYear);
    setSelectedMonth(todayMonth);
  };

  const existingOrderIds = useMemo(() => new Set(orders.map((o) => o.id)), [orders]);

  const manualTransactionsInScope = useMemo(() => {
    return transactions.filter((t) => {
      if (t.type === 'income' && t.relatedOrderId && existingOrderIds.has(t.relatedOrderId)) {
        return false;
      }
      if (scope === 'all') return true;
      const parsed = new Date(t.date);
      const localDate = !Number.isNaN(parsed.getTime())
        ? getLocalDateString(parsed)
        : t.date.slice(0, 10);
      return localDate.startsWith(selectedMonthPrefix);
    });
  }, [transactions, existingOrderIds, scope, selectedMonthPrefix]);

  const ordersInScope = useMemo(() => {
    return orders
      .map((order) => ({
        order,
        breakdown: getOrderFinancialBreakdown(order),
      }))
      .filter(({ breakdown }) => {
        if (breakdown.status === 'cancelled') return false;
        if (scope === 'all') return true;
        return breakdown.effectiveDate.startsWith(selectedMonthPrefix);
      });
  }, [orders, scope, selectedMonthPrefix]);

  const partnerFortnights = useMemo(() => {
    const partnerOrders = orders.filter(
      (o) =>
        o.source === 'partner_excel' &&
        o.orderStatus !== 'cancelled' &&
        o.scheduledDate &&
        o.scheduledDate.startsWith(selectedMonthPrefix)
    );

    const calc = (minDay: number, maxDay: number) => {
      const list = partnerOrders.filter((o) => {
        const d = parseInt(o.scheduledDate.split('-')[2] || '0', 10);
        return d >= minDay && d <= maxDay;
      });
      const total = list.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
      const paidList = list.filter((o) => o.paymentStatus === 'paid');
      const paidAmount = paidList.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
      const pendingAmount = Math.max(0, total - paidAmount);
      const allPaid = list.length > 0 && paidList.length === list.length;

      return {
        count: list.length,
        total,
        paidAmount,
        pendingAmount,
        allPaid,
      };
    };

    return {
      first: calc(1, 15),
      second: calc(16, 31),
      totalCount: partnerOrders.length,
    };
  }, [orders, selectedMonthPrefix]);

  const metrics = useMemo(() => {
    let ordersExpected = 0;
    let ordersReceived = 0;
    let ordersPending = 0;
    let pendingOrdersCount = 0;
    let partnerCount = 0;

    for (const { order, breakdown } of ordersInScope) {
      ordersExpected += breakdown.totalExpected;
      ordersReceived += breakdown.receivedAmount;
      ordersPending += breakdown.pendingAmount;
      if (order.source === 'partner_excel') partnerCount += 1;
      if (breakdown.pendingAmount > 0) pendingOrdersCount += 1;
    }

    const manualIncome = manualTransactionsInScope
      .filter((t) => t.type === 'income')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalExpense = manualTransactionsInScope
      .filter((t) => t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0);

    const forecastedIncome = ordersExpected + manualIncome;
    const realizedIncome = ordersReceived + manualIncome;
    const realizedNetBalance = realizedIncome - totalExpense;
    const projectedNetBalance = forecastedIncome - totalExpense;
    const realizedPercent =
      forecastedIncome > 0 ? Math.min(100, Math.round((realizedIncome / forecastedIncome) * 100)) : 0;

    return {
      forecastedIncome,
      realizedIncome,
      pendingIncome: ordersPending,
      totalExpense,
      realizedNetBalance,
      projectedNetBalance,
      realizedPercent,
      totalOrdersCount: ordersInScope.length,
      pendingOrdersCount,
      partnerCount,
    };
  }, [ordersInScope, manualTransactionsInScope]);

  const unifiedRows = useMemo<CashflowRow[]>(() => {
    const rows: CashflowRow[] = [];

    for (const { order, breakdown } of ordersInScope) {
      rows.push({
        kind: 'order',
        id: `ord-row-${order.id}`,
        sortDate: breakdown.effectiveDate || order.createdAt.slice(0, 10),
        order,
        ...breakdown,
      });
    }

    for (const t of manualTransactionsInScope) {
      const parsed = new Date(t.date);
      const localDate = !Number.isNaN(parsed.getTime())
        ? getLocalDateString(parsed)
        : t.date.slice(0, 10);
      rows.push({
        kind: 'transaction',
        id: `tx-row-${t.id}`,
        sortDate: localDate,
        transaction: t,
      });
    }

    const filtered = rows.filter((row) => {
      if (activeTab === 'all') return true;
      if (activeTab === 'realized') {
        if (row.kind === 'order') return row.receivedAmount > 0;
        return row.transaction.type === 'income';
      }
      if (activeTab === 'forecast') {
        return row.kind === 'order' && row.pendingAmount > 0;
      }
      if (activeTab === 'partner') {
        return row.kind === 'order' && row.order.source === 'partner_excel';
      }
      if (activeTab === 'expenses') {
        return row.kind === 'transaction' && row.transaction.type === 'expense';
      }
      return true;
    });

    return filtered.sort((a, b) =>
      activeTab === 'forecast' || activeTab === 'partner'
        ? a.sortDate.localeCompare(b.sortDate)
        : b.sortDate.localeCompare(a.sortDate)
    );
  }, [ordersInScope, manualTransactionsInScope, activeTab]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim() || !amount) return;

    const numericAmount = parseFloat(amount.replace(',', '.')) || 0;
    const isoDate = txDate ? new Date(`${txDate}T12:00:00`).toISOString() : new Date().toISOString();

    addTransaction({
      type,
      category,
      description: description.trim(),
      amount: numericAmount,
      date: isoDate,
    });

    setIsModalOpen(false);
    setDescription('');
    setAmount('');
    showToast('Lançamento salvo.');
  };

  const handleSettleFortnight = (fortnight: 1 | 2, markPaid: boolean) => {
    const label = fortnight === 1 ? '1ª quinzena' : '2ª quinzena';
    const affected = settlePartnerFortnight(selectedMonthPrefix, fortnight, markPaid);
    if (affected > 0) {
      showToast(
        markPaid
          ? `Pagamento da ${label} registrado (${affected} encomendas).`
          : `Acerto da ${label} desfeito.`
      );
    }
  };

  return (
    <div className="space-y-6">
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl bg-stone-900 text-white shadow-lg text-xs font-medium">
          {toastMsg}
        </div>
      )}

      {/* Cabeçalho + Controles */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em] mr-1">
            Financeiro
          </h1>

          {/* Seletor de Mês */}
          <div className="inline-flex items-center rounded-full border border-[#2E1609]/[0.08] bg-white p-0.5 shadow-[0_1px_2px_rgba(46,22,9,0.03)] shrink-0">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 rounded-full text-[#6A5545] hover:bg-[#FAF7F2] transition-colors cursor-pointer"
              title="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-xs font-semibold text-[#241208] min-w-[126px] text-center whitespace-nowrap">
              {MONTH_NAMES[selectedMonth]} {selectedYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 rounded-full text-[#6A5545] hover:bg-[#FAF7F2] transition-colors cursor-pointer"
              title="Próximo mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {(scope !== 'month' || selectedMonth !== todayMonth || selectedYear !== todayYear) && (
            <button
              type="button"
              onClick={handleCurrentMonth}
              className="px-3 py-1.5 rounded-full text-xs font-medium text-[#6A5545] hover:text-[#241208] bg-white border border-[#2E1609]/[0.08] transition-colors cursor-pointer whitespace-nowrap"
            >
              Hoje
            </button>
          )}

          <div className="inline-flex items-center bg-[#F3EDE4] p-0.5 rounded-full shrink-0">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                scope === 'month' ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]' : 'text-[#7A6353]'
              }`}
            >
              Mês
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                scope === 'all' ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]' : 'text-[#7A6353]'
              }`}
            >
              Geral
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => syncPartnerSpreadsheet()}
            disabled={isSyncingPartnerSpreadsheet}
            className="px-4 py-2 rounded-full bg-white hover:bg-[#FAF7F2] text-[#241208] border border-[#2E1609]/[0.1] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#8A6D53] ${isSyncingPartnerSpreadsheet ? 'animate-spin' : ''}`} />
            <span>Sincronizar</span>
          </button>

          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>Novo lançamento</span>
          </button>
        </div>
      </div>

      {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="p-5 rounded-[22px] apple-card space-y-2">
          <span className="text-xs font-medium text-[#7A6353] block">Previsão de entradas</span>
          <span className="text-2xl font-semibold tracking-[-0.03em] text-[#241208] tabular-nums block">
            {formatCurrency(metrics.forecastedIncome)}
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            {metrics.totalOrdersCount} encomenda(s)
          </span>
        </div>

        <div className="p-5 rounded-[22px] apple-card space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#7A6353]">Entrou no caixa</span>
            <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
              {metrics.realizedPercent}%
            </span>
          </div>
          <span className="text-2xl font-semibold tracking-[-0.03em] text-emerald-700 tabular-nums block">
            {formatCurrency(metrics.realizedIncome)}
          </span>
          <div className="w-full h-1.5 rounded-full bg-[#EFE8DF] overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all duration-300"
              style={{ width: `${metrics.realizedPercent}%` }}
            />
          </div>
        </div>

        <div className="p-5 rounded-[22px] apple-card space-y-2">
          <span className="text-xs font-medium text-[#7A6353] block">A receber</span>
          <span className="text-2xl font-semibold tracking-[-0.03em] text-amber-700 tabular-nums block">
            {formatCurrency(metrics.pendingIncome)}
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            {metrics.pendingOrdersCount > 0
              ? `${metrics.pendingOrdersCount} em aberto`
              : 'Quitado'}
          </span>
        </div>

        <div className="p-5 rounded-[22px] apple-card space-y-2">
          <span className="text-xs font-medium text-[#7A6353] block">Saldo em caixa</span>
          <span
            className={`text-2xl font-semibold tracking-[-0.03em] tabular-nums block ${
              metrics.realizedNetBalance >= 0 ? 'text-[#241208]' : 'text-rose-700'
            }`}
          >
            {formatCurrency(metrics.realizedNetBalance)}
          </span>
          <span className="text-[11px] text-[#8E7765] block tabular-nums">
            Saídas: {formatCurrency(metrics.totalExpense)} • Projetado: {formatCurrency(metrics.projectedNetBalance)}
          </span>
        </div>
      </div>

      {/* Acerto Quinzenal do Parceiro */}
      {scope === 'month' && partnerFortnights.totalCount > 0 && (
        <div className="p-5 rounded-[24px] apple-card space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208]">
              Acerto quinzenal do parceiro
            </h2>
            <span className="text-xs font-medium text-[#8E7765]">
              {MONTH_NAMES[selectedMonth]}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(
              [
                { num: 1 as const, label: '1ª Quinzena (01–15)', data: partnerFortnights.first },
                { num: 2 as const, label: '2ª Quinzena (16–31)', data: partnerFortnights.second },
              ]
            ).map(({ num, label, data }) => (
              <div
                key={num}
                className="p-4 rounded-2xl border border-[#2E1609]/[0.07] bg-[#FAF7F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-[#241208]">{label}</span>
                    {data.count > 0 && data.allPaid && (
                      <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                        Pago
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#7A6353] tabular-nums">
                    {data.count === 0
                      ? 'Sem encomendas'
                      : `${data.count} encomenda(s) • ${formatCurrency(data.total)}`}
                  </div>
                </div>

                {data.count > 0 && (
                  data.allPaid ? (
                    <button
                      type="button"
                      onClick={() => handleSettleFortnight(num, false)}
                      className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#EFE6DA] text-[#5E4A3B] border border-[#2E1609]/[0.1] text-xs font-medium shrink-0 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
                    >
                      Desfazer
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSettleFortnight(num, true)}
                      className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium shrink-0 transition-colors cursor-pointer tabular-nums self-start sm:self-auto whitespace-nowrap"
                    >
                      Receber {formatCurrency(data.pendingAmount)}
                    </button>
                  )
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Extrato */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2E1609]/[0.06] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <span className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208] shrink-0">
            Extrato ({unifiedRows.length})
          </span>

          <div className="overflow-x-auto scrollbar-none max-w-full">
            <div className="inline-flex items-center gap-0.5 bg-[#F3EDE4] p-0.5 rounded-full">
              {(
                [
                  { id: 'all', label: 'Tudo' },
                  { id: 'realized', label: 'Entrou' },
                  { id: 'forecast', label: `A receber (${metrics.pendingOrdersCount})` },
                  { id: 'partner', label: `Parceiro (${metrics.partnerCount})` },
                  { id: 'expenses', label: 'Despesas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                      : 'text-[#7A6353] hover:text-[#241208]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {unifiedRows.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-400">
            Nenhum lançamento neste filtro.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {unifiedRows.map((row) => {
              if (row.kind === 'order') {
                const { order, receivedAmount, pendingAmount, status, effectiveDate } = row;
                const isPartner = order.source === 'partner_excel';
                const isDirect = order.source === 'direct_whatsapp';
                const isReferral = order.source === 'referral';
                const dayNum = parseInt(effectiveDate.split('-')[2] || '0', 10);
                const fortnightTag = dayNum >= 1 && dayNum <= 15 ? '1ª quinz.' : '2ª quinz.';

                const dotColor =
                  status === 'paid'
                    ? 'bg-emerald-500'
                    : status === 'partial'
                    ? 'bg-amber-500'
                    : 'bg-stone-300';

                return (
                  <div
                    key={row.id}
                    className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-stone-50/70 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${dotColor}`} />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-stone-900">
                            {order.customerName}
                          </span>
                          <span className="text-[11px] text-stone-400">
                            {isPartner
                              ? `Parceiro · ${fortnightTag}`
                              : isReferral
                              ? 'Indicação'
                              : isDirect
                              ? 'Contato Direto'
                              : 'Loja Online'}
                          </span>
                          {status === 'partial' && (
                            <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Sinal 50% ({formatCurrency(receivedAmount)})
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-500 truncate">
                          {formatDate(effectiveDate)} · {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-5 sm:pl-0">
                      <div className="text-left sm:text-right">
                        <span
                          className={`text-sm font-semibold tabular-nums block ${
                            order.totalAmount <= 0
                              ? 'text-amber-700 italic text-xs'
                              : status === 'paid'
                              ? 'text-emerald-700'
                              : status === 'partial'
                              ? 'text-amber-700'
                              : 'text-stone-700'
                          }`}
                        >
                          {order.totalAmount > 0 ? `+ ${formatCurrency(order.totalAmount)}` : 'Valor a confirmar'}
                        </span>
                        {status === 'partial' && (
                          <span className="text-[10px] text-stone-400 tabular-nums">
                            Falta {formatCurrency(pendingAmount)}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {isPartner ? (
                          status === 'paid' ? (
                            <button
                              type="button"
                              onClick={() => markOrderPaymentStatus(order.id, 'pending')}
                              className="px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-stone-100 text-emerald-700 hover:text-stone-600 text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Pago</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => markOrderPaymentStatus(order.id, 'paid')}
                              className="px-2.5 py-1 rounded-md bg-white hover:bg-stone-900 text-stone-700 hover:text-white border border-stone-200 text-[11px] font-medium transition-colors cursor-pointer"
                            >
                              Receber
                            </button>
                          )
                        ) : (
                          <>
                            {status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => markOrderDepositPaid(order.id, true)}
                                  className="px-2.5 py-1 rounded-md bg-white hover:bg-amber-50 text-stone-700 hover:text-amber-800 border border-stone-200 text-[11px] font-medium transition-colors cursor-pointer"
                                >
                                  Sinal 50%
                                </button>
                                <button
                                  type="button"
                                  onClick={() => markOrderPaymentStatus(order.id, 'paid')}
                                  className="px-2.5 py-1 rounded-md bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-medium transition-colors cursor-pointer"
                                >
                                  Pago
                                </button>
                              </>
                            )}

                            {status === 'partial' && (
                              <button
                                type="button"
                                onClick={() => markOrderRemainingPaid(order.id, true)}
                                className="px-2.5 py-1 rounded-md bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                Quitar
                              </button>
                            )}

                            {status === 'paid' && (
                              <button
                                type="button"
                                onClick={() => markOrderPaymentStatus(order.id, 'pending')}
                                className="px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-stone-100 text-emerald-700 hover:text-stone-600 text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                <span>Pago</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              const t = row.transaction;
              return (
                <div
                  key={row.id}
                  className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-stone-50/70 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                        t.type === 'income' ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <span className="text-xs sm:text-sm font-medium text-stone-900 block truncate">
                        {t.description}
                      </span>
                      <span className="text-xs text-stone-400 block">
                        {t.category} · {formatDateTime(t.date)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        t.type === 'income' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {t.type === 'income' ? '+' : '-'} {formatCurrency(t.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Excluir "${t.description}"?`)) deleteTransaction(t.id);
                      }}
                      className="p-1.5 text-stone-300 hover:text-rose-600 rounded-md hover:bg-stone-100 cursor-pointer"
                      title="Excluir"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Novo Lançamento */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-[2px]">
          <div className="w-full max-w-md bg-white rounded-xl shadow-xl border border-stone-200 overflow-hidden p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-sm font-semibold text-stone-900">
                Novo lançamento
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4 text-stone-400" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-1.5 bg-stone-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setType('income');
                    setCategory('Vendas de Pedidos');
                  }}
                  className={`py-1.5 rounded-md font-medium cursor-pointer transition-all ${
                    type === 'income'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-stone-600'
                  }`}
                >
                  Entrada
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('expense');
                    setCategory('Insumos & Matéria-Prima');
                  }}
                  className={`py-1.5 rounded-md font-medium cursor-pointer transition-all ${
                    type === 'expense'
                      ? 'bg-white text-rose-700 shadow-2xs'
                      : 'text-stone-600'
                  }`}
                >
                  Despesa
                </button>
              </div>

              <div>
                <label className="block font-medium text-stone-700 mb-1">Categoria</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-200 bg-white"
                >
                  {type === 'income' ? (
                    <>
                      <option value="Vendas de Pedidos">Vendas</option>
                      <option value="Eventos & Buffet">Eventos</option>
                      <option value="Outras Receitas">Outras entradas</option>
                    </>
                  ) : (
                    <>
                      <option value="Insumos & Matéria-Prima">Insumos</option>
                      <option value="Embalagens & Caixas">Embalagens</option>
                      <option value="Gás, Energia & Água">Gás / Energia / Água</option>
                      <option value="Marketing & Anúncios">Marketing</option>
                      <option value="Equipamentos & Utensílios">Equipamentos</option>
                      <option value="Outras Despesas">Outras despesas</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block font-medium text-stone-700 mb-1">Descrição</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Leite condensado"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-200 focus:outline-hidden focus:border-stone-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Valor (R$)</label>
                  <input
                    type="text"
                    required
                    placeholder="85,00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-200 focus:outline-hidden focus:border-stone-400"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Data</label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-200 focus:outline-hidden focus:border-stone-400"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-stone-600 hover:bg-stone-100 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#2E1609] hover:bg-[#4A2810] text-white font-medium cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
