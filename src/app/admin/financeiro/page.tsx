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
  isScheduledOrder,
} from '@/lib/utils';
import {
  DollarSign,
  TrendingUp,
  Plus,
  Trash2,
  X,
  ArrowUpRight,
  ArrowDownRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  ShoppingBag,
  RefreshCw,
  Wallet,
  MessageCircle,
  Globe,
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
    addOrder,
    addTransaction,
    deleteTransaction,
    markOrderPaymentStatus,
    markOrderDepositPaid,
    markOrderRemainingPaid,
    settlePartnerFortnight,
    syncPartnerSpreadsheet,
    isSyncingPartnerSpreadsheet,
  } = useStore();

  // Mês / Ano selecionados (dinâmicos com o relógio local)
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

  // Modal de Nova Encomenda Manual (WhatsApp / Boca a Boca)
  const [isManualOrderOpen, setIsManualOrderOpen] = useState(false);
  const [manualOrderForm, setManualOrderForm] = useState({
    customerName: '',
    customerPhone: '',
    scheduledDate: '2026-12-01',
    scheduledTime: '15:00',
    productName: 'Cento de Doces de Festa',
    totalAmount: '',
    paymentOption: 'half_paid' as 'pending' | 'half_paid' | 'full_paid',
    notes: '',
  });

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
    setManualOrderForm((prev) => ({ ...prev, scheduledDate: todayLocal }));
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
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

  // Evita duplicidade entre transactions geradas automaticamente por relatedOrderId e a lista de orders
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

  // Pedidos e Encomendas (não cancelados) no período selecionado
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

  // Resumo Quinzenal do Parceiro no mês selecionado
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
      const deliveredCount = list.filter((o) => o.orderStatus === 'finished').length;
      const allPaid = list.length > 0 && paidList.length === list.length;

      return {
        count: list.length,
        deliveredCount,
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

  // Totais Financeiros do Período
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
    const profitMargin =
      realizedIncome > 0 ? (realizedNetBalance / realizedIncome) * 100 : 0;

    return {
      forecastedIncome,
      realizedIncome,
      pendingIncome: ordersPending,
      totalExpense,
      realizedNetBalance,
      projectedNetBalance,
      realizedPercent,
      profitMargin,
      totalOrdersCount: ordersInScope.length,
      pendingOrdersCount,
      partnerCount,
    };
  }, [ordersInScope, manualTransactionsInScope]);

  // Lista unificada do Extrato & Previsão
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
    showToast('Lançamento registrado no fluxo de caixa!');
  };

  const handleCreateManualOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualOrderForm.customerName.trim() || !manualOrderForm.totalAmount) return;

    const total = parseFloat(manualOrderForm.totalAmount.replace(',', '.')) || 0;
    if (total <= 0) return;

    const half = Math.round((total / 2) * 100) / 100;
    const rem = Math.max(0, Math.round((total - half) * 100) / 100);
    const todayLocal = getLocalDateString();

    const isFullPaid = manualOrderForm.paymentOption === 'full_paid';
    const isHalfPaid = manualOrderForm.paymentOption === 'half_paid';

    addOrder({
      customerName: manualOrderForm.customerName.trim(),
      customerPhone: manualOrderForm.customerPhone.trim() || 'WhatsApp / Direto',
      isPreOrder: true,
      source: 'direct_whatsapp',
      deliveryType: 'pickup',
      deliveryFee: 0,
      scheduledDate: manualOrderForm.scheduledDate,
      scheduledTime: manualOrderForm.scheduledTime || '15:00',
      totalAmount: total,
      paymentMethod: 'pix',
      paymentScheme: isFullPaid ? 'full' : 'half_deposit',
      depositAmount: isFullPaid ? undefined : half,
      depositPaid: isFullPaid || isHalfPaid,
      remainingAmount: isFullPaid ? undefined : rem,
      remainingPaid: isFullPaid,
      paymentStatus: isFullPaid ? 'paid' : 'pending',
      paymentConfirmedByUser: isFullPaid || isHalfPaid,
      paidAt: isFullPaid || isHalfPaid ? todayLocal : undefined,
      orderStatus: 'received',
      notes: manualOrderForm.notes.trim() || undefined,
      items: [
        {
          id: `it-${Date.now()}`,
          productId: 'prod-manual',
          productName: manualOrderForm.productName.trim() || 'Encomenda Personalizada',
          quantity: 1,
          unitPrice: total,
          totalPrice: total,
        },
      ],
    });

    setIsManualOrderOpen(false);
    setManualOrderForm((prev) => ({
      ...prev,
      customerName: '',
      customerPhone: '',
      totalAmount: '',
      notes: '',
    }));
    showToast('Encomenda via WhatsApp/Manual lançada na agenda e no financeiro!');
  };

  const handleSettleFortnight = (fortnight: 1 | 2, markPaid: boolean) => {
    const label = fortnight === 1 ? '1ª Quinzena (01–15)' : '2ª Quinzena (16–31)';
    const affected = settlePartnerFortnight(selectedMonthPrefix, fortnight, markPaid);
    if (affected > 0) {
      showToast(
        markPaid
          ? `Acerto da ${label} registrado! ${affected} encomenda(s) entraram no caixa.`
          : `Acerto da ${label} desfeito (${affected} encomenda(s) voltaram para A Receber).`
      );
    }
  };

  const periodLabel =
    scope === 'all' ? 'Todo o Histórico' : `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;

  return (
    <div className="space-y-6">
      {/* Toast Feedback */}
      {toastMsg && (
        <div className="fixed top-6 right-6 z-50 px-4 py-3 rounded-2xl bg-[#2E1609] text-[#FAF7F3] shadow-2xl border border-[#C69255] text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#C69255]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#2E1609]">
            Financeiro & Fluxo de Caixa
          </h1>
          <p className="text-xs sm:text-sm text-[#7A5A43] mt-1">
            Previsão mensal vs. entradas reais: <strong>parceiro só entra no acerto quinzenal</strong>, <strong>site entra automático (50% + entrega)</strong> e <strong>WhatsApp/manual</strong> você marca sinal ou total.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => syncPartnerSpreadsheet()}
            disabled={isSyncingPartnerSpreadsheet}
            className="px-3 py-2.5 rounded-xl bg-white hover:bg-[#FAF7F3] text-[#3D1F0D] border border-[#D5BFA8] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            title="Sincronizar encomendas atualizadas da planilha"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#C69255] ${isSyncingPartnerSpreadsheet ? 'animate-spin' : ''}`} />
            <span>Atualizar Planilha</span>
          </button>

          <button
            type="button"
            onClick={() => setIsManualOrderOpen(true)}
            className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>+ Encomenda WhatsApp / Manual</span>
          </button>

          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="px-3.5 py-2.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Lançar Entrada / Despesa</span>
          </button>
        </div>
      </div>

      {/* Barra de Período (Mês / Acumulado) */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-[#E8D5C4] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center rounded-xl border border-[#D5BFA8] bg-[#FAF7F3] p-0.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 rounded-lg text-[#5A3821] hover:bg-white transition-colors cursor-pointer"
              title="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="px-3 py-1 flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#2E1609] min-w-36 justify-center">
              <CalendarDays className="w-4 h-4 text-[#C69255]" />
              <span>{MONTH_NAMES[selectedMonth]} {selectedYear}</span>
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 rounded-lg text-[#5A3821] hover:bg-white transition-colors cursor-pointer"
              title="Próximo mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {(scope !== 'month' || selectedMonth !== todayMonth || selectedYear !== todayYear) && (
            <button
              type="button"
              onClick={handleCurrentMonth}
              className="px-3 py-1.5 rounded-xl bg-[#FAF0E2] hover:bg-[#F3E2CA] text-[#7A5A43] border border-[#E6CDA9] text-xs font-semibold transition-colors cursor-pointer"
            >
              {MONTH_NAMES[todayMonth]} Atual
            </button>
          )}
        </div>

        <div className="inline-flex items-center gap-1 bg-[#F3ECE4] p-1 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setScope('month')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              scope === 'month' ? 'bg-white text-[#2E1609] shadow-2xs' : 'text-[#7A5A43]'
            }`}
          >
            Visão do Mês
          </button>
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              scope === 'all' ? 'bg-white text-[#2E1609] shadow-2xs' : 'text-[#7A5A43]'
            }`}
          >
            Acumulado Geral
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* 1. Previsão Total de Entradas */}
        <div className="p-5 rounded-2xl bg-gradient-to-br from-[#FAF7F3] to-white border border-[#D5BFA8] shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5A3821]">Previsão de Entradas</span>
            <div className="w-8 h-8 rounded-lg bg-[#FAF0E2] text-[#9A6B32] flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <span className="text-2xl font-bold text-[#2E1609] font-sans block">
            {formatCurrency(metrics.forecastedIncome)}
          </span>
          <span className="text-[11px] text-[#7A5A43] block">
            {metrics.totalOrdersCount} encomenda(s)/pedido(s) em {periodLabel}
          </span>
        </div>

        {/* 2. Entrou no Caixa (Realizado) */}
        <div className="p-5 rounded-2xl bg-white border border-emerald-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-800">Entrou no Caixa</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowDownRight className="w-4 h-4" />
            </div>
          </div>
          <span className="text-2xl font-bold text-emerald-700 font-sans block">
            {formatCurrency(metrics.realizedIncome)}
          </span>
          <span className="text-[11px] text-emerald-700/80 block">
            {metrics.realizedPercent}% da previsão já no fluxo
          </span>
        </div>

        {/* 3. A Receber (Pendente) */}
        <div className="p-5 rounded-2xl bg-white border border-amber-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-800">A Receber (Previsto)</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <span className="text-2xl font-bold text-amber-700 font-sans block">
            {formatCurrency(metrics.pendingIncome)}
          </span>
          <span className="text-[11px] text-amber-700/80 block">
            {metrics.pendingOrdersCount > 0
              ? `${metrics.pendingOrdersCount} encomenda(s) aguardando pagamento`
              : 'Tudo recebido no período!'}
          </span>
        </div>

        {/* 4. Despesas / Saídas */}
        <div className="p-5 rounded-2xl bg-white border border-rose-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-800">Despesas / Saídas</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <span className="text-2xl font-bold text-rose-700 font-sans block">
            {formatCurrency(metrics.totalExpense)}
          </span>
          <span className="text-[11px] text-stone-400 block">
            Insumos, embalagens, custos
          </span>
        </div>

        {/* 5. Saldo Real vs Projetado */}
        <div className="p-5 rounded-2xl bg-white border border-stone-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-600">Saldo Real em Caixa</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <span
            className={`text-2xl font-bold font-sans block ${
              metrics.realizedNetBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatCurrency(metrics.realizedNetBalance)}
          </span>
          <span className="text-[11px] text-stone-500 block">
            Projetado: <strong className="text-[#2E1609]">{formatCurrency(metrics.projectedNetBalance)}</strong>
          </span>
        </div>
      </div>

      {/* Card Exclusivo: Acerto Quinzenal do Parceiro */}
      {scope === 'month' && partnerFortnights.totalCount > 0 && (
        <div className="p-5 rounded-2xl bg-amber-50/50 border border-amber-200 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-serif text-base font-bold text-[#2E1609]">
                  Acerto Quinzenal do Parceiro — {MONTH_NAMES[selectedMonth]} {selectedYear}
                </h2>
                <p className="text-[11px] text-[#7A5A43]">
                  Entregar a encomenda da planilha não contabiliza no caixa. Registre abaixo quando o parceiro realizar o pagamento da quinzena.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {(
              [
                { num: 1 as const, label: '1ª Quinzena (dias 01 a 15)', data: partnerFortnights.first },
                { num: 2 as const, label: '2ª Quinzena (dias 16 a 31)', data: partnerFortnights.second },
              ]
            ).map(({ num, label, data }) => (
              <div
                key={num}
                className={`p-4 rounded-xl border bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  data.allPaid ? 'border-emerald-200 bg-emerald-50/30' : 'border-[#E8D5C4]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-[#2E1609]">{label}</span>
                    {data.count > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          data.allPaid
                            ? 'bg-emerald-100 text-emerald-800'
                            : data.paidAmount > 0
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-stone-100 text-stone-600'
                        }`}
                      >
                        {data.allPaid
                          ? 'Acerto Recebido ✓'
                          : data.paidAmount > 0
                          ? 'Parcialmente Acertada'
                          : 'Aguardando Pagamento'}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    {data.count === 0 ? (
                      'Nenhuma encomenda do parceiro nesta quinzena.'
                    ) : (
                      <>
                        <strong>{data.count}</strong> encomenda(s) ({data.deliveredCount} entregue(s)) • Total:{' '}
                        <strong className="text-[#2E1609]">{formatCurrency(data.total)}</strong>
                        {data.pendingAmount > 0 && data.paidAmount > 0 && (
                          <span className="text-amber-700"> (Falta {formatCurrency(data.pendingAmount)})</span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {data.count > 0 && (
                  <div className="shrink-0">
                    {data.allPaid ? (
                      <button
                        type="button"
                        onClick={() => handleSettleFortnight(num, false)}
                        className="px-3 py-2 rounded-xl bg-white hover:bg-stone-100 text-stone-600 border border-stone-200 text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        Desfazer Acerto
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSettleFortnight(num, true)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Receber {formatCurrency(data.pendingAmount)}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Barra de Progresso de Realização do Mês */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E8D5C4] shadow-2xs space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
          <span className="font-bold text-[#2E1609]">
            Realização das Entradas — {periodLabel}
          </span>
          <span className="text-[#7A5A43]">
            Já entrou <strong className="text-emerald-700">{formatCurrency(metrics.realizedIncome)}</strong> de{' '}
            <strong className="text-[#2E1609]">{formatCurrency(metrics.forecastedIncome)}</strong> previstos ({metrics.realizedPercent}%)
          </span>
        </div>
        <div className="w-full h-3 rounded-full bg-amber-100 overflow-hidden flex">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 to-emerald-600 transition-all duration-500"
            style={{ width: `${metrics.realizedPercent}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-stone-500">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            Entrou no Caixa ({formatCurrency(metrics.realizedIncome)})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-200 border border-amber-400" />
            Previsto / A Receber ({formatCurrency(metrics.pendingIncome)})
          </span>
          {metrics.realizedIncome > 0 && (
            <span className="ml-auto font-semibold text-[#5A3821]">
              Margem líquida atual: {metrics.profitMargin.toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      {/* Extrato Unificado */}
      <div className="bg-white rounded-2xl border border-[#E8D5C4] shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-[#EFE5DA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs font-bold text-[#5A3821] uppercase tracking-wider">
            Fluxo de Caixa & Encomendas ({unifiedRows.length})
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-[#F5EFE8] p-1 rounded-xl">
            {(
              [
                { id: 'all', label: 'Tudo' },
                { id: 'realized', label: 'Entrou no Caixa' },
                { id: 'forecast', label: `A Receber (${metrics.pendingOrdersCount})` },
                { id: 'partner', label: `Parceiro (${metrics.partnerCount})` },
                { id: 'expenses', label: 'Despesas' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white text-[#2E1609] shadow-2xs'
                    : 'text-[#7A5A43] hover:text-[#2E1609]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {unifiedRows.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <DollarSign className="w-7 h-7 text-stone-300 mx-auto" />
            <p className="text-sm font-semibold text-stone-600">
              Nenhum lançamento ou encomenda neste filtro em {periodLabel}.
            </p>
            <p className="text-xs text-stone-400">
              Use as setas acima para trocar de mês ou adicione uma encomenda/despesa.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {unifiedRows.map((row) => {
              if (row.kind === 'order') {
                const { order, receivedAmount, pendingAmount, status, effectiveDate } = row;
                const isPartner = order.source === 'partner_excel';
                const isWhatsApp = order.source === 'direct_whatsapp';
                const isSite = order.source === 'storefront' || (!isPartner && !isWhatsApp);
                const isScheduled = isScheduledOrder(order);
                const isDelivered = order.orderStatus === 'finished';
                const dayNum = parseInt(effectiveDate.split('-')[2] || '0', 10);
                const fortnightTag = dayNum >= 1 && dayNum <= 15 ? '1ª Quinz.' : '2ª Quinz.';

                return (
                  <div
                    key={row.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FCFAF8] transition-colors"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          status === 'paid'
                            ? 'bg-emerald-50 text-emerald-600'
                            : status === 'partial'
                            ? 'bg-amber-50 text-amber-600'
                            : 'bg-[#FAF0E2] text-[#9A6B32]'
                        }`}
                      >
                        {isPartner ? (
                          <FileSpreadsheet className="w-5 h-5" />
                        ) : isWhatsApp ? (
                          <MessageCircle className="w-5 h-5" />
                        ) : isSite ? (
                          <Globe className="w-5 h-5" />
                        ) : (
                          <ShoppingBag className="w-5 h-5" />
                        )}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-xs sm:text-sm text-[#2E1609]">
                            {order.orderNumber} — {order.customerName}
                          </h4>

                          {/* Origem */}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              isPartner
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : isWhatsApp
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : isScheduled
                                ? 'bg-purple-50 text-purple-800 border-purple-200'
                                : 'bg-stone-100 text-stone-700 border-stone-200'
                            }`}
                          >
                            {isPartner
                              ? `Parceiro • ${fortnightTag}`
                              : isWhatsApp
                              ? 'WhatsApp / Manual'
                              : isScheduled
                              ? 'Site (Auto)'
                              : 'Site • Pronta Entrega'}
                          </span>

                          {/* Status Financeiro */}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              status === 'paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : status === 'partial'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-stone-100 text-stone-600'
                            }`}
                          >
                            {status === 'paid'
                              ? isPartner
                                ? 'Acerto Pago'
                                : 'Entrou no Caixa'
                              : status === 'partial'
                              ? 'Sinal 50% Pago'
                              : isPartner && isDelivered
                              ? 'Entregue • Aguardando Quinzena'
                              : isPartner
                              ? 'Previsto (Quinzenal)'
                              : 'Previsto (A Receber)'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-stone-500 flex-wrap">
                          <span className="font-medium text-[#5A3821]">
                            Data: {formatDate(effectiveDate)}
                          </span>
                          <span>•</span>
                          <span className="truncate">
                            {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                          </span>
                        </div>

                        {status === 'partial' && (
                          <div className="text-[11px] font-medium text-amber-800">
                            No caixa: <strong>{formatCurrency(receivedAmount)}</strong> • Falta:{' '}
                            <strong>{formatCurrency(pendingAmount)}</strong>
                            {isSite && <span className="text-stone-500"> (quita automático na entrega)</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Valor + Ações Rápidas por Origem */}
                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="text-left sm:text-right">
                        <span
                          className={`text-sm sm:text-base font-bold font-sans block ${
                            status === 'paid'
                              ? 'text-emerald-700'
                              : status === 'partial'
                              ? 'text-amber-700'
                              : 'text-stone-600'
                          }`}
                        >
                          + {formatCurrency(order.totalAmount)}
                        </span>
                        <span className="text-[10px] text-stone-400">
                          {status === 'paid'
                            ? order.paidAt
                              ? `Recebido em ${formatDate(order.paidAt)}`
                              : 'Confirmado no fluxo'
                            : status === 'partial'
                            ? `Falta ${formatCurrency(pendingAmount)}`
                            : isPartner
                            ? 'Aguarda acerto do parceiro'
                            : 'Aguardando pagamento'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {/* Parceiro: pagamento quinzenal (ou individual) sem 50% sinal */}
                        {isPartner ? (
                          status === 'paid' ? (
                            <button
                              type="button"
                              onClick={() => markOrderPaymentStatus(order.id, 'pending')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-stone-100 text-emerald-700 hover:text-stone-600 border border-emerald-200 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Clique para voltar para Aguardando Acerto"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Acertado</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => markOrderPaymentStatus(order.id, 'paid')}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-emerald-600 text-amber-900 hover:text-white border border-amber-200 hover:border-emerald-600 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Confirmar recebimento desta encomenda no acerto do parceiro"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Receber</span>
                            </button>
                          )
                        ) : (
                          /* WhatsApp/Manual e Site: controle de Sinal 50%, Restante e Total */
                          <>
                            {status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => markOrderDepositPaid(order.id, true)}
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-semibold transition-colors cursor-pointer"
                                  title="Registrar recebimento de 50% de sinal"
                                >
                                  Sinal 50%
                                </button>
                                <button
                                  type="button"
                                  onClick={() => markOrderPaymentStatus(order.id, 'paid')}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                                  title="Confirmar pagamento total (100%) no caixa"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Total Pago</span>
                                </button>
                              </>
                            )}

                            {status === 'partial' && (
                              <button
                                type="button"
                                onClick={() => markOrderRemainingPaid(order.id, true)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                                title="Confirmar recebimento do restante (quitar 100%)"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Quitar Restante</span>
                              </button>
                            )}

                            {status === 'paid' && (
                              <button
                                type="button"
                                onClick={() => markOrderPaymentStatus(order.id, 'pending')}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-stone-100 text-emerald-700 hover:text-stone-600 border border-emerald-200 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                                title="Clique para estornar para A Receber"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Recebido</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              // Linha de Transação Manual (Despesa ou Entrada Avulsa)
              const t = row.transaction;
              return (
                <div
                  key={row.id}
                  className="p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-stone-50/70 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        t.type === 'income'
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-rose-50 text-rose-600'
                      }`}
                    >
                      {t.type === 'income' ? (
                        <ArrowDownRight className="w-5 h-5" />
                      ) : (
                        <ArrowUpRight className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-xs sm:text-sm text-stone-900 truncate">
                        {t.description}
                      </h4>
                      <div className="flex items-center gap-2 text-[11px] text-stone-400 mt-0.5 flex-wrap">
                        <span className="font-medium text-stone-600">{t.category}</span>
                        <span>•</span>
                        <span>{formatDateTime(t.date)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-sm sm:text-base font-bold font-sans ${
                        t.type === 'income' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {t.type === 'income' ? '+' : '-'} {formatCurrency(t.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Excluir lançamento "${t.description}"?`)) deleteTransaction(t.id);
                      }}
                      className="p-1.5 text-stone-300 hover:text-rose-600 rounded-lg hover:bg-stone-100 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal: Nova Encomenda WhatsApp / Boca a Boca */}
      {isManualOrderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden p-6 space-y-4 border border-[#E8D5C4]">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-serif text-base font-bold text-[#2E1609]">
                  Nova Encomenda (WhatsApp / Boca a Boca)
                </h3>
                <p className="text-[11px] text-[#7A5A43]">
                  Entra automaticamente na Agenda de Encomendas e no Financeiro.
                </p>
              </div>
              <button type="button" onClick={() => setIsManualOrderOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4 text-stone-400" />
              </button>
            </div>

            <form onSubmit={handleCreateManualOrder} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">Nome do Cliente</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Juliana (Aniversário)"
                  value={manualOrderForm.customerName}
                  onChange={(e) => setManualOrderForm({ ...manualOrderForm, customerName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#C69255]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Data da Encomenda</label>
                  <input
                    type="date"
                    required
                    value={manualOrderForm.scheduledDate}
                    onChange={(e) => setManualOrderForm({ ...manualOrderForm, scheduledDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#C69255]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Valor Total (R$)</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 240,00"
                    value={manualOrderForm.totalAmount}
                    onChange={(e) => setManualOrderForm({ ...manualOrderForm, totalAmount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#C69255]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">O que foi encomendado</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Bolo 2kg + 100 docinhos gourmet"
                  value={manualOrderForm.productName}
                  onChange={(e) => setManualOrderForm({ ...manualOrderForm, productName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#C69255]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">WhatsApp / Telefone (opcional)</label>
                <input
                  type="text"
                  placeholder="Ex: (44) 99999-9999"
                  value={manualOrderForm.customerPhone}
                  onChange={(e) => setManualOrderForm({ ...manualOrderForm, customerPhone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#C69255]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">Pagamento já recebido</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'pending', label: 'A Receber (0%)' },
                      { id: 'half_paid', label: 'Sinal 50%' },
                      { id: 'full_paid', label: 'Total (100%)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setManualOrderForm({ ...manualOrderForm, paymentOption: opt.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer ${
                        manualOrderForm.paymentOption === opt.id
                          ? 'bg-[#2E1609] text-white border-[#2E1609]'
                          : 'bg-white text-[#5A3821] border-[#D5BFA8] hover:bg-[#FAF7F3]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-3 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm shadow-xs cursor-pointer"
                >
                  Salvar Encomenda
                </button>
                <button
                  type="button"
                  onClick={() => setIsManualOrderOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-stone-100 text-stone-700 font-semibold text-xs cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Lançar Entrada / Despesa Manual */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="font-serif text-base font-bold text-stone-900">
                Novo Lançamento Financeiro
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4 text-stone-400" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setType('income');
                    setCategory('Vendas de Pedidos');
                  }}
                  className={`py-2 rounded-xl border font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    type === 'income'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-stone-200 text-stone-600'
                  }`}
                >
                  <ArrowDownRight className="w-4 h-4 text-emerald-600" />
                  <span>Entrada (Receita)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('expense');
                    setCategory('Insumos & Matéria-Prima');
                  }}
                  className={`py-2 rounded-xl border font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    type === 'expense'
                      ? 'border-rose-500 bg-rose-50 text-rose-800'
                      : 'border-stone-200 text-stone-600'
                  }`}
                >
                  <ArrowUpRight className="w-4 h-4 text-rose-600" />
                  <span>Saída (Despesa)</span>
                </button>
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Categoria</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-medium"
                >
                  {type === 'income' ? (
                    <>
                      <option value="Vendas de Pedidos">Vendas de Pedidos</option>
                      <option value="Eventos & Buffet">Eventos & Buffet</option>
                      <option value="Outras Receitas">Outras Receitas</option>
                    </>
                  ) : (
                    <>
                      <option value="Insumos & Matéria-Prima">Insumos & Matéria-Prima</option>
                      <option value="Embalagens & Caixas">Embalagens & Caixas</option>
                      <option value="Gás, Energia & Água">Gás, Energia & Água</option>
                      <option value="Marketing & Anúncios">Marketing & Anúncios</option>
                      <option value="Equipamentos & Utensílios">Equipamentos & Utensílios</option>
                      <option value="Outras Despesas">Outras Despesas</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Descrição</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Compra de 5 latas de Leite Condensado"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs sm:text-sm focus:outline-hidden focus:border-[#C69255]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Valor (R$)</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 85,00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs sm:text-sm focus:outline-hidden focus:border-[#C69255]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Data</label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs sm:text-sm focus:outline-hidden focus:border-[#C69255]"
                  />
                </div>
              </div>

              <div className="pt-3 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold text-xs sm:text-sm shadow-xs cursor-pointer"
                >
                  Salvar Lançamento
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-stone-100 text-stone-700 font-semibold text-xs cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
