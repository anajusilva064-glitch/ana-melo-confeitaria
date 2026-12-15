'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '@/context/StoreContext';
import {
  FinancialTransaction,
  Order,
  TransactionPaymentMethod,
  TransactionType,
} from '@/types';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  getLocalDateString,
  getOrderFinancialBreakdown,
} from '@/lib/utils';
import { compressImageFile } from '@/lib/image-upload';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Wallet,
  X,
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

const EXPENSE_CATEGORIES = [
  'Insumos & Mercado',
  'Embalagens & Forminhas',
  'Ferramentas & Utensílios',
  'Equipamentos',
  'Gás, Energia & Água',
  'Frete & Combustível',
  'Marketing & Anúncios',
  'Taxas & Impostos',
  'Pró-labore / Retirada',
  'Manutenção',
  'Outras Despesas',
];

const INCOME_CATEGORIES = [
  'Venda Avulsa / Balcão',
  'Encomenda Direta',
  'Eventos & Buffet',
  'Aporte / Capital',
  'Outras Entradas',
];

const PAYMENT_METHOD_OPTIONS: { value: TransactionPaymentMethod; label: string }[] = [
  { value: 'pix', label: 'Pix' },
  { value: 'debit', label: 'Débito' },
  { value: 'credit', label: 'Crédito' },
  { value: 'cash', label: 'Dinheiro' },
  { value: 'boleto', label: 'Boleto' },
  { value: 'transfer', label: 'Transf.' },
];

const PAYMENT_METHOD_LABELS: Record<TransactionPaymentMethod, string> = {
  pix: 'Pix',
  debit: 'Débito',
  credit: 'Crédito',
  cash: 'Dinheiro',
  boleto: 'Boleto',
  transfer: 'Transferência',
};

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

/**
 * Converte valores digitados tanto no padrão BR ("1.250,50", "85,50", "1.500")
 * quanto no padrão com ponto decimal ("85.50", "1250.50") sem multiplicar por 100!
 */
function parseMoneyInput(raw: string): number {
  const cleaned = String(raw || '').replace(/[^\d.,-]/g, '').trim();
  if (!cleaned) return 0;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // O último separador encontrado é o decimal (ex: 1.250,50 vs 1,250.50)
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    const n = parseFloat(normalized);
    return Number.isFinite(n) ? roundMoney(n) : 0;
  }

  if (hasComma) {
    const n = parseFloat(cleaned.replace(',', '.'));
    return Number.isFinite(n) ? roundMoney(n) : 0;
  }

  if (hasDot) {
    // Se tem exatamente 3 dígitos após cada ponto (ex: "1.500" ou "12.000"), é separador de milhar BR
    if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      const n = parseFloat(cleaned.replace(/\./g, ''));
      return Number.isFinite(n) ? roundMoney(n) : 0;
    }
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? roundMoney(n) : 0;
  }

  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? roundMoney(n) : 0;
}

type CashflowRow =
  | {
      kind: 'order';
      id: string;
      sortDate: string;
      order: Order;
      totalExpected: number;
      receivedAmount: number;
      pendingAmount: number;
      validReceived: number;
      validPending: number;
      status: 'paid' | 'partial' | 'pending' | 'cancelled';
      effectiveDate: string;
    }
  | {
      kind: 'transaction';
      id: string;
      sortDate: string;
      transaction: FinancialTransaction;
    };

type PartnerPayoutGroup = {
  key: string;
  label: string;
  paidAt: string;
  orderIds: string[];
  totalAmount: number;
};

export default function AdminFinanceiroPage() {
  const {
    settings,
    updateSettings,
    orders,
    transactions,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    markOrderPaymentStatus,
    markOrderDepositPaid,
    markOrderRemainingPaid,
    settlePartnerOrders,
    syncPartnerSpreadsheet,
    isSyncingPartnerSpreadsheet,
  } = useStore();

  const cashZeroDate = settings.financialCashZeroDate || '2026-12-15';
  const receivableStartDate = settings.financialReceivableStartDate || '2026-11-22';
  const openingBalance = Number(settings.financialOpeningBalance) || 0;

  // Modal Configurar Marco Zero
  const [isMarcoZeroModalOpen, setIsMarcoZeroModalOpen] = useState(false);
  const [mzCashZeroDate, setMzCashZeroDate] = useState(cashZeroDate);
  const [mzReceivableStartDate, setMzReceivableStartDate] = useState(receivableStartDate);
  const [mzOpeningBalance, setMzOpeningBalance] = useState(String(openingBalance).replace('.', ','));

  const [todayStr, setTodayStr] = useState<string>('2026-12-01');
  const [todayYear, setTodayYear] = useState<number>(2026);
  const [todayMonth, setTodayMonth] = useState<number>(11);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedMonth, setSelectedMonth] = useState<number>(11);
  const [scope, setScope] = useState<'month' | 'all'>('month');
  const [activeTab, setActiveTab] = useState<'all' | 'realized' | 'forecast' | 'partner' | 'expenses'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modal de Lançamento Manual (Criar / Editar Entrada ou Saída/Notinha)
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<FinancialTransaction | null>(null);
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txCategory, setTxCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [txDescription, setTxDescription] = useState('');
  const [txSupplier, setTxSupplier] = useState('');
  const [txPaymentMethod, setTxPaymentMethod] = useState<TransactionPaymentMethod>('pix');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState('2026-12-01');
  const [txNotes, setTxNotes] = useState('');
  const [txReceiptUrl, setTxReceiptUrl] = useState<string>('');
  const [isCompressingReceipt, setIsCompressingReceipt] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

  // Visualizador de Foto da Notinha
  const [viewingReceipt, setViewingReceipt] = useState<{ title: string; imageUrl: string } | null>(null);

  // Modal de Saque do Parceiro (seleção livre de encomendas pendentes)
  const [isPayoutModalOpen, setIsPayoutModalOpen] = useState(false);
  const [payoutScopeFilter, setPayoutScopeFilter] = useState<'all_pending' | 'month_pending'>('all_pending');
  const [payoutSearch, setPayoutSearch] = useState('');
  const [selectedPayoutOrderIds, setSelectedPayoutOrderIds] = useState<Set<string>>(new Set());
  const [payoutDate, setPayoutDate] = useState<string>('2026-12-01');
  const [payoutLabel, setPayoutLabel] = useState<string>('');
  const [showPayoutHistory, setShowPayoutHistory] = useState(false);

  useEffect(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const todayLocal = getLocalDateString(now);
    setTodayStr(todayLocal);
    setTodayYear(y);
    setTodayMonth(m);
    setSelectedYear(y);
    setSelectedMonth(m);
    setTxDate(todayLocal);
    setPayoutDate(todayLocal);
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3500);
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
      const parsed = new Date(t.date);
      const localDate = !Number.isNaN(parsed.getTime())
        ? getLocalDateString(parsed)
        : t.date.slice(0, 10);
      // Marco Zero do Caixa: ignora transações anteriores à data de abertura do caixa
      if (localDate < cashZeroDate) return false;
      if (scope === 'all') return true;
      return localDate.startsWith(selectedMonthPrefix);
    });
  }, [transactions, existingOrderIds, scope, selectedMonthPrefix, cashZeroDate]);

  const ordersInScope = useMemo(() => {
    return orders
      .map((order) => {
        const breakdown = getOrderFinancialBreakdown(order);
        const payDate = order.paidAt || breakdown.effectiveDate;
        const validReceived =
          breakdown.status !== 'cancelled' &&
          breakdown.receivedAmount > 0 &&
          payDate >= cashZeroDate &&
          (scope === 'all' || payDate.startsWith(selectedMonthPrefix))
            ? roundMoney(breakdown.receivedAmount)
            : 0;
        const validPending =
          breakdown.status !== 'cancelled' &&
          breakdown.pendingAmount > 0 &&
          breakdown.effectiveDate >= receivableStartDate &&
          (scope === 'all' || breakdown.effectiveDate.startsWith(selectedMonthPrefix))
            ? roundMoney(breakdown.pendingAmount)
            : 0;

        return {
          order,
          breakdown,
          payDate,
          validReceived,
          validPending,
        };
      })
      .filter(({ breakdown, validReceived, validPending }) => {
        if (breakdown.status === 'cancelled') return false;
        // Só entra no escopo se tiver entrada efetiva após Marco Zero OU pendência após corte de recebíveis
        return validReceived > 0 || validPending > 0;
      });
  }, [orders, scope, selectedMonthPrefix, cashZeroDate, receivableStartDate]);

  // Todas as encomendas do parceiro pendentes de saque A PARTIR DO CORTE (ex: 22/11/2026)
  const allPendingPartnerOrders = useMemo(() => {
    return orders
      .filter(
        (o) =>
          o.source === 'partner_excel' &&
          o.orderStatus !== 'cancelled' &&
          o.paymentStatus !== 'paid' &&
          Boolean(o.scheduledDate) &&
          o.scheduledDate >= receivableStartDate
      )
      .sort((a, b) => (a.scheduledDate || '').localeCompare(b.scheduledDate || ''));
  }, [orders, receivableStartDate]);

  const pendingPartnerOrdersInMonth = useMemo(
    () =>
      allPendingPartnerOrders.filter((o) =>
        (o.scheduledDate || '').startsWith(selectedMonthPrefix)
      ),
    [allPendingPartnerOrders, selectedMonthPrefix]
  );

  const partnerPaidInScope = useMemo(() => {
    return roundMoney(
      ordersInScope
        .filter(({ order, validReceived }) => order.source === 'partner_excel' && validReceived > 0)
        .reduce((sum, { validReceived }) => sum + validReceived, 0)
    );
  }, [ordersInScope]);

  const totalPendingPartnerAll = useMemo(
    () => roundMoney(allPendingPartnerOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0)),
    [allPendingPartnerOrders]
  );

  const totalPendingPartnerMonth = useMemo(
    () => roundMoney(pendingPartnerOrdersInMonth.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0)),
    [pendingPartnerOrdersInMonth]
  );

  // Histórico de saques do parceiro (a partir do Marco Zero)
  const partnerPayoutHistory = useMemo<PartnerPayoutGroup[]>(() => {
    const groups = new Map<string, PartnerPayoutGroup>();
    const paidPartnerOrders = orders.filter((o) => {
      if (o.source !== 'partner_excel' || o.orderStatus === 'cancelled' || o.paymentStatus !== 'paid') {
        return false;
      }
      const paidDate = o.paidAt || o.scheduledDate || '';
      return paidDate >= cashZeroDate;
    });

    for (const ord of paidPartnerOrders) {
      const paidDate = ord.paidAt || ord.scheduledDate || todayStr;
      const key = ord.partnerPayoutId || `date-${paidDate}`;
      const existing = groups.get(key);
      if (existing) {
        existing.orderIds.push(ord.id);
        existing.totalAmount = roundMoney(existing.totalAmount + (Number(ord.totalAmount) || 0));
      } else {
        groups.set(key, {
          key,
          label: ord.partnerPayoutLabel || `Saque ${paidDate.split('-').reverse().join('/')}`,
          paidAt: paidDate,
          orderIds: [ord.id],
          totalAmount: roundMoney(Number(ord.totalAmount) || 0),
        });
      }
    }

    return Array.from(groups.values()).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  }, [orders, todayStr, cashZeroDate]);

  // Métricas principais (fonte única de verdade: exatamente igual ao extrato e aos saques)
  const metrics = useMemo(() => {
    let ordersExpected = 0;
    let ordersReceived = 0;
    let ordersPending = 0;
    let pendingOrdersCount = 0;
    let partnerCount = 0;

    for (const { order, validReceived, validPending } of ordersInScope) {
      ordersReceived = roundMoney(ordersReceived + validReceived);
      ordersPending = roundMoney(ordersPending + validPending);
      ordersExpected = roundMoney(ordersExpected + validReceived + validPending);

      if (order.source === 'partner_excel') partnerCount += 1;
      if (validPending > 0) pendingOrdersCount += 1;
    }

    const manualIncome = roundMoney(
      manualTransactionsInScope
        .filter((t) => t.type === 'income')
        .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
    );

    const expensesList = manualTransactionsInScope.filter((t) => t.type === 'expense');
    const totalExpense = roundMoney(
      expensesList.reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
    );

    const effectiveOpeningBalance =
      scope === 'all' || selectedMonthPrefix === cashZeroDate.slice(0, 7) ? openingBalance : 0;

    const forecastedIncome = roundMoney(ordersExpected + manualIncome);
    const realizedIncome = roundMoney(ordersReceived + manualIncome);
    const realizedNetBalance = roundMoney(effectiveOpeningBalance + realizedIncome - totalExpense);
    const projectedNetBalance = roundMoney(effectiveOpeningBalance + forecastedIncome - totalExpense);
    const realizedPercent =
      forecastedIncome > 0 ? Math.min(100, Math.round((realizedIncome / forecastedIncome) * 100)) : 0;

    return {
      forecastedIncome,
      realizedIncome,
      pendingIncome: ordersPending,
      totalExpense,
      expensesCount: expensesList.length,
      realizedNetBalance,
      projectedNetBalance,
      realizedPercent,
      totalOrdersCount: ordersInScope.length,
      pendingOrdersCount,
      partnerCount,
    };
  }, [
    ordersInScope,
    manualTransactionsInScope,
    cashZeroDate,
    openingBalance,
    scope,
    selectedMonthPrefix,
  ]);

  // Resumo de Gastos por Categoria
  const expensesByCategory = useMemo(() => {
    const map = new Map<string, { category: string; total: number; count: number }>();
    for (const t of manualTransactionsInScope) {
      if (t.type !== 'expense') continue;
      const cat = t.category || 'Outras Despesas';
      const cur = map.get(cat);
      if (cur) {
        cur.total = Math.round((cur.total + t.amount) * 100) / 100;
        cur.count += 1;
      } else {
        map.set(cat, { category: cat, total: t.amount, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [manualTransactionsInScope]);

  // Extrato Unificado
  const unifiedRows = useMemo<CashflowRow[]>(() => {
    const rows: CashflowRow[] = [];

    for (const { order, breakdown, validReceived, validPending } of ordersInScope) {
      rows.push({
        kind: 'order',
        id: `ord-row-${order.id}`,
        sortDate: breakdown.effectiveDate || order.createdAt.slice(0, 10),
        order,
        ...breakdown,
        validReceived,
        validPending,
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

    const q = searchQuery.trim().toLowerCase();

    const filtered = rows.filter((row) => {
      if (categoryFilter) {
        if (row.kind !== 'transaction' || row.transaction.category !== categoryFilter) {
          return false;
        }
      }

      if (activeTab === 'realized') {
        if (row.kind === 'order' && row.validReceived <= 0) return false;
        if (row.kind === 'transaction' && row.transaction.type !== 'income') return false;
      } else if (activeTab === 'forecast') {
        if (row.kind !== 'order' || row.validPending <= 0) return false;
      } else if (activeTab === 'partner') {
        if (row.kind !== 'order' || row.order.source !== 'partner_excel') return false;
      } else if (activeTab === 'expenses') {
        if (row.kind !== 'transaction' || row.transaction.type !== 'expense') return false;
      }

      if (q) {
        if (row.kind === 'order') {
          const hay = `${row.order.customerName} ${row.order.orderNumber} ${row.order.partnerPayoutLabel || ''} ${row.order.items
            .map((i) => i.productName)
            .join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        } else {
          const t = row.transaction;
          const hay = `${t.description} ${t.category} ${t.supplier || ''} ${t.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
      }

      return true;
    });

    return filtered.sort((a, b) =>
      activeTab === 'forecast' || activeTab === 'partner'
        ? a.sortDate.localeCompare(b.sortDate)
        : b.sortDate.localeCompare(a.sortDate)
    );
  }, [ordersInScope, manualTransactionsInScope, activeTab, searchQuery, categoryFilter]);

  // Modal de Transação (Criar / Editar)
  const openCreateTxModal = (initialType: TransactionType) => {
    setEditingTx(null);
    setTxType(initialType);
    setTxCategory(initialType === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0]);
    setTxDescription('');
    setTxSupplier('');
    setTxPaymentMethod('pix');
    setTxAmount('');
    setTxDate(todayStr);
    setTxNotes('');
    setTxReceiptUrl('');
    setIsTxModalOpen(true);
  };

  const openEditTxModal = (t: FinancialTransaction) => {
    setEditingTx(t);
    setTxType(t.type);
    setTxCategory(t.category);
    setTxDescription(t.description);
    setTxSupplier(t.supplier || '');
    setTxPaymentMethod(t.paymentMethod || 'pix');
    setTxAmount(String(t.amount).replace('.', ','));
    const parsed = new Date(t.date);
    setTxDate(!Number.isNaN(parsed.getTime()) ? getLocalDateString(parsed) : t.date.slice(0, 10));
    setTxNotes(t.notes || '');
    setTxReceiptUrl(t.receiptImageUrl || '');
    setIsTxModalOpen(true);
  };

  const handleUploadReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressingReceipt(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 900,
        maxHeight: 1200,
        quality: 0.72,
      });
      setTxReceiptUrl(compressed);
    } catch {
      showToast('Não foi possível processar a imagem da notinha.');
    } finally {
      setIsCompressingReceipt(false);
      e.target.value = '';
    }
  };

  const saveTransaction = (keepOpenForNext: boolean) => {
    const numericAmount = parseMoneyInput(txAmount);
    if (!txDescription.trim() || numericAmount <= 0) {
      showToast('Preencha a descrição e um valor maior que zero.');
      return;
    }

    const isoDate = txDate ? new Date(`${txDate}T12:00:00`).toISOString() : new Date().toISOString();
    const payload: Omit<FinancialTransaction, 'id'> = {
      type: txType,
      category: txCategory,
      description: txDescription.trim(),
      amount: Math.round(numericAmount * 100) / 100,
      date: isoDate,
      supplier: txSupplier.trim() || undefined,
      paymentMethod: txPaymentMethod,
      notes: txNotes.trim() || undefined,
      receiptImageUrl: txReceiptUrl || undefined,
    };

    if (editingTx) {
      updateTransaction(editingTx.id, payload);
      setIsTxModalOpen(false);
      setEditingTx(null);
      showToast('Lançamento atualizado!');
      return;
    }

    addTransaction(payload);

    if (keepOpenForNext) {
      setTxDescription('');
      setTxAmount('');
      setTxNotes('');
      setTxReceiptUrl('');
      showToast('Notinha salva! Pode lançar a próxima.');
    } else {
      setIsTxModalOpen(false);
      showToast(txType === 'expense' ? 'Notinha / saída registrada!' : 'Entrada registrada!');
    }
  };

  // Modal de Saque do Parceiro
  const openPayoutModal = () => {
    setPayoutScopeFilter('all_pending');
    setPayoutSearch('');
    setPayoutDate(todayStr);
    setPayoutLabel(`Saque ${todayStr.split('-').reverse().join('/')}`);
    // Pré-seleciona automaticamente encomendas entregues / até hoje para facilitar
    const deliveredOrPastIds = allPendingPartnerOrders
      .filter((o) => o.orderStatus === 'finished' || (o.scheduledDate && o.scheduledDate <= todayStr))
      .map((o) => o.id);
    setSelectedPayoutOrderIds(new Set(deliveredOrPastIds));
    setIsPayoutModalOpen(true);
  };

  const visiblePayoutCandidates = useMemo(() => {
    const base =
      payoutScopeFilter === 'month_pending' ? pendingPartnerOrdersInMonth : allPendingPartnerOrders;
    const q = payoutSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((o) => {
      const hay = `${o.customerName} ${o.scheduledDate} ${o.items.map((i) => i.productName).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [payoutScopeFilter, pendingPartnerOrdersInMonth, allPendingPartnerOrders, payoutSearch]);

  const togglePayoutOrder = (orderId: string) => {
    setSelectedPayoutOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const selectedPayoutTotal = useMemo(() => {
    let sum = 0;
    for (const o of allPendingPartnerOrders) {
      if (selectedPayoutOrderIds.has(o.id)) {
        sum += Number(o.totalAmount) || 0;
      }
    }
    return Math.round(sum * 100) / 100;
  }, [allPendingPartnerOrders, selectedPayoutOrderIds]);

  const handleConfirmPartnerPayout = () => {
    const ids = Array.from(selectedPayoutOrderIds);
    if (ids.length === 0) {
      showToast('Selecione pelo menos uma encomenda para incluir neste saque.');
      return;
    }
    const label = payoutLabel.trim() || `Saque ${payoutDate.split('-').reverse().join('/')}`;
    const affected = settlePartnerOrders(ids, {
      paid: true,
      paidAt: payoutDate || todayStr,
      payoutId: `saque-${Date.now()}`,
      payoutLabel: label,
    });
    setIsPayoutModalOpen(false);
    setSelectedPayoutOrderIds(new Set());
    showToast(`Saque registrado! ${affected} encomenda(s) quitadas (${formatCurrency(selectedPayoutTotal)}).`);
  };

  const handleUndoPayoutGroup = (group: PartnerPayoutGroup) => {
    if (
      !confirm(
        `Desfazer "${group.label}" (${group.orderIds.length} encomenda(s) · ${formatCurrency(
          group.totalAmount
        )})? Elas voltarão para pendentes de saque.`
      )
    ) {
      return;
    }
    const affected = settlePartnerOrders(group.orderIds, { paid: false });
    if (affected > 0) {
      showToast(`${affected} encomenda(s) voltaram para pendentes de saque.`);
    }
  };

  // Exportar CSV compatível com Excel PT-BR
  const handleExportCsv = () => {
    const sep = ';';
    const escapeCsv = (val: string | number | undefined) => {
      const str = String(val ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
      return `"${str}"`;
    };

    const header = [
      'Data',
      'Tipo',
      'Origem / Categoria',
      'Descrição / Itens',
      'Cliente / Fornecedor',
      'Forma Pagamento',
      'Status',
      'Valor Previsto (R$)',
      'Valor Realizado (R$)',
    ];

    const lines = [header.map(escapeCsv).join(sep)];

    for (const row of unifiedRows) {
      if (row.kind === 'order') {
        const o = row.order;
        const origin =
          o.source === 'partner_excel'
            ? o.partnerPayoutLabel || 'Parceiro'
            : o.source === 'direct_whatsapp'
            ? 'Contato Direto'
            : o.source === 'referral'
            ? 'Indicação'
            : 'Loja Online';
        const statusStr =
          row.status === 'paid' ? 'Pago' : row.status === 'partial' ? 'Sinal 50%' : 'A Receber';
        lines.push(
          [
            formatDate(row.effectiveDate),
            'Entrada (Pedido)',
            origin,
            o.items.map((i) => `${i.quantity}x ${i.productName}`).join(', '),
            o.customerName,
            o.paymentMethod || '',
            statusStr,
            (row.validReceived + row.validPending).toFixed(2).replace('.', ','),
            row.validReceived.toFixed(2).replace('.', ','),
          ]
            .map(escapeCsv)
            .join(sep)
        );
      } else {
        const t = row.transaction;
        const signed = t.type === 'expense' ? -t.amount : t.amount;
        lines.push(
          [
            formatDate(row.sortDate),
            t.type === 'expense' ? 'Saída / Notinha' : 'Entrada Manual',
            t.category,
            t.description + (t.notes ? ` (${t.notes})` : ''),
            t.supplier || '',
            t.paymentMethod ? PAYMENT_METHOD_LABELS[t.paymentMethod] : '',
            'Confirmado',
            signed.toFixed(2).replace('.', ','),
            signed.toFixed(2).replace('.', ','),
          ]
            .map(escapeCsv)
            .join(sep)
        );
      }
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `financeiro-ana-melo-${scope === 'all' ? 'geral' : selectedMonthPrefix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Planilha CSV exportada com sucesso!');
  };

  return (
    <div className="space-y-6">
      {toastMsg && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 max-w-sm px-4 py-3 rounded-2xl bg-[#241208] text-[#FAF7F2] border border-white/10 shadow-xl text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#DDA96D] shrink-0" />
          <span>{toastMsg}</span>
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

          <button
            type="button"
            onClick={() => {
              setMzCashZeroDate(cashZeroDate);
              setMzReceivableStartDate(receivableStartDate);
              setMzOpeningBalance(String(openingBalance).replace('.', ','));
              setIsMarcoZeroModalOpen(true);
            }}
            className="px-3 py-1.5 rounded-full text-[11px] font-medium text-[#7A5A3E] hover:text-[#241208] bg-[#FAF2E6] hover:bg-[#F2E3CE] border border-[#EED9BD] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            title="Configurar data do Marco Zero do caixa e início dos recebíveis"
          >
            <SlidersHorizontal className="w-3 h-3 text-[#B57D40]" />
            <span>
              Marco Zero: {formatDate(cashZeroDate).slice(0, 5)} · Pendentes ≥{' '}
              {formatDate(receivableStartDate).slice(0, 5)}
            </span>
          </button>
        </div>

        {/* Botões Rápidos: Saída/Notinha, Entrada, Exportar CSV, Sincronizar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCreateTxModal('expense')}
            className="px-4 py-2 rounded-full bg-rose-700 hover:bg-rose-800 text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-[0_4px_12px_rgba(190,18,60,0.2)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Registrar Notinha / Saída</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateTxModal('income')}
            className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <ArrowDownLeft className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>Registrar Entrada</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            title="Baixar planilha Excel (CSV)"
            className="px-3.5 py-2 rounded-full bg-white hover:bg-[#FAF7F2] text-[#241208] border border-[#2E1609]/[0.1] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#9B6B36]" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            type="button"
            onClick={() => syncPartnerSpreadsheet()}
            disabled={isSyncingPartnerSpreadsheet}
            title="Atualizar planilha do parceiro"
            className="p-2 rounded-full bg-white hover:bg-[#FAF7F2] text-[#241208] border border-[#2E1609]/[0.1] transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#8A6D53] ${isSyncingPartnerSpreadsheet ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Entrou no caixa</span>
            <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
              {metrics.realizedPercent}%
            </span>
          </div>
          <span className="text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-emerald-700 tabular-nums block">
            {formatCurrency(metrics.realizedIncome)}
          </span>
          <div className="w-full h-1.5 rounded-full bg-[#EFE8DF] overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all duration-300"
              style={{ width: `${metrics.realizedPercent}%` }}
            />
          </div>
          <span className="text-[11px] text-[#8E7765] block tabular-nums">
            Previsto: {formatCurrency(metrics.forecastedIncome)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('expenses');
            setCategoryFilter(null);
          }}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover space-y-2 cursor-pointer"
        >
          <span className="text-xs font-medium text-[#7A6353] block">Saídas & Notinhas</span>
          <span className="text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-rose-700 tabular-nums block">
            {formatCurrency(metrics.totalExpense)}
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            {metrics.expensesCount === 0
              ? 'Nenhuma despesa lançada'
              : `${metrics.expensesCount} lançamento(s) de saída`}
          </span>
        </button>

        <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-2">
          <span className="text-xs font-medium text-[#7A6353] block">Lucro / Saldo real</span>
          <span
            className={`text-xl sm:text-2xl font-semibold tracking-[-0.03em] tabular-nums block ${
              metrics.realizedNetBalance >= 0 ? 'text-[#241208]' : 'text-rose-700'
            }`}
          >
            {formatCurrency(metrics.realizedNetBalance)}
          </span>
          <span className="text-[11px] text-[#8E7765] block tabular-nums">
            Projetado: {formatCurrency(metrics.projectedNetBalance)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('forecast');
            setCategoryFilter(null);
          }}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover space-y-2 cursor-pointer"
        >
          <span className="text-xs font-medium text-[#7A6353] block">A receber</span>
          <span className="text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-amber-700 tabular-nums block">
            {formatCurrency(metrics.pendingIncome)}
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            {metrics.pendingOrdersCount > 0
              ? `${metrics.pendingOrdersCount} encomenda(s) em aberto`
              : 'Tudo recebido'}
          </span>
        </button>
      </div>

      {/* SAQUES DO PARCEIRO (SOB DEMANDA — SELECIONANDO ENCOMENDAS) */}
      {(allPendingPartnerOrders.length > 0 || partnerPayoutHistory.length > 0) && (
        <div className="p-5 rounded-[24px] apple-card space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] flex items-center justify-center text-[#A66F33] shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208]">
                    Saques do Parceiro
                  </h2>
                  {allPendingPartnerOrders.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold tabular-nums">
                      {allPendingPartnerOrders.length} pendente(s) desde {formatDate(receivableStartDate)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#7A6353] tabular-nums">
                  {allPendingPartnerOrders.length > 0 ? (
                    <>
                      Disponível para saque:{' '}
                      <strong className="text-[#241208]">{formatCurrency(totalPendingPartnerAll)}</strong>
                      {scope === 'month' && totalPendingPartnerMonth !== totalPendingPartnerAll && (
                        <span>
                          {' '}
                          ({formatCurrency(totalPendingPartnerMonth)} em {MONTH_NAMES[selectedMonth]})
                        </span>
                      )}
                      {partnerPaidInScope > 0 && (
                        <span> • Já sacado: {formatCurrency(partnerPaidInScope)}</span>
                      )}
                    </>
                  ) : (
                    <>
                      Todas as encomendas do parceiro estão quitadas! Já sacado no período:{' '}
                      <strong className="text-emerald-700">{formatCurrency(partnerPaidInScope)}</strong>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {partnerPayoutHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPayoutHistory((v) => !v)}
                  className="px-3.5 py-2 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-xs font-medium text-[#5E4A3B] cursor-pointer whitespace-nowrap"
                >
                  {showPayoutHistory
                    ? 'Ocultar histórico'
                    : `Histórico de saques (${partnerPayoutHistory.length})`}
                </button>
              )}

              <button
                type="button"
                disabled={allPendingPartnerOrders.length === 0}
                onClick={openPayoutModal}
                className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-[0_4px_12px_rgba(36,18,8,0.18)] transition-all cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Wallet className="w-3.5 h-3.5 text-[#DDA96D]" />
                <span>Solicitar / Registrar Saque</span>
              </button>
            </div>
          </div>

          {/* Gaveta de Histórico de Saques Recebidos */}
          {showPayoutHistory && partnerPayoutHistory.length > 0 && (
            <div className="pt-3 border-t border-[#2E1609]/[0.07] space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9A8472] block">
                Saques registrados
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {partnerPayoutHistory.slice(0, 8).map((group) => (
                  <div
                    key={group.key}
                    className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#241208] truncate">
                        {group.label}
                      </div>
                      <div className="text-[11px] text-[#7A6353] tabular-nums">
                        {formatDate(group.paidAt)} • {group.orderIds.length} encomenda(s) •{' '}
                        <strong className="text-emerald-700">{formatCurrency(group.totalAmount)}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUndoPayoutGroup(group)}
                      className="px-2.5 py-1 rounded-full bg-white hover:bg-rose-50 border border-[#2E1609]/[0.09] text-[11px] font-medium text-[#6A5545] hover:text-rose-700 shrink-0 cursor-pointer"
                    >
                      Desfazer
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* RESUMO INTELIGENTE: PARA ONDE FOI O DINHEIRO (POR CATEGORIA) */}
      {expensesByCategory.length > 0 && (
        <div className="p-5 rounded-[24px] apple-card space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208]">
                Onde o dinheiro foi gasto
              </h2>
              <p className="text-[11px] text-[#7A6353]">
                Toque em uma categoria para filtrar as notinhas no extrato abaixo.
              </p>
            </div>
            {categoryFilter && (
              <button
                type="button"
                onClick={() => setCategoryFilter(null)}
                className="px-3 py-1 rounded-full bg-[#241208] text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Filtro: {categoryFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {expensesByCategory.map((item) => {
              const pct =
                metrics.totalExpense > 0
                  ? Math.max(2, Math.round((item.total / metrics.totalExpense) * 100))
                  : 0;
              const isSelected = categoryFilter === item.category;
              return (
                <button
                  key={item.category}
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      setCategoryFilter(null);
                    } else {
                      setCategoryFilter(item.category);
                      setActiveTab('expenses');
                    }
                  }}
                  className={`text-left p-3.5 rounded-2xl border transition-all space-y-2 cursor-pointer ${
                    isSelected
                      ? 'bg-[#FFFBF4] border-[#C69255] ring-1 ring-[#C69255]/30'
                      : 'bg-[#FAF7F2] border-[#2E1609]/[0.07] hover:border-[#C69255]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#241208] truncate">
                      {item.category}
                    </span>
                    <span className="text-xs font-semibold text-rose-700 tabular-nums shrink-0">
                      {formatCurrency(item.total)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#EAE0D5] overflow-hidden">
                    <div
                      className="h-full bg-rose-600/80 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#8E7765] tabular-nums">
                    <span>{item.count} notinha(s)</span>
                    <span>{pct}% das saídas</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* EXTRATO UNIFICADO */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2E1609]/[0.06] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208] shrink-0">
                Extrato ({unifiedRows.length})
              </span>
              {categoryFilter && (
                <button
                  type="button"
                  onClick={() => setCategoryFilter(null)}
                  className="px-2.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{categoryFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="overflow-x-auto scrollbar-none max-w-full">
              <div className="inline-flex items-center gap-0.5 bg-[#F3EDE4] p-0.5 rounded-full">
                {(
                  [
                    { id: 'all', label: 'Tudo' },
                    { id: 'realized', label: 'Entrou' },
                    { id: 'forecast', label: `A receber (${metrics.pendingOrdersCount})` },
                    { id: 'partner', label: `Parceiro (${metrics.partnerCount})` },
                    { id: 'expenses', label: `Saídas (${metrics.expensesCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id !== 'expenses') setCategoryFilter(null);
                    }}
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

          {/* Busca rápida no extrato */}
          <div className="relative max-w-md">
            <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar por cliente, notinha, loja/fornecedor, ferramenta..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 rounded-full apple-input text-xs text-[#241208]"
            />
          </div>
        </div>

        {unifiedRows.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#8E7765]">
            Nenhum lançamento encontrado neste filtro.
          </div>
        ) : (
          <div className="divide-y divide-[#2E1609]/[0.06]">
            {unifiedRows.map((row) => {
              if (row.kind === 'order') {
                const { order, receivedAmount, pendingAmount, status, effectiveDate } = row;
                const isPartner = order.source === 'partner_excel';
                const isDirect = order.source === 'direct_whatsapp';
                const isReferral = order.source === 'referral';

                const dotColor =
                  status === 'paid'
                    ? 'bg-emerald-500'
                    : status === 'partial'
                    ? 'bg-amber-500'
                    : 'bg-stone-300';

                return (
                  <div
                    key={row.id}
                    className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF7F2]/70 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${dotColor}`} />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-[#241208]">
                            {order.customerName}
                          </span>
                          <span className="text-[11px] text-[#8E7765]">
                            {isPartner
                              ? status === 'paid'
                                ? `Parceiro · ${order.partnerPayoutLabel || 'Sacado'}`
                                : 'Parceiro · A sacar'
                              : isReferral
                              ? 'Indicação'
                              : isDirect
                              ? 'Contato Direto'
                              : 'Loja Online'}
                          </span>
                          {status === 'partial' && (
                            <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">
                              Sinal 50% ({formatCurrency(receivedAmount)})
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#7A6353] truncate">
                          {formatDate(effectiveDate)} ·{' '}
                          {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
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
                              : 'text-[#5A4435]'
                          }`}
                        >
                          {order.totalAmount > 0 ? `+ ${formatCurrency(order.totalAmount)}` : 'Valor a confirmar'}
                        </span>
                        {status === 'partial' && (
                          <span className="text-[10px] text-[#8E7765] tabular-nums">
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
                              className="px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-stone-100 text-emerald-700 hover:text-stone-600 text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Sacado</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => markOrderPaymentStatus(order.id, 'paid')}
                              className="px-2.5 py-1 rounded-full bg-white hover:bg-[#241208] text-[#241208] hover:text-white border border-[#2E1609]/[0.12] text-[11px] font-medium transition-colors cursor-pointer"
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
                                  className="px-2.5 py-1 rounded-full bg-white hover:bg-amber-50 text-[#5A4435] hover:text-amber-800 border border-[#2E1609]/[0.1] text-[11px] font-medium transition-colors cursor-pointer"
                                >
                                  Sinal 50%
                                </button>
                                <button
                                  type="button"
                                  onClick={() => markOrderPaymentStatus(order.id, 'paid')}
                                  className="px-2.5 py-1 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-medium transition-colors cursor-pointer"
                                >
                                  Pago
                                </button>
                              </>
                            )}

                            {status === 'partial' && (
                              <button
                                type="button"
                                onClick={() => markOrderRemainingPaid(order.id, true)}
                                className="px-2.5 py-1 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                Quitar
                              </button>
                            )}

                            {status === 'paid' && (
                              <button
                                type="button"
                                onClick={() => markOrderPaymentStatus(order.id, 'pending')}
                                className="px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-stone-100 text-emerald-700 hover:text-stone-600 text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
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
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF7F2]/70 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                        t.type === 'income' ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-semibold text-[#241208]">
                          {t.description}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF6F0] border border-[#2E1609]/[0.07] text-[10px] font-medium text-[#6A5545]">
                          {t.category}
                        </span>
                        {t.paymentMethod && (
                          <span className="px-2 py-0.5 rounded-full bg-white border border-[#2E1609]/[0.07] text-[10px] font-medium text-[#8E7765]">
                            {PAYMENT_METHOD_LABELS[t.paymentMethod]}
                          </span>
                        )}
                        {t.receiptImageUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setViewingReceipt({ title: t.description, imageUrl: t.receiptImageUrl! })
                            }
                            className="px-2 py-0.5 rounded-full bg-[#FAF2E6] hover:bg-[#F2E3CE] border border-[#EED9BD] text-[10px] font-semibold text-[#9B6B36] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-2.5 h-2.5" />
                            <span>Ver notinha</span>
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-[#8E7765] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{formatDateTime(t.date)}</span>
                        {t.supplier && (
                          <>
                            <span>•</span>
                            <span className="font-medium text-[#5A4435]">{t.supplier}</span>
                          </>
                        )}
                        {t.notes && (
                          <>
                            <span>•</span>
                            <span className="truncate max-w-xs">{t.notes}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-5 sm:pl-0">
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        t.type === 'income' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {t.type === 'income' ? '+' : '-'} {formatCurrency(t.amount)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditTxModal(t)}
                        className="p-1.5 text-[#8E7765] hover:text-[#241208] rounded-full hover:bg-[#F3EDE4] cursor-pointer"
                        title="Editar lançamento"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Excluir "${t.description}"?`)) {
                            deleteTransaction(t.id);
                            showToast('Lançamento excluído.');
                          }
                        }}
                        className="p-1.5 text-[#B59F8B] hover:text-rose-600 rounded-full hover:bg-rose-50 cursor-pointer"
                        title="Excluir"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ======================= MODAL: SOLICITAR / REGISTRAR SAQUE DO PARCEIRO ======================= */}
      {isPayoutModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-2xl bg-white rounded-[28px] shadow-2xl border border-[#2E1609]/[0.08] overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-base font-semibold text-[#241208]">
                  Solicitar / Registrar Saque do Parceiro
                </h2>
                <p className="text-xs text-[#7A6353]">
                  Marque exatamente quais encomendas pendentes entraram neste saque.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPayoutModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Controles de Filtro e Seleção Rápida */}
            <div className="px-6 py-3.5 border-b border-[#2E1609]/[0.06] space-y-2.5 bg-white shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center bg-[#F3EDE4] p-0.5 rounded-full text-xs">
                  <button
                    type="button"
                    onClick={() => setPayoutScopeFilter('all_pending')}
                    className={`px-3 py-1 rounded-full font-medium cursor-pointer ${
                      payoutScopeFilter === 'all_pending'
                        ? 'bg-white text-[#241208] shadow-2xs'
                        : 'text-[#7A6353]'
                    }`}
                  >
                    Todas em aberto ({allPendingPartnerOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayoutScopeFilter('month_pending')}
                    className={`px-3 py-1 rounded-full font-medium cursor-pointer ${
                      payoutScopeFilter === 'month_pending'
                        ? 'bg-white text-[#241208] shadow-2xs'
                        : 'text-[#7A6353]'
                    }`}
                  >
                    Só {MONTH_NAMES[selectedMonth]} ({pendingPartnerOrdersInMonth.length})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const ids = visiblePayoutCandidates
                        .filter((o) => o.orderStatus === 'finished' || (o.scheduledDate && o.scheduledDate <= todayStr))
                        .map((o) => o.id);
                      setSelectedPayoutOrderIds(new Set(ids));
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#FAF2E6] hover:bg-[#F2E3CE] border border-[#EED9BD] text-[#9B6B36] font-semibold cursor-pointer"
                  >
                    Entregues / até hoje
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPayoutOrderIds(new Set(visiblePayoutCandidates.map((o) => o.id)))
                    }
                    className="px-2.5 py-1 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.09] text-[#5A4435] font-medium cursor-pointer"
                  >
                    Marcar todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPayoutOrderIds(new Set())}
                    className="px-2.5 py-1 rounded-full bg-white hover:bg-stone-100 border border-[#2E1609]/[0.09] text-[#8E7765] font-medium cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filtrar encomenda pendente por nome ou data..."
                  value={payoutSearch}
                  onChange={(e) => setPayoutSearch(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2 rounded-full apple-input text-xs text-[#241208]"
                />
              </div>
            </div>

            {/* Lista de Encomendas Pendentes */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#2E1609]/[0.06] px-3 py-2">
              {visiblePayoutCandidates.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#8E7765]">
                  Nenhuma encomenda pendente do parceiro neste filtro.
                </div>
              ) : (
                visiblePayoutCandidates.map((ord) => {
                  const checked = selectedPayoutOrderIds.has(ord.id);
                  const isDone = ord.orderStatus === 'finished' || (ord.scheduledDate && ord.scheduledDate <= todayStr);
                  return (
                    <label
                      key={ord.id}
                      className={`px-3 py-3 rounded-2xl flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        checked ? 'bg-[#FFFBF4]' : 'hover:bg-[#FAF7F2]'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePayoutOrder(ord.id)}
                          className="mt-1 w-4 h-4 rounded accent-[#241208] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-[#9B6B36] tabular-nums">
                              {ord.scheduledDate ? formatDate(ord.scheduledDate) : 'Sem data'}
                            </span>
                            <span className="text-xs sm:text-sm font-semibold text-[#241208] truncate">
                              {ord.customerName}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                isDone
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                                  : 'bg-stone-100 text-stone-600'
                              }`}
                            >
                              {ord.orderStatus === 'finished'
                                ? 'Feito'
                                : isDone
                                ? 'Data passada'
                                : 'Futura'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#7A6353] truncate mt-0.5">
                            {ord.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                          </div>
                        </div>
                      </div>

                      <span className="text-xs sm:text-sm font-semibold text-[#241208] tabular-nums shrink-0">
                        {formatCurrency(ord.totalAmount)}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            {/* Rodapé do Saque */}
            <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#2E1609]/[0.08] space-y-3 shrink-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1">Data do saque</label>
                  <input
                    type="date"
                    value={payoutDate}
                    onChange={(e) => setPayoutDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl apple-input"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1">
                    Identificação do saque (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Saque Pix 15/12"
                    value={payoutLabel}
                    onChange={(e) => setPayoutLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl apple-input"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div>
                  <span className="text-[11px] text-[#7A6353] block">
                    {selectedPayoutOrderIds.size} encomenda(s) selecionada(s)
                  </span>
                  <span className="text-lg font-semibold text-emerald-700 tabular-nums">
                    Total do saque: {formatCurrency(selectedPayoutTotal)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPayoutModalOpen(false)}
                    className="px-4 py-2.5 rounded-full bg-white border border-[#2E1609]/[0.1] text-[#5E4A3B] text-xs font-medium cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={selectedPayoutOrderIds.size === 0}
                    onClick={handleConfirmPartnerPayout}
                    className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-45 text-white text-xs font-semibold cursor-pointer tabular-nums"
                  >
                    Confirmar Saque ({formatCurrency(selectedPayoutTotal)})
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODAL: REGISTRAR / EDITAR NOTINHA, SAÍDA OU ENTRADA ======================= */}
      {isTxModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-white rounded-[28px] shadow-2xl border border-[#2E1609]/[0.08] overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between shrink-0">
              <h3 className="text-base font-semibold text-[#241208]">
                {editingTx
                  ? 'Editar lançamento'
                  : txType === 'expense'
                  ? 'Registrar Notinha / Saída'
                  : 'Registrar Entrada'}
              </h3>
              <button
                type="button"
                onClick={() => setIsTxModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveTransaction(false);
              }}
              className="p-6 overflow-y-auto space-y-4 text-xs"
            >
              {/* Switch Saída vs Entrada */}
              <div className="grid grid-cols-2 gap-1.5 bg-[#F3EDE4] p-1 rounded-full">
                <button
                  type="button"
                  onClick={() => {
                    setTxType('expense');
                    if (!EXPENSE_CATEGORIES.includes(txCategory)) setTxCategory(EXPENSE_CATEGORIES[0]);
                  }}
                  className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                    txType === 'expense' ? 'bg-white text-rose-700 shadow-2xs' : 'text-[#7A6353]'
                  }`}
                >
                  Saída / Notinha
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxType('income');
                    if (!INCOME_CATEGORIES.includes(txCategory)) setTxCategory(INCOME_CATEGORIES[0]);
                  }}
                  className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                    txType === 'income' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-[#7A6353]'
                  }`}
                >
                  Entrada
                </button>
              </div>

              {/* Valor + Data (os campos mais rápidos no topo!) */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Valor (R$) *</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    autoFocus
                    placeholder="Ex: 145,90"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-base font-semibold text-[#241208] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  />
                </div>
              </div>

              {/* Descrição */}
              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  O que foi comprado / recebido? *
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    txType === 'expense'
                      ? 'Ex: 12 leite condensado, espátula inox, caixas de doces...'
                      : 'Ex: Venda balcão 2 caixas brigadeiro'
                  }
                  value={txDescription}
                  onChange={(e) => setTxDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                />
              </div>

              {/* Chips rápidos de Categoria */}
              <div className="space-y-1.5">
                <label className="block font-semibold text-[#241208]">Categoria *</label>
                <div className="flex flex-wrap gap-1.5">
                  {(txType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTxCategory(cat)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                        txCategory === cat
                          ? 'bg-[#241208] text-white border-[#241208]'
                          : 'bg-[#FAF7F2] text-[#5A4435] border-[#2E1609]/[0.09] hover:border-[#C69255]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fornecedor / Loja + Forma de Pagamento */}
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    {txType === 'expense'
                      ? 'Loja / Fornecedor (opcional)'
                      : 'Pagador / Origem (opcional)'}
                  </label>
                  <input
                    type="text"
                    placeholder={
                      txType === 'expense'
                        ? 'Ex: Atacadão, Shopee, Mercado Livre, Casa das Embalagens'
                        : 'Ex: Cliente balcão, Feira...'
                    }
                    value={txSupplier}
                    onChange={(e) => setTxSupplier(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl apple-input text-xs text-[#241208]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-[#241208]">Forma de pagamento</label>
                  <div className="flex flex-wrap gap-1.5">
                    {PAYMENT_METHOD_OPTIONS.map((pm) => (
                      <button
                        key={pm.value}
                        type="button"
                        onClick={() => setTxPaymentMethod(pm.value)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                          txPaymentMethod === pm.value
                            ? 'bg-[#241208] text-white border-[#241208]'
                            : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:bg-[#FAF7F2]'
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Foto da Notinha / Cupom Fiscal (opcional) */}
              <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#241208] block">
                      Foto da notinha / comprovante (opcional)
                    </span>
                    <span className="text-[11px] text-[#7A6353]">
                      Tire foto direto do celular ou anexe o print para guardar na nuvem.
                    </span>
                  </div>
                  <input
                    ref={receiptInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleUploadReceipt(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isCompressingReceipt}
                    onClick={() => receiptInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-[#241208] text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#9B6B36]" />
                    <span>{isCompressingReceipt ? 'Anexando...' : txReceiptUrl ? 'Trocar foto' : 'Anexar foto'}</span>
                  </button>
                </div>

                {txReceiptUrl && (
                  <div className="relative w-28 h-28 rounded-xl overflow-hidden bg-white ring-1 ring-[#2E1609]/[0.1]">
                    <img src={txReceiptUrl} alt="Notinha anexada" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setTxReceiptUrl('')}
                      title="Remover foto"
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              {/* Observações */}
              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Observação / Nº da nota (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Parcelado em 2x no cartão, NF 1234..."
                  value={txNotes}
                  onChange={(e) => setTxNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl apple-input text-xs text-[#241208]"
                />
              </div>

              {/* Ações */}
              <div className="pt-2 border-t border-[#2E1609]/[0.07] flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsTxModalOpen(false)}
                  className="px-4 py-2.5 rounded-full bg-[#F3EDE4] text-[#5A4435] font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                {!editingTx && (
                  <button
                    type="button"
                    onClick={() => saveTransaction(true)}
                    className="px-4 py-2.5 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.14] text-[#241208] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Salvar e lançar outra</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-semibold cursor-pointer"
                >
                  {editingTx ? 'Salvar alterações' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: CONFIGURAR MARCO ZERO ======================= */}
      {isMarcoZeroModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-[26px] shadow-2xl border border-[#2E1609]/[0.08] overflow-hidden">
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">Marco Zero Financeiro</h3>
                <p className="text-[11px] text-[#7A6353]">
                  Define a partir de quando o caixa e as pendências passam a valer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsMarcoZeroModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsedOpening = parseMoneyInput(mzOpeningBalance);
                updateSettings({
                  financialCashZeroDate: mzCashZeroDate || '2026-12-15',
                  financialReceivableStartDate: mzReceivableStartDate || '2026-11-22',
                  financialOpeningBalance: parsedOpening,
                });
                setIsMarcoZeroModalOpen(false);
                showToast('Marco Zero salvo e sincronizado na nuvem!');
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Data do Marco Zero do Caixa *
                </label>
                <input
                  type="date"
                  required
                  value={mzCashZeroDate}
                  onChange={(e) => setMzCashZeroDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                />
                <span className="text-[11px] text-[#7A6353] mt-1 block">
                  Pagamentos e gastos anteriores a esta data ficam fora do saldo atual (conta começa zerada aqui).
                </span>
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Saldo inicial da conta nesta data (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={mzOpeningBalance}
                  onChange={(e) => setMzOpeningBalance(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input font-semibold tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Encomendas pendentes / saques a partir de *
                </label>
                <input
                  type="date"
                  required
                  value={mzReceivableStartDate}
                  onChange={(e) => setMzReceivableStartDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                />
                <span className="text-[11px] text-[#7A6353] mt-1 block">
                  Encomendas anteriores a esta data (ex: início do ano) não aparecem mais como pendentes de saque.
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                <button
                  type="button"
                  onClick={() => setIsMarcoZeroModalOpen(false)}
                  className="px-4 py-2 rounded-full bg-[#F3EDE4] text-[#5A4435] font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-semibold cursor-pointer"
                >
                  Salvar Marco Zero
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= LIGHTBOX: FOTO DA NOTINHA ======================= */}
      {viewingReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setViewingReceipt(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-white rounded-[24px] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-semibold text-[#241208] truncate">
                Notinha · {viewingReceipt.title}
              </span>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] flex items-center justify-center text-[#5A4435] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-[#1A0D06] flex items-center justify-center max-h-[80vh]">
              <img
                src={viewingReceipt.imageUrl}
                alt={viewingReceipt.title}
                className="max-h-[75vh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
