'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '@/context/StoreContext';
import {
  FinancialTransaction,
  Ingredient,
  InvestmentGoal,
  Order,
  TransactionPaymentMethod,
  TransactionStockItem,
  TransactionType,
} from '@/types';
import {
  addMonthsToYmd,
  calculateCreditCardFirstDueDate,
  extractLocalDateYmd,
  formatCurrency,
  formatDate,
  formatDateTime,
  getLocalDateString,
  getOrderFinancialBreakdown,
  getTransactionCashDate,
  isPendingTransaction,
  splitInstallmentAmounts,
} from '@/lib/utils';
import { compressImageFile } from '@/lib/image-upload';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { ReceiptScanResult } from '@/lib/receipt-scanner';
import ConfirmDialog from '@/components/ConfirmDialog';
import FinancialPlanningView from '@/components/FinancialPlanningView';
import ReceiptReviewModal, { ReceiptReviewConfirmPayload } from '@/components/ReceiptReviewModal';
import { AnimatePresence, motion } from 'motion/react';
import {
  APPLE_SPRING,
  AnimatedCheckmark,
  RollingCurrency,
  SlidingTabs,
} from '@/components/ui/MotionPrimitives';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  Download,
  FileText,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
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
  'Reserva de Emergência',
  'Fundo de Investimentos',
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

type FutureInvoiceGroup = {
  monthKey: string; // YYYY-MM
  label: string; // ex: "Janeiro 2027"
  nextDueDate: string; // YYYY-MM-DD
  transactions: FinancialTransaction[];
  totalAmount: number;
  creditCount: number;
};

const STOCK_ELIGIBLE_CATEGORIES = new Set(['Insumos & Mercado', 'Embalagens & Forminhas']);
const INGREDIENT_UNIT_OPTIONS: { value: Ingredient['unit']; label: string }[] = [
  { value: 'g', label: 'g (gramas)' },
  { value: 'kg', label: 'kg (quilos)' },
  { value: 'ml', label: 'ml (mililitros)' },
  { value: 'l', label: 'L (litros)' },
  { value: 'un', label: 'un (unidades)' },
];

export default function AdminFinanceiroPage() {
  const {
    settings,
    updateSettings,
    orders,
    ingredients,
    transactions,
    addTransactionsBatch,
    updateTransaction,
    settleTransactions,
    deleteTransaction,
    deleteTransactionsBatch,
    applyPurchaseToStock,
    revertPurchaseFromStock,
    reconcilePurchaseStockEdit,
    markOrderPaymentStatus,
    markOrderDepositPaid,
    markOrderRemainingPaid,
    settlePartnerOrders,
    syncPartnerSpreadsheet,
    isSyncingPartnerSpreadsheet,
    updateInvestmentGoal,
  } = useStore();

  const cashZeroDate = settings.financialCashZeroDate || '2026-12-15';
  const receivableStartDate = settings.financialReceivableStartDate || '2026-11-22';
  const openingBalance = Number(settings.financialOpeningBalance) || 0;
  const creditCardClosingDay = settings.creditCardClosingDay || 3;
  const creditCardDueDay = settings.creditCardDueDay || 10;
  const creditCardDefaultName = settings.creditCardDefaultName || '';

  // Modal Configurar Marco Zero & Cartão Padrão
  const [isMarcoZeroModalOpen, setIsMarcoZeroModalOpen] = useState(false);
  const [mzCashZeroDate, setMzCashZeroDate] = useState(cashZeroDate);
  const [mzReceivableStartDate, setMzReceivableStartDate] = useState(receivableStartDate);
  const [mzOpeningBalance, setMzOpeningBalance] = useState(String(openingBalance).replace('.', ','));
  const [mzCardClosingDay, setMzCardClosingDay] = useState(String(creditCardClosingDay));
  const [mzCardDueDay, setMzCardDueDay] = useState(String(creditCardDueDay));
  const [mzCardDefaultName, setMzCardDefaultName] = useState(creditCardDefaultName);

  const [todayStr, setTodayStr] = useState<string>('2026-12-01');
  const [todayYear, setTodayYear] = useState<number>(2026);
  const [todayMonth, setTodayMonth] = useState<number>(11);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedMonth, setSelectedMonth] = useState<number>(11);
  const [scope, setScope] = useState<'month' | 'all'>('month');
  const [mainSection, setMainSection] = useState<'cashflow' | 'planning'>('cashflow');
  const [activeTab, setActiveTab] = useState<
    'all' | 'realized' | 'forecast' | 'partner' | 'expenses' | 'future'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [expandedInvoiceMonth, setExpandedInvoiceMonth] = useState<string | null>(null);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);

  // Modal de Lançamento Manual (Criar / Editar Entrada ou Saída/Notinha)
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<FinancialTransaction | null>(null);
  const [pendingInvestmentGoalId, setPendingInvestmentGoalId] = useState<string | null>(null);
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txCategory, setTxCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [txDescription, setTxDescription] = useState('');
  const [txSupplier, setTxSupplier] = useState('');
  const [txPaymentMethod, setTxPaymentMethod] = useState<TransactionPaymentMethod>('pix');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState('2026-12-01');
  const [txDueDate, setTxDueDate] = useState('2027-01-10');
  const [txInstallments, setTxInstallments] = useState(1);
  const [txCardName, setTxCardName] = useState('');
  const [txNotes, setTxNotes] = useState('');
  const [txReceiptUrl, setTxReceiptUrl] = useState<string>('');
  const [isCompressingReceipt, setIsCompressingReceipt] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const aiScanInputRef = useRef<HTMLInputElement | null>(null);
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [receiptScanResult, setReceiptScanResult] = useState<ReceiptScanResult | null>(null);

  // Entrada direta no Estoque (ativa automaticamente em Insumos & Mercado e Embalagens & Forminhas)
  const [txStockItems, setTxStockItems] = useState<TransactionStockItem[]>([]);
  const [isStockPickerOpen, setIsStockPickerOpen] = useState(false);
  const [stockSearchQuery, setStockSearchQuery] = useState('');
  const [isNewIngredientFormOpen, setIsNewIngredientFormOpen] = useState(false);
  const [newIngName, setNewIngName] = useState('');
  const [newIngUnit, setNewIngUnit] = useState<Ingredient['unit']>('g');
  const [newIngPkgQty, setNewIngPkgQty] = useState('1000');
  const [newIngPackagesCount, setNewIngPackagesCount] = useState('1');
  const [newIngPkgCost, setNewIngPkgCost] = useState('');
  const [newIngMinAlert, setNewIngMinAlert] = useState('500');
  const [amountEditedManually, setAmountEditedManually] = useState(false);

  // Regras automáticas e intuitivas (zero checkboxes redundantes!):
  // - Crédito ou Boleto = automaticamente Lançamento Futuro (não tira do caixa agora)
  // - Insumos & Mercado ou Embalagens & Forminhas = entrada direta no Estoque
  const isFutureMode =
    txType === 'expense' &&
    (editingTx
      ? isPendingTransaction(editingTx)
      : txPaymentMethod === 'credit' || txPaymentMethod === 'boleto');
  const isStockCategory = txType === 'expense' && STOCK_ELIGIBLE_CATEGORIES.has(txCategory);

  // Visualizador de Foto da Notinha
  const [viewingReceipt, setViewingReceipt] = useState<{ title: string; imageUrl: string } | null>(null);

  // Dialogs Cupertino (substituem confirm/alert nativos do navegador)
  const [deleteTxDialog, setDeleteTxDialog] = useState<{
    tx: FinancialTransaction;
    siblings: FinancialTransaction[];
    scope: 'single' | 'all';
    revertStock: boolean;
  } | null>(null);
  const [payInvoiceDialog, setPayInvoiceDialog] = useState<{
    group: FutureInvoiceGroup;
    paidAt: string;
  } | null>(null);
  const [undoPayoutDialog, setUndoPayoutDialog] = useState<PartnerPayoutGroup | null>(null);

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

  useEffect(() => {
    if (!isTxModalOpen) {
      setPendingInvestmentGoalId(null);
    }
  }, [isTxModalOpen]);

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

  // Transações pagas / efetivadas no caixa dentro do escopo (Marco Zero aplicado sobre a data efetiva de caixa!)
  const manualTransactionsInScope = useMemo(() => {
    return transactions.filter((t) => {
      if (t.type === 'income' && t.relatedOrderId && existingOrderIds.has(t.relatedOrderId)) {
        return false;
      }
      if (isPendingTransaction(t)) return false;
      const cashDate = getTransactionCashDate(t);
      if (cashDate < cashZeroDate) return false;
      if (scope === 'all') return true;
      return cashDate.startsWith(selectedMonthPrefix);
    });
  }, [transactions, existingOrderIds, scope, selectedMonthPrefix, cashZeroDate]);

  // Todos os lançamentos futuros em aberto (crédito / boleto / a pagar — NÃO descontados do caixa ainda)
  const allPendingFutureExpenses = useMemo(() => {
    return transactions
      .filter((t) => t.type === 'expense' && isPendingTransaction(t))
      .sort((a, b) => getTransactionCashDate(a).localeCompare(getTransactionCashDate(b)));
  }, [transactions]);

  const pendingFutureExpensesInScope = useMemo(() => {
    if (scope === 'all') return allPendingFutureExpenses;
    return allPendingFutureExpenses.filter((t) =>
      getTransactionCashDate(t).startsWith(selectedMonthPrefix)
    );
  }, [allPendingFutureExpenses, scope, selectedMonthPrefix]);

  // Agrupamento de Faturas / Lançamentos Futuros por mês de vencimento (ex: "Janeiro 2027")
  const futureInvoiceGroups = useMemo<FutureInvoiceGroup[]>(() => {
    const map = new Map<string, FutureInvoiceGroup>();
    for (const tx of allPendingFutureExpenses) {
      const dueYmd = getTransactionCashDate(tx) || todayStr;
      const monthKey = dueYmd.slice(0, 7);
      const [yStr, mStr] = monthKey.split('-');
      const mIdx = Math.max(0, Math.min(11, (parseInt(mStr, 10) || 1) - 1));
      const label = `${MONTH_NAMES[mIdx]} ${yStr}`;
      const existing = map.get(monthKey);
      if (existing) {
        existing.transactions.push(tx);
        existing.totalAmount = roundMoney(existing.totalAmount + (Number(tx.amount) || 0));
        if (dueYmd < existing.nextDueDate) existing.nextDueDate = dueYmd;
        if (tx.paymentMethod === 'credit') existing.creditCount += 1;
      } else {
        map.set(monthKey, {
          monthKey,
          label,
          nextDueDate: dueYmd,
          transactions: [tx],
          totalAmount: roundMoney(Number(tx.amount) || 0),
          creditCount: tx.paymentMethod === 'credit' ? 1 : 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  }, [allPendingFutureExpenses, todayStr]);

  const totalPendingFutureAll = useMemo(
    () => roundMoney(allPendingFutureExpenses.reduce((s, t) => s + (Number(t.amount) || 0), 0)),
    [allPendingFutureExpenses]
  );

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

    const futurePendingExpense = roundMoney(
      pendingFutureExpensesInScope.reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
    );

    const effectiveOpeningBalance =
      scope === 'all' || selectedMonthPrefix === cashZeroDate.slice(0, 7) ? openingBalance : 0;

    const forecastedIncome = roundMoney(ordersExpected + manualIncome);
    const realizedIncome = roundMoney(ordersReceived + manualIncome);
    // Saldo real NUNCA desconta compras futuras / fatura em aberto no crédito!
    const realizedNetBalance = roundMoney(effectiveOpeningBalance + realizedIncome - totalExpense);
    // Saldo projetado considera o que vai entrar menos o que já saiu e o que vai vencer no período
    const projectedNetBalance = roundMoney(
      effectiveOpeningBalance + forecastedIncome - totalExpense - futurePendingExpense
    );
    const realizedPercent =
      forecastedIncome > 0 ? Math.min(100, Math.round((realizedIncome / forecastedIncome) * 100)) : 0;

    return {
      forecastedIncome,
      realizedIncome,
      pendingIncome: ordersPending,
      totalExpense,
      expensesCount: expensesList.length,
      futurePendingExpense,
      futurePendingCount: pendingFutureExpensesInScope.length,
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
    pendingFutureExpensesInScope,
    cashZeroDate,
    openingBalance,
    scope,
    selectedMonthPrefix,
  ]);

  // Saldo acumulado REAL da empresa inteira (desde o Marco Zero até hoje, independente do mês filtrado na tela!)
  // Usado no Raio-X e no Simulador de Investimentos para não zerar o caixa quando o usuário navega para outro mês.
  const companyRealizedCashBalance = useMemo(() => {
    let ordersReceivedAll = 0;
    for (const order of orders) {
      if (order.orderStatus === 'cancelled') continue;
      const br = getOrderFinancialBreakdown(order);
      const payDate = order.paidAt || br.effectiveDate;
      if (br.receivedAmount > 0 && payDate >= cashZeroDate) {
        ordersReceivedAll = roundMoney(ordersReceivedAll + br.receivedAmount);
      }
    }

    let manualIncAll = 0;
    let paidExpAll = 0;
    for (const t of transactions) {
      if (t.type === 'income' && t.relatedOrderId && existingOrderIds.has(t.relatedOrderId)) {
        continue;
      }
      if (isPendingTransaction(t)) continue;
      const cashDate = getTransactionCashDate(t);
      if (cashDate < cashZeroDate) continue;
      if (t.type === 'income') {
        manualIncAll = roundMoney(manualIncAll + (Number(t.amount) || 0));
      } else {
        paidExpAll = roundMoney(paidExpAll + (Number(t.amount) || 0));
      }
    }

    return roundMoney(openingBalance + ordersReceivedAll + manualIncAll - paidExpAll);
  }, [orders, transactions, existingOrderIds, cashZeroDate, openingBalance]);

  // Resumo de Gastos por Categoria (inclui pagas + compras no crédito do mês para visão real de custo!)
  const expensesByCategory = useMemo(() => {
    const map = new Map<
      string,
      { category: string; total: number; paidTotal: number; futureTotal: number; count: number }
    >();

    const addToMap = (t: FinancialTransaction, isFuture: boolean) => {
      const cat = t.category || 'Outras Despesas';
      const cur = map.get(cat);
      const amt = Number(t.amount) || 0;
      if (cur) {
        cur.total = roundMoney(cur.total + amt);
        if (isFuture) cur.futureTotal = roundMoney(cur.futureTotal + amt);
        else cur.paidTotal = roundMoney(cur.paidTotal + amt);
        cur.count += 1;
      } else {
        map.set(cat, {
          category: cat,
          total: roundMoney(amt),
          paidTotal: isFuture ? 0 : roundMoney(amt),
          futureTotal: isFuture ? roundMoney(amt) : 0,
          count: 1,
        });
      }
    };

    for (const t of manualTransactionsInScope) {
      if (t.type === 'expense') addToMap(t, false);
    }
    for (const t of pendingFutureExpensesInScope) {
      addToMap(t, true);
    }

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [manualTransactionsInScope, pendingFutureExpensesInScope]);

  const totalCategoryExpenses = useMemo(
    () => roundMoney(expensesByCategory.reduce((s, item) => s + item.total, 0)),
    [expensesByCategory]
  );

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
      rows.push({
        kind: 'transaction',
        id: `tx-row-${t.id}`,
        sortDate: getTransactionCashDate(t),
        transaction: t,
      });
    }

    // Na aba "Futuros / Crédito", mostra TODOS os lançamentos futuros em aberto (ou filtrados por busca/categoria);
    // nas outras abas, inclui os futuros cujo vencimento cai no escopo selecionado
    const futurePool =
      activeTab === 'future' ? allPendingFutureExpenses : pendingFutureExpensesInScope;
    for (const t of futurePool) {
      rows.push({
        kind: 'transaction',
        id: `tx-row-${t.id}`,
        sortDate: getTransactionCashDate(t),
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
        if (
          row.kind === 'transaction' &&
          (row.transaction.type !== 'income' || isPendingTransaction(row.transaction))
        ) {
          return false;
        }
      } else if (activeTab === 'forecast') {
        if (row.kind !== 'order' || row.validPending <= 0) return false;
      } else if (activeTab === 'partner') {
        if (row.kind !== 'order' || row.order.source !== 'partner_excel') return false;
      } else if (activeTab === 'expenses') {
        if (
          row.kind !== 'transaction' ||
          row.transaction.type !== 'expense' ||
          isPendingTransaction(row.transaction)
        ) {
          return false;
        }
      } else if (activeTab === 'future') {
        if (row.kind !== 'transaction' || !isPendingTransaction(row.transaction)) {
          return false;
        }
      }

      if (q) {
        if (row.kind === 'order') {
          const hay = `${row.order.customerName} ${row.order.orderNumber} ${row.order.partnerPayoutLabel || ''} ${row.order.items
            .map((i) => i.productName)
            .join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        } else {
          const t = row.transaction;
          const stockHay = (t.stockItems || []).map((s) => s.name).join(' ');
          const hay = `${t.description} ${t.category} ${t.supplier || ''} ${t.cardName || ''} ${t.notes || ''} ${stockHay}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
      }

      return true;
    });

    return filtered.sort((a, b) =>
      activeTab === 'forecast' || activeTab === 'partner' || activeTab === 'future'
        ? a.sortDate.localeCompare(b.sortDate)
        : b.sortDate.localeCompare(a.sortDate)
    );
  }, [
    ordersInScope,
    manualTransactionsInScope,
    pendingFutureExpensesInScope,
    allPendingFutureExpenses,
    activeTab,
    searchQuery,
    categoryFilter,
  ]);

  // Lista completa e pesquisável de TODOS os insumos cadastrados no Estoque (preparada para listas extensas!)
  const matchingIngredients = useMemo(() => {
    const q = stockSearchQuery
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    const sorted = [...ingredients].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    if (!q) return sorted;
    return sorted.filter((ing) =>
      ing.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .includes(q)
    );
  }, [ingredients, stockSearchQuery]);

  const hasExactIngredientMatch = useMemo(() => {
    const q = stockSearchQuery
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    if (!q) return true;
    return ingredients.some(
      (ing) =>
        ing.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim() === q
    );
  }, [ingredients, stockSearchQuery]);

  const selectedStockIngredientIds = useMemo(
    () => new Set(txStockItems.map((it) => it.ingredientId).filter(Boolean) as string[]),
    [txStockItems]
  );

  const stockItemsSubtotal = useMemo(
    () => roundMoney(txStockItems.reduce((s, item) => s + (Number(item.totalCost) || 0), 0)),
    [txStockItems]
  );

  const syncAmountFromStockItems = (items: TransactionStockItem[]) => {
    if (amountEditedManually) return;
    const nextSubtotal = roundMoney(items.reduce((s, it) => s + (Number(it.totalCost) || 0), 0));
    setTxAmount(nextSubtotal > 0 ? nextSubtotal.toFixed(2).replace('.', ',') : '');
  };

  const resetStockDraft = () => {
    setStockSearchQuery('');
    setIsStockPickerOpen(false);
    setIsNewIngredientFormOpen(false);
    setNewIngName('');
    setNewIngUnit('g');
    setNewIngPkgQty('1000');
    setNewIngPackagesCount('1');
    setNewIngPkgCost('');
    setNewIngMinAlert('500');
  };

  const handleOpenNewIngredientForm = (prefillName?: string) => {
    setIsNewIngredientFormOpen(true);
    setIsStockPickerOpen(false);
    setNewIngName((prefillName ?? stockSearchQuery).trim());
    setNewIngUnit('g');
    setNewIngPkgQty('1000');
    setNewIngPackagesCount('1');
    setNewIngPkgCost('');
    setNewIngMinAlert('500');
  };

  const handleToggleIngredientInPurchase = (ing: Ingredient) => {
    const existsIdx = txStockItems.findIndex((it) => it.ingredientId === ing.id);
    if (existsIdx >= 0) {
      const nextItems = txStockItems.filter((_, idx) => idx !== existsIdx);
      setTxStockItems(nextItems);
      syncAmountFromStockItems(nextItems);
      return;
    }

    const pkgCost = roundMoney(ing.packageCost || 0);
    const newItem: TransactionStockItem = {
      ingredientId: ing.id,
      name: ing.name,
      unit: ing.unit,
      packagesCount: 1,
      packageQuantity: ing.packageQuantity || 1,
      totalQuantity: Math.round((ing.packageQuantity || 1) * 100) / 100,
      packageCost: pkgCost,
      totalCost: pkgCost,
      minStockAlert: ing.minStockAlert,
      createdNewIngredient: false,
    };
    const nextItems = [...txStockItems, newItem];
    setTxStockItems(nextItems);
    syncAmountFromStockItems(nextItems);
  };

  const handleUpdateStockItemInline = (
    index: number,
    updates: { packagesCount?: number; packageCost?: number; packageQuantity?: number }
  ) => {
    const nextItems = txStockItems.map((item, idx) => {
      if (idx !== index) return item;
      const packagesCount = Math.max(0.01, updates.packagesCount ?? item.packagesCount);
      const packageQuantity = Math.max(0.01, updates.packageQuantity ?? item.packageQuantity);
      const packageCost = Math.max(0, updates.packageCost ?? item.packageCost);
      return {
        ...item,
        packagesCount,
        packageQuantity,
        packageCost,
        totalQuantity: Math.round(packagesCount * packageQuantity * 100) / 100,
        totalCost: roundMoney(packagesCount * packageCost),
      };
    });
    setTxStockItems(nextItems);
    syncAmountFromStockItems(nextItems);
  };

  const handleCreateAndAddNewIngredient = () => {
    const cleanName = newIngName.trim();
    if (!cleanName) {
      showToast('Digite o nome do novo insumo (ex: Nutella).');
      return;
    }

    const packagesCount = Math.max(0.01, parseMoneyInput(newIngPackagesCount) || 1);
    const packageQuantity = Math.max(0.01, parseMoneyInput(newIngPkgQty) || 1);
    const packageCost = Math.max(0, parseMoneyInput(newIngPkgCost));
    const totalQuantity = Math.round(packagesCount * packageQuantity * 100) / 100;
    const totalCost = roundMoney(packagesCount * packageCost);
    const minAlert = Math.max(0, parseMoneyInput(newIngMinAlert));

    const matchedExisting = ingredients.find(
      (i) =>
        i.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim() ===
        cleanName
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim()
    );

    const newItem: TransactionStockItem = {
      ingredientId: matchedExisting?.id,
      name: matchedExisting ? matchedExisting.name : cleanName,
      unit: matchedExisting ? matchedExisting.unit : newIngUnit,
      packagesCount,
      packageQuantity,
      totalQuantity,
      packageCost,
      totalCost,
      minStockAlert: matchedExisting ? matchedExisting.minStockAlert : minAlert,
      createdNewIngredient: !matchedExisting,
    };

    const nextItems = [...txStockItems, newItem];
    setTxStockItems(nextItems);
    syncAmountFromStockItems(nextItems);

    setIsNewIngredientFormOpen(false);
    setNewIngName('');
    setNewIngPkgCost('');
    setNewIngPackagesCount('1');
    setStockSearchQuery('');
  };

  const handleRemoveStockItemFromPurchase = (index: number) => {
    const nextItems = txStockItems.filter((_, idx) => idx !== index);
    setTxStockItems(nextItems);
    syncAmountFromStockItems(nextItems);
  };

  // Modal de Transação (Criar / Editar)
  const openCreateTxModal = (initialType: TransactionType) => {
    setEditingTx(null);
    setPendingInvestmentGoalId(null);
    setTxType(initialType);
    const initialCat = initialType === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0];
    setTxCategory(initialCat);
    setTxDescription('');
    setTxSupplier('');
    setTxPaymentMethod('pix');
    setTxAmount('');
    setTxDate(todayStr);
    setTxDueDate(calculateCreditCardFirstDueDate(todayStr, creditCardClosingDay, creditCardDueDay));
    setTxInstallments(1);
    setTxCardName(creditCardDefaultName);
    setTxNotes('');
    setTxReceiptUrl('');
    setTxStockItems([]);
    setAmountEditedManually(false);
    resetStockDraft();
    setIsTxModalOpen(true);
  };

  const openCreateTxFromInvestment = (
    goal: InvestmentGoal,
    options?: { paymentMethod?: 'pix' | 'credit'; installments?: number }
  ) => {
    const useCredit = options?.paymentMethod === 'credit';
    const requestedInstallments = Math.max(1, Math.min(24, Math.round(options?.installments || 1)));
    const price = useCredit && requestedInstallments > 1 ? goal.installmentPrice : goal.cashPrice;
    const matchedCat = EXPENSE_CATEGORIES.includes(goal.category)
      ? goal.category
      : 'Equipamentos';
    setEditingTx(null);
    setPendingInvestmentGoalId(goal.id);
    setTxType('expense');
    setTxCategory(matchedCat);
    setTxDescription(goal.title);
    setTxSupplier('');
    setTxPaymentMethod(useCredit ? 'credit' : 'pix');
    setTxAmount(price.toFixed(2).replace('.', ','));
    setTxDate(todayStr);
    setTxDueDate(calculateCreditCardFirstDueDate(todayStr, creditCardClosingDay, creditCardDueDay));
    setTxInstallments(useCredit ? requestedInstallments : 1);
    setTxCardName(creditCardDefaultName);
    setTxNotes(goal.notes || 'Investimento planejado');
    setTxReceiptUrl('');
    setTxStockItems([]);
    setAmountEditedManually(true);
    resetStockDraft();
    setIsTxModalOpen(true);
  };

  const openEditTxModal = (t: FinancialTransaction) => {
    setEditingTx(t);
    setPendingInvestmentGoalId(null);
    setTxType(t.type);
    setTxCategory(t.category);
    setTxDescription(t.description);
    setTxSupplier(t.supplier || '');
    setTxPaymentMethod(t.paymentMethod || 'pix');
    setTxAmount(String(t.amount).replace('.', ','));
    const purchaseYmd = extractLocalDateYmd(t.date) || todayStr;
    setTxDate(purchaseYmd);
    setTxDueDate(
      t.dueDate || calculateCreditCardFirstDueDate(purchaseYmd, creditCardClosingDay, creditCardDueDay)
    );
    setTxInstallments(t.installmentTotal || 1);
    setTxCardName(t.cardName || creditCardDefaultName);
    setTxNotes(t.notes || '');
    setTxReceiptUrl(t.receiptImageUrl || '');
    const clonedStockItems = (t.stockItems || []).map((item) => ({ ...item }));
    setTxStockItems(clonedStockItems);
    const clonedStockSum = roundMoney(
      clonedStockItems.reduce((sum, item) => sum + (Number(item.totalCost) || 0), 0)
    );
    const isSingleInstallmentMatched =
      (!t.installmentTotal || t.installmentTotal <= 1) &&
      clonedStockItems.length > 0 &&
      Math.abs(clonedStockSum - t.amount) < 0.01;
    setAmountEditedManually(!isSingleInstallmentMatched);
    resetStockDraft();
    setIsTxModalOpen(true);
  };

  const handleSelectPaymentMethod = (method: TransactionPaymentMethod) => {
    setTxPaymentMethod(method);
    if (txType !== 'expense' || editingTx) return;
    if (method === 'credit') {
      setTxDueDate(
        calculateCreditCardFirstDueDate(txDate || todayStr, creditCardClosingDay, creditCardDueDay)
      );
    } else if (method === 'boleto') {
      setTxInstallments(1);
      setTxDueDate(addMonthsToYmd(txDate || todayStr, 1));
    } else {
      setTxInstallments(1);
    }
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

  const scanReceiptImageDataUrl = async (imageDataUrl: string) => {
    setIsScanningReceipt(true);
    try {
      const headersInit: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isSupabaseConfigured && supabase) {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (token) {
          headersInit.Authorization = `Bearer ${token}`;
        }
      }

      const res = await fetch('/api/financeiro/scan-receipt', {
        method: 'POST',
        headers: headersInit,
        body: JSON.stringify({
          imageDataUrl,
          ingredients: ingredients.map((i) => ({
            id: i.id,
            name: i.name,
            unit: i.unit,
            packageQuantity: i.packageQuantity,
            packageCost: i.packageCost,
          })),
          aliases: settings.receiptItemAliases || {},
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success || !json?.data) {
        showToast(json?.error || 'Não foi possível ler a notinha. Tente uma foto mais nítida.');
        return;
      }

      setReceiptScanResult(json.data as ReceiptScanResult);
    } catch {
      showToast('Erro de conexão ao ler a notinha com IA.');
    } finally {
      setIsScanningReceipt(false);
    }
  };

  const handleSelectAndScanReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsScanningReceipt(true);
    try {
      // Gera versão de alta nitidez para leitura de letras pequenas da notinha + versão leve para anexar no extrato
      const [sharpForAi, lightForStorage] = await Promise.all([
        compressImageFile(file, { maxWidth: 1600, maxHeight: 2400, quality: 0.86 }),
        compressImageFile(file, { maxWidth: 900, maxHeight: 1200, quality: 0.72 }),
      ]);
      setTxReceiptUrl(lightForStorage);
      await scanReceiptImageDataUrl(sharpForAi);
    } catch {
      showToast('Não foi possível preparar a foto da notinha para leitura.');
      setIsScanningReceipt(false);
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmReceiptReview = (payload: ReceiptReviewConfirmPayload) => {
    // Salva novos apelidos aprendidos para reconhecer automaticamente nas próximas notinhas
    if (Object.keys(payload.learnedAliases).length > 0) {
      updateSettings({
        receiptItemAliases: {
          ...(settings.receiptItemAliases || {}),
          ...payload.learnedAliases,
        },
      });
    }

    if (payload.stockItems.length > 0) {
      if (!STOCK_ELIGIBLE_CATEGORIES.has(txCategory)) {
        setTxCategory('Insumos & Mercado');
      }
      setTxStockItems(payload.stockItems);
    }

    if (payload.supplier) {
      setTxSupplier(payload.supplier);
    }
    if (payload.date) {
      setTxDate(payload.date);
    }
    if (!editingTx && payload.paymentMethod) {
      handleSelectPaymentMethod(payload.paymentMethod);
    }
    if (payload.totalAmount > 0) {
      setTxAmount(payload.totalAmount.toFixed(2).replace('.', ','));
      setAmountEditedManually(true);
    }

    setReceiptScanResult(null);
    showToast(
      payload.stockItems.length > 0
        ? `${payload.stockItems.length} item(ns) aplicados da notinha! Confira os dados e salve.`
        : 'Dados da notinha preenchidos! Confira e clique em Salvar.'
    );
  };

  const saveTransaction = (keepOpenForNext: boolean) => {
    // Se o usuário preencheu um novo insumo no mini-formulário "+" e clicou direto em Salvar, inclui automaticamente!
    const effectiveStockItems: TransactionStockItem[] = [...txStockItems];
    if (
      txType === 'expense' &&
      (isStockCategory || txStockItems.length > 0) &&
      isNewIngredientFormOpen &&
      newIngName.trim().length > 0
    ) {
      const cleanName = newIngName.trim();
      const packagesCount = Math.max(0.01, parseMoneyInput(newIngPackagesCount) || 1);
      const packageQuantity = Math.max(0.01, parseMoneyInput(newIngPkgQty) || 1);
      const packageCost = Math.max(0, parseMoneyInput(newIngPkgCost));
      const totalQuantity = Math.round(packagesCount * packageQuantity * 100) / 100;
      const totalCost = roundMoney(packagesCount * packageCost);
      const minAlert = Math.max(0, parseMoneyInput(newIngMinAlert));
      const matchedExisting = ingredients.find(
        (i) =>
          i.name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim() ===
          cleanName
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim()
      );

      effectiveStockItems.push({
        ingredientId: matchedExisting?.id,
        name: matchedExisting ? matchedExisting.name : cleanName,
        unit: matchedExisting ? matchedExisting.unit : newIngUnit,
        packagesCount,
        packageQuantity,
        totalQuantity,
        packageCost,
        totalCost,
        minStockAlert: matchedExisting ? matchedExisting.minStockAlert : minAlert,
        createdNewIngredient: !matchedExisting,
      });
    }

    const stockTotalFallback = roundMoney(
      effectiveStockItems.reduce((s, item) => s + (Number(item.totalCost) || 0), 0)
    );
    const numericAmount = parseMoneyInput(txAmount) || stockTotalFallback;
    const autoDescription =
      txDescription.trim() ||
      (effectiveStockItems.length > 0
        ? `Compra de insumos (${effectiveStockItems
            .slice(0, 2)
            .map((s) => s.name)
            .join(', ')}${effectiveStockItems.length > 2 ? ` +${effectiveStockItems.length - 2}` : ''})`
        : '');

    if (!autoDescription || numericAmount <= 0) {
      showToast('Informe o que foi comprado (ou adicione um insumo) e um valor maior que zero.');
      return;
    }

    const purchaseYmd = txDate || todayStr;
    const isoDate = new Date(`${purchaseYmd}T12:00:00`).toISOString();
    const isFutureExpense = isFutureMode;
    const firstDueYmd =
      txDueDate || calculateCreditCardFirstDueDate(purchaseYmd, creditCardClosingDay, creditCardDueDay);

    if (editingTx) {
      const previousStockItems = editingTx.stockItems || [];
      const nextStockItems = txType === 'expense' ? effectiveStockItems : [];
      let resolvedEditedStockItems: TransactionStockItem[] | undefined =
        previousStockItems.length > 0 ? previousStockItems : undefined;
      let stockToastNote = '';

      if (previousStockItems.length > 0 || nextStockItems.length > 0) {
        const reconciled = reconcilePurchaseStockEdit(previousStockItems, nextStockItems);
        resolvedEditedStockItems = reconciled.length > 0 ? reconciled : undefined;
        stockToastNote =
          reconciled.length > 0
            ? ' e Estoque ajustado pela diferença!'
            : ' e itens estornados do Estoque!';
      }

      updateTransaction(editingTx.id, {
        type: txType,
        category: txCategory,
        description: autoDescription,
        amount: roundMoney(numericAmount),
        date: isoDate,
        status: isFutureExpense ? 'pending' : 'paid',
        dueDate: isFutureExpense ? firstDueYmd : editingTx.dueDate,
        paidAt: isFutureExpense ? undefined : editingTx.paidAt || purchaseYmd,
        cardName: txPaymentMethod === 'credit' ? txCardName.trim() || undefined : undefined,
        supplier: txSupplier.trim() || undefined,
        paymentMethod: txPaymentMethod,
        notes: txNotes.trim() || undefined,
        receiptImageUrl: txReceiptUrl || undefined,
        stockItems: resolvedEditedStockItems,
      });
      setIsTxModalOpen(false);
      setEditingTx(null);
      showToast(stockToastNote ? `Lançamento atualizado${stockToastNote}` : 'Lançamento atualizado!');
      return;
    }

    // 1) Se há itens de estoque vinculados na compra, dá entrada imediata no Estoque (e cadastra insumos novos automaticamente!)
    let resolvedStockItems: TransactionStockItem[] | undefined;
    let newlyCreatedIngredientsCount = 0;
    if (txType === 'expense' && effectiveStockItems.length > 0) {
      resolvedStockItems = applyPurchaseToStock(effectiveStockItems);
      newlyCreatedIngredientsCount = resolvedStockItems.filter((s) => s.createdNewIngredient).length;
    }

    // 2) Gera 1 lançamento ou N parcelas futuras (crédito/boleto)
    const installmentsCount =
      isFutureExpense && txPaymentMethod === 'credit'
        ? Math.max(1, Math.min(24, Math.round(txInstallments)))
        : 1;

    const installmentAmounts = splitInstallmentAmounts(numericAmount, installmentsCount);
    const groupId = installmentsCount > 1 ? `inst-${Date.now()}` : undefined;
    const firstDueDay = parseInt(firstDueYmd.split('-')[2] || String(creditCardDueDay), 10) || creditCardDueDay;

    const batchToCreate: Array<Omit<FinancialTransaction, 'id'>> = installmentAmounts.map(
      (partAmount, idx) => {
        const partNumber = idx + 1;
        const partDueDate =
          isFutureExpense ? addMonthsToYmd(firstDueYmd, idx, firstDueDay) : undefined;
        return {
          type: txType,
          category: txCategory,
          description:
            installmentsCount > 1
              ? `${autoDescription} (${partNumber}/${installmentsCount})`
              : autoDescription,
          amount: roundMoney(partAmount),
          date: isoDate,
          status: isFutureExpense ? 'pending' : 'paid',
          dueDate: partDueDate,
          paidAt: isFutureExpense ? undefined : purchaseYmd,
          installmentGroupId: groupId,
          installmentNumber: installmentsCount > 1 ? partNumber : undefined,
          installmentTotal: installmentsCount > 1 ? installmentsCount : undefined,
          cardName: txPaymentMethod === 'credit' ? txCardName.trim() || undefined : undefined,
          supplier: txSupplier.trim() || undefined,
          paymentMethod: txPaymentMethod,
          notes: txNotes.trim() || undefined,
          receiptImageUrl: idx === 0 ? txReceiptUrl || undefined : undefined,
          // Itens de estoque entram na 1ª parcela (na hora da compra!)
          stockItems: idx === 0 && resolvedStockItems && resolvedStockItems.length > 0
            ? resolvedStockItems
            : undefined,
        };
      }
    );

    addTransactionsBatch(batchToCreate);

    if (pendingInvestmentGoalId) {
      updateInvestmentGoal(pendingInvestmentGoalId, {
        status: 'purchased',
        purchasedAt: purchaseYmd,
      });
      setPendingInvestmentGoalId(null);
    }

    const stockFeedback =
      resolvedStockItems && resolvedStockItems.length > 0
        ? newlyCreatedIngredientsCount > 0
          ? ` + ${resolvedStockItems.length} item(ns) no Estoque (${newlyCreatedIngredientsCount} novo(s) cadastrado(s))`
          : ` + ${resolvedStockItems.length} item(ns) no Estoque`
        : '';

    const successMsg = isFutureExpense
      ? installmentsCount > 1
        ? `Compra no crédito lançada em ${installmentsCount}x futuras${stockFeedback}!`
        : `Lançamento futuro registrado (vence ${formatDate(firstDueYmd)})${stockFeedback}!`
      : txType === 'expense'
      ? `Notinha / saída registrada${stockFeedback}!`
      : 'Entrada registrada!';

    if (keepOpenForNext) {
      setTxDescription('');
      setTxAmount('');
      setTxNotes('');
      setTxReceiptUrl('');
      setTxStockItems([]);
      setAmountEditedManually(false);
      resetStockDraft();
      showToast(`${successMsg} Pode lançar a próxima.`);
    } else {
      setIsTxModalOpen(false);
      showToast(successMsg);
    }
  };

  const handlePayInvoiceGroup = (group: FutureInvoiceGroup) => {
    if (group.transactions.length === 0) return;
    setPayInvoiceDialog({ group, paidAt: todayStr });
  };

  const confirmPayInvoiceGroup = () => {
    if (!payInvoiceDialog) return;
    const { group, paidAt } = payInvoiceDialog;
    const ids = group.transactions.map((t) => t.id);
    const effectivePaidAt = paidAt || todayStr;
    const affected = settleTransactions(ids, { paid: true, paidAt: effectivePaidAt });
    setPayInvoiceDialog(null);
    if (affected > 0) {
      showToast(
        `Fatura de ${group.label} paga! ${affected} lançamento(s) descontados do caixa (${formatCurrency(
          group.totalAmount
        )}).`
      );
    }
  };

  const handleToggleSingleTxPaid = (t: FinancialTransaction) => {
    if (isPendingTransaction(t)) {
      settleTransactions([t.id], { paid: true, paidAt: todayStr });
      showToast(`"${t.description}" marcado como pago e descontado do caixa!`);
    } else {
      settleTransactions([t.id], { paid: false });
      showToast(`"${t.description}" voltou para Lançamentos Futuros.`);
    }
  };

  const handleDeleteTx = (t: FinancialTransaction) => {
    const groupSiblings = t.installmentGroupId
      ? transactions.filter((other) => other.installmentGroupId === t.installmentGroupId)
      : [t];

    setDeleteTxDialog({
      tx: t,
      siblings: groupSiblings,
      scope: groupSiblings.length > 1 ? 'all' : 'single',
      revertStock: true,
    });
  };

  const confirmDeleteTx = () => {
    if (!deleteTxDialog) return;
    const { tx, siblings, scope: deleteScope, revertStock } = deleteTxDialog;
    const targets = deleteScope === 'all' && siblings.length > 1 ? siblings : [tx];
    const linkedStockItems = targets.flatMap((item) => item.stockItems || []);

    if (revertStock && linkedStockItems.length > 0) {
      revertPurchaseFromStock(linkedStockItems);
    }

    if (targets.length > 1) {
      deleteTransactionsBatch(targets.map((item) => item.id));
      showToast(
        revertStock && linkedStockItems.length > 0
          ? `${targets.length} parcelas excluídas e itens estornados do Estoque.`
          : `${targets.length} parcelas excluídas.`
      );
    } else {
      deleteTransaction(tx.id);
      showToast(
        revertStock && linkedStockItems.length > 0
          ? 'Lançamento excluído e itens estornados do Estoque.'
          : 'Lançamento excluído.'
      );
    }

    setDeleteTxDialog(null);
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
    setUndoPayoutDialog(group);
  };

  const confirmUndoPayoutGroup = () => {
    if (!undoPayoutDialog) return;
    const affected = settlePartnerOrders(undoPayoutDialog.orderIds, { paid: false });
    setUndoPayoutDialog(null);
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
        const pending = isPendingTransaction(t);
        const signed = t.type === 'expense' ? -t.amount : t.amount;
        const stockText =
          t.stockItems && t.stockItems.length > 0
            ? ` [Estoque: ${t.stockItems.map((s) => `+${s.totalQuantity}${s.unit} ${s.name}`).join(', ')}]`
            : '';
        lines.push(
          [
            formatDate(row.sortDate),
            t.type === 'expense'
              ? pending
                ? 'Lançamento Futuro (A Pagar)'
                : 'Saída / Notinha'
              : 'Entrada Manual',
            t.category,
            t.description + (t.notes ? ` (${t.notes})` : '') + stockText,
            t.supplier || '',
            (t.paymentMethod ? PAYMENT_METHOD_LABELS[t.paymentMethod] : '') +
              (t.cardName ? ` (${t.cardName})` : ''),
            pending
              ? `Futuro · Vence ${t.dueDate ? formatDate(t.dueDate) : formatDate(row.sortDate)}`
              : t.paidAt
              ? `Pago em ${formatDate(t.paidAt)}`
              : 'Confirmado',
            signed.toFixed(2).replace('.', ','),
            pending ? '0,00' : signed.toFixed(2).replace('.', ','),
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
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            key="finance-toast"
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={APPLE_SPRING}
            className="fixed inset-x-3 bottom-24 sm:inset-x-auto sm:right-6 md:bottom-6 z-50 sm:max-w-sm px-4 py-3 rounded-2xl bg-[#1C0E07]/94 backdrop-blur-xl border border-[#DDA96D]/25 shadow-[0_12px_32px_-8px_rgba(20,10,5,0.45)] text-[#FAF7F2] text-xs font-medium flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AnimatedCheckmark size={18} className="text-[#DDA96D]" />
              <span className="leading-snug">{toastMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cabeçalho Enxuto Cupertino Quiet Glass */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em] mr-1">
            Financeiro
          </h1>

          {/* Seletor de Mês */}
          <div className="inline-flex items-center rounded-full border border-[#2E1609]/[0.08] bg-white/90 p-0.5 shadow-[0_1px_3px_rgba(46,22,9,0.04)] shrink-0">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 rounded-full text-[#6A5545] hover:bg-[#FAF7F2] transition-colors cursor-pointer"
              title="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-semibold text-[#241208] min-w-[112px] sm:min-w-[122px] text-center whitespace-nowrap">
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

          <SlidingTabs
            idPrefix="finance-scope"
            variant="light"
            size="sm"
            value={scope}
            onChange={setScope}
            options={[
              { id: 'month', label: 'Mês' },
              { id: 'all', label: 'Geral' },
            ]}
          />

          {(scope !== 'month' || selectedMonth !== todayMonth || selectedYear !== todayYear) && (
            <button
              type="button"
              onClick={handleCurrentMonth}
              className="apple-pill-btn px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Hoje
            </button>
          )}
        </div>

        {/* Ações Enxutas: Popover Utilitários (Quiet Glass) + Único CTA Principal Sóbrio */}
        <div className="flex items-center gap-2 shrink-0 w-full md:w-auto justify-between md:justify-end">
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsActionsMenuOpen((v) => !v)}
              title="Configurações financeiras, Excel e Sincronização"
              className="apple-pill-btn h-9 px-3.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#9B6B36]" />
              <span>Opções</span>
            </button>

            <AnimatePresence>
              {isActionsMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setIsActionsMenuOpen(false)}
                  />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.94, y: -4 }}
                    transition={APPLE_SPRING}
                    className="origin-top-left md:origin-top-right bg-[#FFFDFA]/95 backdrop-blur-2xl border border-[#2E1609]/[0.09] shadow-[0_24px_48px_-14px_rgba(36,18,8,0.2)] absolute left-0 md:left-auto md:right-0 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-[20px] p-1.5 z-40 space-y-0.5 text-xs"
                  >
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      setMzCashZeroDate(cashZeroDate);
                      setMzReceivableStartDate(receivableStartDate);
                      setMzOpeningBalance(String(openingBalance).replace('.', ','));
                      setMzCardClosingDay(String(creditCardClosingDay));
                      setMzCardDueDay(String(creditCardDueDay));
                      setMzCardDefaultName(creditCardDefaultName);
                      setIsMarcoZeroModalOpen(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-[#2E1609]/[0.05] text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CreditCard className="w-4 h-4 text-[#9B6B36] shrink-0" />
                      <div className="min-w-0">
                        <span className="font-semibold text-[#241208] block">Marco Zero & Cartão</span>
                        <span className="text-[10px] text-[#8E7765] block truncate">
                          Caixa {formatDate(cashZeroDate).slice(0, 5)} · Fatura dia {creditCardDueDay}
                        </span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      openCreateTxModal('income');
                    }}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-[#2E1609]/[0.05] text-left flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <ArrowDownLeft className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="font-medium text-[#241208]">Registrar Entrada Avulsa</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleExportCsv();
                    }}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-[#2E1609]/[0.05] text-left flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#9B6B36] shrink-0" />
                    <span className="font-medium text-[#241208]">Exportar Planilha (Excel)</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncingPartnerSpreadsheet}
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      void syncPartnerSpreadsheet();
                    }}
                    className="w-full px-3 py-2.5 rounded-2xl hover:bg-[#2E1609]/[0.05] text-left flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-4 h-4 text-[#8A6D53] shrink-0 ${
                        isSyncingPartnerSpreadsheet ? 'animate-spin' : ''
                      }`}
                    />
                    <span className="font-medium text-[#241208]">Sincronizar Planilha Parceiro</span>
                  </button>
                </motion.div>
              </>
            )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={() => openCreateTxModal('expense')}
            className="h-9 px-4 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_6px_18px_-4px_rgba(36,18,8,0.38)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>Novo Lançamento</span>
          </button>
        </div>
      </div>

      {/* Navegação Principal do Financeiro: Pílula deslizante com física de mola */}
      <SlidingTabs
        idPrefix="finance-main"
        variant="espresso"
        fullWidth
        value={mainSection}
        onChange={setMainSection}
        options={[
          { id: 'cashflow', label: 'Caixa & Lançamentos', icon: Wallet },
          { id: 'planning', label: 'Planejamento & Raio-X', icon: Activity },
        ]}
      />

      {mainSection === 'planning' ? (
        <div key="section-planning" className="apple-panel-enter">
          <FinancialPlanningView
            currentCashBalance={companyRealizedCashBalance}
            todayStr={todayStr}
            onShowToast={showToast}
            onLaunchExpenseForInvestment={openCreateTxFromInvestment}
          />
        </div>
      ) : (
        <div key="section-cashflow" className="space-y-6 apple-panel-enter">
      {/* HERO CARD ESPRESSO & OURO — RESUMO DO CAIXA */}
      <div className="apple-hero-espresso rounded-[28px] p-5 sm:p-6 lg:p-7 text-white space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#DDA96D]">
                Saldo real em caixa
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/[0.08] text-[10px] font-medium text-[#E8D5C4]">
                {scope === 'all' ? 'Acumulado geral' : `${MONTH_NAMES[selectedMonth]} ${selectedYear}`}
              </span>
            </div>
            <div
              className={`text-3xl sm:text-[40px] font-semibold tracking-[-0.035em] leading-none tabular-nums ${
                metrics.realizedNetBalance >= 0 ? 'text-white' : 'text-rose-300'
              }`}
            >
              <RollingCurrency value={metrics.realizedNetBalance} />
            </div>
            <p className="text-xs text-[#CBB59F] tabular-nums">
              Saldo projetado após recebimentos e faturas:{' '}
              <strong className="text-[#F3D2A5] font-semibold">
                <RollingCurrency value={metrics.projectedNetBalance} />
              </strong>
            </p>
          </div>

          {/* 3 Cápsulas Translúcidas Escuras (responsivo no celular sem espremer valores) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 lg:min-w-[430px]">
            <button
              type="button"
              onClick={() => {
                setActiveTab('realized');
                setCategoryFilter(null);
              }}
              className="text-left p-3 sm:p-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] transition-colors cursor-pointer space-y-1 min-w-0"
            >
              <span className="text-[10px] uppercase tracking-[0.08em] text-[#C8B19C] block">
                Entrou
              </span>
              <span className="text-sm sm:text-base font-semibold text-emerald-300 tabular-nums block truncate">
                <RollingCurrency value={metrics.realizedIncome} />
              </span>
              <span className="text-[10px] text-white/55 tabular-nums block">
                {metrics.realizedPercent}% do previsto
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('expenses');
                setCategoryFilter(null);
              }}
              className="text-left p-3 sm:p-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] transition-colors cursor-pointer space-y-1 min-w-0"
            >
              <span className="text-[10px] uppercase tracking-[0.08em] text-[#C8B19C] block">
                Saídas pagas
              </span>
              <span className="text-sm sm:text-base font-semibold text-rose-300 tabular-nums block truncate">
                <RollingCurrency value={metrics.totalExpense} />
              </span>
              <span className="text-[10px] text-white/55 tabular-nums block">
                {metrics.expensesCount} no caixa
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('future');
                setCategoryFilter(null);
              }}
              className="col-span-2 sm:col-span-1 text-left p-3 sm:p-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-[#DDA96D]/25 transition-colors cursor-pointer space-y-1 min-w-0"
            >
              <span className="text-[10px] uppercase tracking-[0.08em] text-[#DDA96D] block">
                No crédito
              </span>
              <span className="text-sm sm:text-base font-semibold text-[#F6D5A7] tabular-nums block truncate">
                <RollingCurrency value={totalPendingFutureAll} />
              </span>
              <span className="text-[10px] text-white/55 tabular-nums block">
                {allPendingFutureExpenses.length} futuro(s)
              </span>
            </button>
          </div>
        </div>

        {/* Barra de Progresso de Recebimento */}
        <div className="space-y-1.5 pt-1">
          <div className="w-full h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#C69255] via-[#E5B87B] to-emerald-400 rounded-full transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ width: `${metrics.realizedPercent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#BFA892] tabular-nums">
            <span>Recebimento do período ({metrics.realizedPercent}%)</span>
            <span>Faturamento previsto: {formatCurrency(metrics.forecastedIncome)}</span>
          </div>
        </div>
      </div>

      {/* 3 Mini-Cards Cupertino (A Receber · Faturas Futuras · Saque Parceiro) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setActiveTab('forecast');
            setCategoryFilter(null);
          }}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="space-y-1 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
              A receber
            </span>
            <span className="text-xl font-semibold tracking-[-0.03em] text-[#241208] tabular-nums block">
              {formatCurrency(metrics.pendingIncome)}
            </span>
            <span className="text-[11px] text-[#7A6353] block">
              {metrics.pendingOrdersCount > 0
                ? `${metrics.pendingOrdersCount} encomenda(s) em aberto`
                : 'Tudo recebido no período'}
            </span>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] flex items-center justify-center text-[#9B6B36] shrink-0">
            <ArrowDownLeft className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('future');
            setCategoryFilter(null);
          }}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="space-y-1 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
              Faturas & Futuros
            </span>
            <span className="text-xl font-semibold tracking-[-0.03em] text-[#8C5A2B] tabular-nums block">
              {formatCurrency(totalPendingFutureAll)}
            </span>
            <span className="text-[11px] text-[#7A6353] block truncate">
              {futureInvoiceGroups.length > 0
                ? `Próxima: ${formatDate(futureInvoiceGroups[0].nextDueDate)} · fora do caixa`
                : 'Nenhuma fatura em aberto'}
            </span>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] flex items-center justify-center text-[#8C5A2B] shrink-0">
            <CreditCard className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (allPendingPartnerOrders.length > 0) openPayoutModal();
            else {
              setActiveTab('partner');
              setCategoryFilter(null);
            }
          }}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="space-y-1 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
              Saque Parceiro
            </span>
            <span className="text-xl font-semibold tracking-[-0.03em] text-[#241208] tabular-nums block">
              {formatCurrency(totalPendingPartnerAll)}
            </span>
            <span className="text-[11px] text-[#7A6353] block truncate">
              {allPendingPartnerOrders.length > 0
                ? `${allPendingPartnerOrders.length} disponível(is) · Toque para sacar`
                : 'Todas quitadas'}
            </span>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-[#241208] flex items-center justify-center text-[#DDA96D] shrink-0">
            <Wallet className="w-4 h-4" />
          </div>
        </button>
      </div>

      {/* FATURAS DE CARTÃO & LANÇAMENTOS FUTUROS (PALETA CHOCOLATE & CARAMELO) */}
      {futureInvoiceGroups.length > 0 && (
        <div className="p-5 rounded-[24px] apple-card space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#241208] flex items-center justify-center text-[#DDA96D] shrink-0">
                <CreditCard className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208]">
                    Faturas & Lançamentos Futuros
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#8C5A2B] text-[10px] font-semibold tabular-nums">
                    {allPendingFutureExpenses.length} em aberto · Fora do caixa
                  </span>
                </div>
                <p className="text-xs text-[#7A6353] tabular-nums">
                  Total a vencer:{' '}
                  <strong className="text-[#241208]">{formatCurrency(totalPendingFutureAll)}</strong>
                  {' • '}Só sai do seu Saldo Real quando você confirmar o pagamento da fatura.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveTab('future');
                setCategoryFilter(null);
              }}
              className="apple-pill-btn px-3.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap self-start md:self-auto"
            >
              Ver no extrato
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {futureInvoiceGroups.map((group) => {
              const isExpanded = expandedInvoiceMonth === group.monthKey;
              const isOverdue = group.nextDueDate < todayStr;
              return (
                <div
                  key={group.monthKey}
                  className={`rounded-2xl border p-4 space-y-3 transition-all duration-300 ${
                    isOverdue
                      ? 'border-rose-300 bg-rose-50/30'
                      : 'border-[#2E1609]/[0.08] bg-[#FAF7F2]/75 hover:border-[#C69255]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-[#241208]">
                          Fatura {group.label}
                        </span>
                        {isOverdue && (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9px] font-bold uppercase">
                            Vencida
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-[#7A6353] block tabular-nums mt-0.5">
                        Vence {formatDate(group.nextDueDate)} • {group.transactions.length} lançamento(s)
                      </span>
                    </div>
                    <span className="text-sm font-semibold text-[#241208] tabular-nums shrink-0">
                      {formatCurrency(group.totalAmount)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2E1609]/[0.06]">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedInvoiceMonth(isExpanded ? null : group.monthKey)
                      }
                      className="text-[11px] font-medium text-[#6A5545] hover:text-[#241208] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>Ocultar itens</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>Ver itens ({group.transactions.length})</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePayInvoiceGroup(group)}
                      className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Check className="w-3 h-3 text-[#DDA96D]" />
                      <span>Pagar Fatura</span>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="pt-2 border-t border-[#2E1609]/[0.06] space-y-1.5 max-h-52 overflow-y-auto pr-1">
                      {group.transactions.map((tx) => (
                        <div
                          key={tx.id}
                          className="p-2.5 rounded-xl bg-white border border-[#2E1609]/[0.06] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#241208] truncate">
                              {tx.description}
                            </div>
                            <div className="text-[10px] text-[#7A6353] truncate">
                              {tx.supplier ? `${tx.supplier} · ` : ''}
                              {tx.cardName ? `${tx.cardName} · ` : ''}
                              Compra {formatDate(extractLocalDateYmd(tx.date))}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="font-semibold text-[#8C5A2B] tabular-nums">
                              {formatCurrency(tx.amount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleSingleTxPaid(tx)}
                              title="Marcar apenas este item como pago"
                              className="px-2 py-0.5 rounded-full bg-[#FAF7F2] hover:bg-[#241208] text-[#241208] hover:text-white border border-[#2E1609]/[0.1] text-[10px] font-medium transition-colors cursor-pointer"
                            >
                              Pagar
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                totalCategoryExpenses > 0
                  ? Math.max(2, Math.round((item.total / totalCategoryExpenses) * 100))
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
                      setActiveTab(item.paidTotal > 0 ? 'all' : 'future');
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
                    <span className="text-xs font-semibold text-[#241208] tabular-nums shrink-0">
                      {formatCurrency(item.total)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#EAE0D5] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#8C5A2B] to-[#C69255] rounded-full transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#8E7765] tabular-nums gap-1">
                    <span className="truncate">
                      {item.count} compra(s)
                      {item.futureTotal > 0 && (
                        <span className="text-[#9B6B36] font-semibold">
                          {' '}· {formatCurrency(item.futureTotal)} crédito
                        </span>
                      )}
                    </span>
                    <span className="shrink-0">{pct}%</span>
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
              <SlidingTabs
                idPrefix="extrato-tabs"
                variant="light"
                size="sm"
                value={activeTab}
                onChange={(nextTab) => {
                  setActiveTab(nextTab);
                  if (nextTab !== 'expenses' && nextTab !== 'future' && nextTab !== 'all') {
                    setCategoryFilter(null);
                  }
                }}
                options={[
                  { id: 'all', label: 'Tudo' },
                  { id: 'realized', label: 'Entrou' },
                  { id: 'forecast', label: `A receber (${metrics.pendingOrdersCount})` },
                  { id: 'partner', label: `Parceiro (${metrics.partnerCount})` },
                  { id: 'expenses', label: `Saídas (${metrics.expensesCount})` },
                  { id: 'future', label: `Futuros / Crédito (${allPendingFutureExpenses.length})` },
                ]}
              />
            </div>
          </div>

          {/* Busca rápida no extrato (expande suavemente ao focar) */}
          <div className="relative w-full max-w-[280px] focus-within:max-w-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]">
            <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar cliente, notinha, loja..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 rounded-full apple-input text-xs text-[#241208]"
            />
          </div>
        </div>

        {unifiedRows.length === 0 ? (
          <div key={`extrato-empty-${activeTab}`} className="py-12 text-center text-xs text-[#8E7765] apple-panel-enter">
            Nenhum lançamento encontrado neste filtro.
          </div>
        ) : (
          <div key={`extrato-list-${activeTab}`} className="divide-y divide-[#2E1609]/[0.06] apple-panel-enter">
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
              const isFuture = isPendingTransaction(t);
              const isCreditOrScheduled =
                isFuture || t.paymentMethod === 'credit' || Boolean(t.dueDate);
              return (
                <div
                  key={row.id}
                  className={`px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isFuture
                      ? 'bg-[#FAF2E6]/45 hover:bg-[#FAF2E6]/75'
                      : 'hover:bg-[#FAF7F2]/70'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                        t.type === 'income'
                          ? 'bg-emerald-500'
                          : isFuture
                          ? 'bg-[#C69255]'
                          : 'bg-rose-500'
                      }`}
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs sm:text-sm font-semibold text-[#241208]">
                          {t.description}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF6F0] border border-[#2E1609]/[0.07] text-[10px] font-medium text-[#6A5545]">
                          {t.category}
                        </span>
                        {t.paymentMethod && (
                          <span className="px-2 py-0.5 rounded-full bg-white border border-[#2E1609]/[0.07] text-[10px] font-medium text-[#8E7765]">
                            {PAYMENT_METHOD_LABELS[t.paymentMethod]}
                            {t.cardName ? ` · ${t.cardName}` : ''}
                          </span>
                        )}
                        {isFuture ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[10px] font-semibold text-[#8C5A2B] inline-flex items-center gap-1">
                            <CalendarClock className="w-2.5 h-2.5" />
                            <span>
                              Fatura {t.dueDate ? formatDate(t.dueDate) : formatDate(row.sortDate)}
                            </span>
                          </span>
                        ) : (
                          t.paymentMethod === 'credit' &&
                          t.paidAt && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                              Fatura paga em {formatDate(t.paidAt)}
                            </span>
                          )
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
                        <span>
                          {isFuture
                            ? `Compra em ${formatDate(extractLocalDateYmd(t.date))} · fora do caixa`
                            : formatDateTime(t.date)}
                        </span>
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

                      {t.stockItems && t.stockItems.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[10px] font-semibold text-emerald-800 inline-flex items-center gap-1">
                            <PackagePlus className="w-3 h-3 text-emerald-600" />
                            Estoque:
                          </span>
                          {t.stockItems.map((si, idx) => (
                            <span
                              key={`${t.id}-st-${idx}`}
                              className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-[10px] font-medium"
                            >
                              +{si.totalQuantity.toLocaleString('pt-BR')} {si.unit} {si.name}
                              {si.createdNewIngredient ? ' (Novo)' : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-5 sm:pl-0">
                    <div className="text-left sm:text-right">
                      <span
                        className={`text-sm font-semibold tabular-nums block ${
                          t.type === 'income'
                            ? 'text-emerald-700'
                            : isFuture
                            ? 'text-[#8C5A2B]'
                            : 'text-rose-700'
                        }`}
                      >
                        {t.type === 'income' ? '+' : '-'} {formatCurrency(t.amount)}
                      </span>
                      {isFuture && (
                        <span className="text-[10px] text-[#9B6B36] font-medium block">
                          Lançamento futuro
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {t.type === 'expense' && isFuture && (
                        <button
                          type="button"
                          onClick={() => handleToggleSingleTxPaid(t)}
                          className="px-2.5 py-1 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                          title="Pagar agora e descontar do caixa"
                        >
                          <Check className="w-3 h-3 text-[#DDA96D]" />
                          <span>Pagar</span>
                        </button>
                      )}
                      {t.type === 'expense' && !isFuture && isCreditOrScheduled && (
                        <button
                          type="button"
                          onClick={() => handleToggleSingleTxPaid(t)}
                          className="p-1.5 text-[#8E7765] hover:text-[#9B6B36] rounded-full hover:bg-[#FAF2E6] cursor-pointer"
                          title="Voltar para Lançamentos Futuros"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                        </button>
                      )}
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
                        onClick={() => handleDeleteTx(t)}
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
        </div>
      )}

      {/* ======================= MODAL: SOLICITAR / REGISTRAR SAQUE DO PARCEIRO ======================= */}
      {isPayoutModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsPayoutModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-2xl bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[28px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[92dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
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

      {/* ======================= MODAL: REGISTRAR / EDITAR COMPRA, SAÍDA OU ENTRADA ======================= */}
      {isTxModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsTxModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-xl bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[28px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[92dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-semibold text-[#241208] tracking-[-0.015em]">
                  {editingTx
                    ? 'Editar lançamento'
                    : txType === 'expense'
                    ? 'Novo Lançamento'
                    : 'Nova Entrada'}
                </h3>
                {txType === 'expense' && (
                  <p className="text-[11px] text-[#7A6353]">
                    {editingTx
                      ? isStockCategory || txStockItems.length > 0
                        ? 'Você pode corrigir valores, quantidades ou insumos — o Estoque ajusta apenas a diferença.'
                        : 'Ajuste os dados deste lançamento e salve as alterações.'
                      : isStockCategory
                      ? 'Os itens informados entram direto no Estoque e atualizam o custo da Ficha Técnica.'
                      : 'Registre a saída em segundos — compras no crédito vão direto para Faturas Futuras.'}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsTxModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer shrink-0"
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
              <div className="grid grid-cols-2 gap-1 bg-[#EFE8DF] p-1 rounded-full">
                <button
                  type="button"
                  onClick={() => {
                    setTxType('expense');
                    if (!EXPENSE_CATEGORIES.includes(txCategory)) {
                      setTxCategory(EXPENSE_CATEGORIES[0]);
                    }
                  }}
                  className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                    txType === 'expense'
                      ? 'bg-[#241208] text-white shadow-xs'
                      : 'text-[#7A6353] hover:text-[#241208]'
                  }`}
                >
                  Compra / Saída
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxType('income');
                    if (!INCOME_CATEGORIES.includes(txCategory)) setTxCategory(INCOME_CATEGORIES[0]);
                  }}
                  className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                    txType === 'income'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'text-[#7A6353] hover:text-[#241208]'
                  }`}
                >
                  Entrada
                </button>
              </div>

              {/* Leitura de notinha por foto */}
              {txType === 'expense' && !editingTx && (
                <div className="px-4 py-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.09] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <input
                    ref={aiScanInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleSelectAndScanReceipt(e)}
                    className="hidden"
                  />
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-white border border-[#2E1609]/[0.08] text-[#9B6B36] flex items-center justify-center shrink-0">
                      <ScanLine className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-semibold text-[#241208] block leading-tight">
                        Ler notinha por foto
                      </span>
                      <span className="text-[11px] text-[#7A6353] block">
                        Extrai mercado, itens e preços automaticamente
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isScanningReceipt}
                    onClick={() => aiScanInputRef.current?.click()}
                    className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-60 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-all cursor-pointer"
                  >
                    {isScanningReceipt ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 text-[#DDA96D] animate-spin" />
                        <span>Lendo cupom...</span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5 text-[#DDA96D]" />
                        <span>Enviar foto</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* 1. Categoria (define automaticamente se entra no Estoque!) */}
              <div className="space-y-1.5">
                <label className="block font-semibold text-[#241208]">Categoria</label>
                <div className="flex flex-wrap gap-1.5">
                  {(txType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTxCategory(cat)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                        txCategory === cat
                          ? 'bg-[#241208] text-white border-[#241208] shadow-2xs'
                          : 'bg-white text-[#5A4435] border-[#2E1609]/[0.09] hover:border-[#C69255]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. SEÇÃO DIRETA DE ESTOQUE (SEMPRE ATIVA para Insumos & Mercado e Embalagens — inclusive ao editar!) */}
              {txType === 'expense' && (isStockCategory || txStockItems.length > 0) && (
                <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#E5D5C3] space-y-3">
                  {/* Cabeçalho + Ações: Botão Expandir Lista Completa + Botão "+" Novo Insumo */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-xl bg-[#241208] text-[#DDA96D] flex items-center justify-center shrink-0">
                        <PackagePlus className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold text-[#241208] block leading-tight">
                          {editingTx
                            ? 'Itens comprados (ajusta diferença no Estoque)'
                            : 'Itens comprados (entram no Estoque)'}
                        </span>
                        <span className="text-[10.5px] text-[#7A6353] block">
                          {editingTx
                            ? 'Corrija quantidades, preços, remova ou adicione novos insumos — só a diferença é aplicada.'
                            : <>Selecione da lista ou clique em <strong>+</strong> para cadastrar algo novo na hora.</>}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Barra de Ação: [Expandir lista de insumos (X)] + [+ Novo insumo] */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsStockPickerOpen((v) => !v);
                        setIsNewIngredientFormOpen(false);
                      }}
                      className={`flex-1 px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        isStockPickerOpen
                          ? 'bg-white border-[#C69255] ring-2 ring-[#C69255]/15'
                          : 'bg-white border-[#2E1609]/[0.12] hover:border-[#C69255]'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-xs font-medium text-[#241208] truncate">
                        <Search className="w-3.5 h-3.5 text-[#9B6B36] shrink-0" />
                        <span className="truncate">
                          {isStockPickerOpen
                            ? 'Fechar lista de insumos'
                            : txStockItems.length > 0
                            ? `Selecionar mais insumos (${ingredients.length} cadastrados)`
                            : `Selecionar itens da lista (${ingredients.length} cadastrados)`}
                        </span>
                      </span>
                      {isStockPickerOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#7A6353] shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#7A6353] shrink-0" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isNewIngredientFormOpen) {
                          setIsNewIngredientFormOpen(false);
                        } else {
                          handleOpenNewIngredientForm('');
                        }
                      }}
                      title="Cadastrar novo insumo que ainda não está no Estoque (ex: Nutella)"
                      className={`h-10 px-3.5 rounded-xl font-semibold text-xs inline-flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                        isNewIngredientFormOpen
                          ? 'bg-[#EFE8DF] text-[#241208] border border-[#2E1609]/[0.12]'
                          : 'bg-[#241208] hover:bg-[#3A1E0E] text-white shadow-xs'
                      }`}
                    >
                      <Plus className={`w-4 h-4 ${isNewIngredientFormOpen ? 'text-[#241208] rotate-45' : 'text-[#DDA96D]'} transition-transform`} />
                      <span className="hidden sm:inline">Novo item</span>
                    </button>
                  </div>

                  {/* LISTA EXPANSÍVEL E ROLÁVEL (suporta 100+ insumos com busca + multi-seleção!) */}
                  {isStockPickerOpen && (
                    <div className="apple-expand rounded-2xl bg-white border border-[#E5D5C3] shadow-[0_8px_24px_-12px_rgba(36,18,8,0.14)] overflow-hidden">
                      <div className="p-2.5 border-b border-[#2E1609]/[0.07] bg-[#FAF7F2]/60 flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            autoFocus
                            placeholder="Filtrar lista (ex: Leite Condensado, Nutella, Forminha)..."
                            value={stockSearchQuery}
                            onChange={(e) => setStockSearchQuery(e.target.value)}
                            className="w-full pl-8 pr-3 py-2 rounded-xl apple-input text-xs text-[#241208]"
                          />
                        </div>
                        {stockSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setStockSearchQuery('')}
                            className="p-1.5 rounded-lg text-[#8E7765] hover:text-[#241208] hover:bg-[#EFE8DF] cursor-pointer"
                            title="Limpar busca"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="max-h-56 overflow-y-auto divide-y divide-[#2E1609]/[0.05]">
                        {matchingIngredients.length === 0 ? (
                          <div className="p-4 text-center space-y-2.5">
                            <p className="text-xs text-[#7A6353]">
                              &ldquo;{stockSearchQuery.trim()}&rdquo; ainda não está cadastrado no Estoque.
                            </p>
                            <button
                              type="button"
                              onClick={() => handleOpenNewIngredientForm(stockSearchQuery)}
                              className="px-3.5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                              <span>Cadastrar &ldquo;{stockSearchQuery.trim()}&rdquo; no estoque</span>
                            </button>
                          </div>
                        ) : (
                          <>
                            {matchingIngredients.map((ing) => {
                              const isPicked = selectedStockIngredientIds.has(ing.id);
                              return (
                                <button
                                  key={ing.id}
                                  type="button"
                                  onClick={() => handleToggleIngredientInPurchase(ing)}
                                  className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                                    isPicked ? 'bg-[#FAF2E6]/85' : 'hover:bg-[#FAF7F2]'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                        isPicked
                                          ? 'bg-[#241208] border-[#241208] text-[#DDA96D]'
                                          : 'border-[#2E1609]/25 bg-white'
                                      }`}
                                    >
                                      {isPicked && <Check className="w-3 h-3" />}
                                    </span>
                                    <div className="min-w-0">
                                      <span className="font-semibold text-[#241208] text-xs block truncate">
                                        {ing.name}
                                      </span>
                                      <span className="text-[10.5px] text-[#7A6353] block tabular-nums">
                                        Emb. {ing.packageQuantity}
                                        {ing.unit} • Estoque atual: {ing.currentStock.toLocaleString('pt-BR')}
                                        {ing.unit}
                                      </span>
                                    </div>
                                  </div>
                                  <span className="text-[11px] font-semibold text-[#6A5545] tabular-nums shrink-0">
                                    {ing.packageCost > 0 ? formatCurrency(ing.packageCost) : '—'}
                                  </span>
                                </button>
                              );
                            })}

                            {stockSearchQuery.trim().length >= 2 && !hasExactIngredientMatch && (
                              <div className="p-2.5 bg-[#FFFBF4]">
                                <button
                                  type="button"
                                  onClick={() => handleOpenNewIngredientForm(stockSearchQuery)}
                                  className="w-full px-3 py-2 rounded-xl bg-white hover:bg-[#FAF2E6] border border-dashed border-[#C69255] text-[#8C5A2B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3.5 h-3.5 text-[#9B6B36]" />
                                  <span>
                                    Não encontrou? Cadastrar &ldquo;{stockSearchQuery.trim()}&rdquo; no estoque
                                  </span>
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      <div className="px-3 py-2 bg-[#FAF7F2] border-t border-[#2E1609]/[0.07] flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#7A6353]">
                          {txStockItems.length} item(ns) marcado(s)
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsStockPickerOpen(false)}
                          className="px-3 py-1 rounded-full bg-[#241208] text-white font-semibold cursor-pointer"
                        >
                          Concluir seleção
                        </button>
                      </div>
                    </div>
                  )}

                  {/* MINI-FORMULÁRIO "+" PARA CADASTRAR NOVO INSUMO DIRETO NA COMPRA */}
                  {isNewIngredientFormOpen && (
                    <div className="apple-expand p-3.5 rounded-2xl bg-white border border-[#C69255]/55 shadow-xs space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#241208]">
                          Novo item no estoque
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsNewIngredientFormOpen(false)}
                          className="text-[11px] text-[#8E7765] hover:text-[#241208] cursor-pointer"
                        >
                          Fechar
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-semibold text-[#5A4435] mb-0.5">
                            Nome do insumo *
                          </label>
                          <input
                            type="text"
                            autoFocus
                            placeholder="Ex: Nutella 650g, Pistache, Forminha nº 4..."
                            value={newIngName}
                            onChange={(e) => setNewIngName(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl apple-input text-xs text-[#241208]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#5A4435] mb-0.5">
                            Unidade
                          </label>
                          <select
                            value={newIngUnit}
                            onChange={(e) => setNewIngUnit(e.target.value as Ingredient['unit'])}
                            className="w-full px-2.5 py-2 rounded-xl apple-input text-xs text-[#241208]"
                          >
                            {INGREDIENT_UNIT_OPTIONS.map((u) => (
                              <option key={u.value} value={u.value}>
                                {u.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-[#5A4435] mb-0.5">
                            Qtd comprada
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Ex: 2"
                            value={newIngPackagesCount}
                            onChange={(e) => setNewIngPackagesCount(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-xl apple-input text-xs font-semibold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#5A4435] mb-0.5">
                            Peso/Tam. ({newIngUnit})
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Ex: 650"
                            value={newIngPkgQty}
                            onChange={(e) => {
                              setNewIngPkgQty(e.target.value);
                              setNewIngMinAlert(e.target.value);
                            }}
                            className="w-full px-2.5 py-2 rounded-xl apple-input text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#5A4435] mb-0.5">
                            Preço un. (R$)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Ex: 44,90"
                            value={newIngPkgCost}
                            onChange={(e) => setNewIngPkgCost(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-xl apple-input text-xs font-semibold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#5A4435] mb-0.5">
                            Alerta mín. ({newIngUnit})
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Ex: 650"
                            value={newIngMinAlert}
                            onChange={(e) => setNewIngMinAlert(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-xl apple-input text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-[#6A5545] tabular-nums">
                          Entra{' '}
                          <strong className="text-emerald-700">
                            +
                            {(
                              Math.round(
                                (parseMoneyInput(newIngPackagesCount) || 1) *
                                  (parseMoneyInput(newIngPkgQty) || 1) *
                                  100
                              ) / 100
                            ).toLocaleString('pt-BR')}{' '}
                            {newIngUnit}
                          </strong>
                          {parseMoneyInput(newIngPkgCost) > 0 && (
                            <>
                              {' · '}Total:{' '}
                              <strong className="text-[#241208]">
                                {formatCurrency(
                                  roundMoney(
                                    (parseMoneyInput(newIngPackagesCount) || 1) *
                                      parseMoneyInput(newIngPkgCost)
                                  )
                                )}
                              </strong>
                            </>
                          )}
                        </span>

                        <button
                          type="button"
                          onClick={handleCreateAndAddNewIngredient}
                          className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                          <span>Adicionar à compra</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* ITENS SELECIONADOS NESTA COMPRA (com Qtd e Preço editáveis direto na linha!) */}
                  {txStockItems.length > 0 && (
                    <div className="pt-2.5 border-t border-[#2E1609]/[0.08] space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[#5A4435]">
                        <span>Itens desta compra ({txStockItems.length})</span>
                        {stockItemsSubtotal > 0 && (
                          <span className="text-[#241208] tabular-nums">
                            Soma: {formatCurrency(stockItemsSubtotal)}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                        <AnimatePresence initial={false}>
                        {txStockItems.map((si, idx) => (
                          <motion.div
                            key={`draft-si-${si.ingredientId || si.name}-${idx}`}
                            layout
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, overflow: 'hidden' }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className="p-2.5 rounded-xl bg-white border border-[#2E1609]/[0.08] space-y-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span className="font-semibold text-[#241208] truncate">
                                  {si.name}
                                </span>
                                <span className="text-[10px] text-[#8E7765] tabular-nums">
                                  ({si.packageQuantity}
                                  {si.unit}/emb)
                                </span>
                                {si.createdNewIngredient && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#8C5A2B] text-[9px] font-bold uppercase">
                                    Novo no estoque
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveStockItemFromPurchase(idx)}
                                className="p-1 rounded-full hover:bg-rose-50 text-[#8E7765] hover:text-rose-700 cursor-pointer shrink-0"
                                title="Remover item"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
                              <div>
                                <label className="block text-[9.5px] font-semibold text-[#7A6353] mb-0.5">
                                  Qtd comprada
                                </label>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  value={si.packagesCount}
                                  onChange={(e) =>
                                    handleUpdateStockItemInline(idx, {
                                      packagesCount: parseFloat(e.target.value) || 1,
                                    })
                                  }
                                  className="w-full px-2.5 py-2 rounded-lg apple-input text-xs font-semibold tabular-nums"
                                />
                              </div>

                              <div>
                                <label className="block text-[9.5px] font-semibold text-[#7A6353] mb-0.5">
                                  Preço un. (R$)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={si.packageCost}
                                  onChange={(e) =>
                                    handleUpdateStockItemInline(idx, {
                                      packageCost: parseFloat(e.target.value) || 0,
                                    })
                                  }
                                  className="w-full px-2.5 py-2 rounded-lg apple-input text-xs font-semibold tabular-nums"
                                />
                              </div>

                              <div className="col-span-2 sm:col-span-1 flex sm:block items-center justify-between sm:text-right pt-1 sm:pt-0 sm:pb-1 border-t sm:border-t-0 border-[#2E1609]/[0.06]">
                                <span className="text-[10.5px] text-emerald-700 font-semibold block tabular-nums">
                                  +{si.totalQuantity.toLocaleString('pt-BR')} {si.unit}
                                </span>
                                <span className="text-xs font-semibold text-[#241208] tabular-nums">
                                  {formatCurrency(si.totalCost)}
                                </span>
                              </div>
                            </div>
                          </motion.div>
                        ))}
                        </AnimatePresence>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Valor Total + Data */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-[#241208]">Valor Total (R$) *</label>
                    {txStockItems.length > 0 &&
                      stockItemsSubtotal > 0 &&
                      (amountEditedManually || Math.abs(stockItemsSubtotal - parseMoneyInput(txAmount)) > 0.005) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTxAmount(stockItemsSubtotal.toFixed(2).replace('.', ','));
                          setAmountEditedManually(false);
                        }}
                        className="text-[10px] font-semibold text-[#9B6B36] hover:underline cursor-pointer"
                      >
                        Usar soma ({formatCurrency(stockItemsSubtotal)})
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    required={
                      txStockItems.length === 0 &&
                      !(isStockCategory && isNewIngredientFormOpen && newIngName.trim().length > 0)
                    }
                    placeholder="Ex: 145,90"
                    value={txAmount}
                    onChange={(e) => {
                      setTxAmount(e.target.value);
                      setAmountEditedManually(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-base font-semibold text-[#241208] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    {txType === 'expense' ? 'Data da compra *' : 'Data *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setTxDate(nextDate);
                      if (!editingTx && txPaymentMethod === 'credit' && nextDate) {
                        setTxDueDate(
                          calculateCreditCardFirstDueDate(
                            nextDate,
                            creditCardClosingDay,
                            creditCardDueDay
                          )
                        );
                      }
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  />
                </div>
              </div>

              {/* 4. Forma de Pagamento (Crédito/Boleto já vão AUTOMATICAMENTE para Futuros!) */}
              <div className="space-y-2">
                <label className="block font-semibold text-[#241208]">Forma de pagamento</label>
                <div className="flex flex-wrap gap-1.5">
                  {PAYMENT_METHOD_OPTIONS.map((pm) => (
                    <button
                      key={pm.value}
                      type="button"
                      onClick={() => handleSelectPaymentMethod(pm.value)}
                      className={`px-3.5 py-1.5 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                        txPaymentMethod === pm.value
                          ? 'bg-[#241208] text-white border-[#241208] shadow-2xs'
                          : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                      }`}
                    >
                      {pm.label}
                    </button>
                  ))}
                </div>

                {/* Campos limpos de Fatura / Parcelamento (aparecem direto ao clicar Crédito ou Boleto — SEM checkbox!) */}
                {isFutureMode && (
                  <div className="p-3.5 rounded-2xl bg-[#FAF2E6]/85 border border-[#E8D4BA] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#6E451E] inline-flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-[#9B6B36]" />
                        {txPaymentMethod === 'credit'
                          ? 'Fatura do Cartão · entra em Futuros (não tira do caixa agora)'
                          : 'Boleto a vencer · entra em Futuros (não tira do caixa agora)'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {!editingTx && txPaymentMethod === 'credit' && (
                        <div>
                          <label className="block text-[10px] font-semibold text-[#6A5545] mb-0.5">
                            Parcelas
                          </label>
                          <select
                            value={txInstallments}
                            onChange={(e) => setTxInstallments(parseInt(e.target.value, 10) || 1)}
                            className="w-full px-2.5 py-2 rounded-xl bg-white border border-[#E2CEB5] text-xs text-[#241208] font-medium"
                          >
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map((n) => (
                              <option key={n} value={n}>
                                {n === 1 ? '1x na fatura' : `${n}x parcelado`}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-[10px] font-semibold text-[#6A5545] mb-0.5">
                          {txInstallments > 1 ? '1ª fatura (venc.)' : 'Vencimento'}
                        </label>
                        <input
                          type="date"
                          value={txDueDate}
                          onChange={(e) => setTxDueDate(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-white border border-[#E2CEB5] text-xs text-[#241208]"
                        />
                      </div>

                      {txPaymentMethod === 'credit' && (
                        <div>
                          <label className="block text-[10px] font-semibold text-[#6A5545] mb-0.5">
                            Cartão (opcional)
                          </label>
                          <input
                            type="text"
                            placeholder="Ex: Nubank, Inter"
                            value={txCardName}
                            onChange={(e) => setTxCardName(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-xl bg-white border border-[#E2CEB5] text-xs text-[#241208]"
                          />
                        </div>
                      )}
                    </div>

                    {!editingTx && txInstallments > 1 && (parseMoneyInput(txAmount) || stockItemsSubtotal) > 0 && (
                      <div className="text-[11px] text-[#7A4E24] font-medium tabular-nums">
                        {txInstallments}x de{' '}
                        <strong>
                          {formatCurrency(
                            splitInstallmentAmounts(
                              parseMoneyInput(txAmount) || stockItemsSubtotal,
                              txInstallments
                            )[0]
                          )}
                        </strong>{' '}
                        · vence de {formatDate(txDueDate)} até{' '}
                        {formatDate(
                          addMonthsToYmd(
                            txDueDate,
                            txInstallments - 1,
                            parseInt(txDueDate.split('-')[2] || String(creditCardDueDay), 10) ||
                              creditCardDueDay
                          )
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 5. Descrição + Loja/Fornecedor */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    {isStockCategory || txStockItems.length > 0
                      ? 'Descrição (opcional)'
                      : 'O que foi comprado / recebido? *'}
                  </label>
                  <input
                    type="text"
                    required={!isStockCategory && txStockItems.length === 0}
                    placeholder={
                      isStockCategory
                        ? 'Preenche automático pelos itens'
                        : txType === 'expense'
                        ? 'Ex: Espátula inox, conta de gás...'
                        : 'Ex: Venda balcão 2 caixas'
                    }
                    value={txDescription}
                    onChange={(e) => setTxDescription(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl apple-input text-xs text-[#241208]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    {txType === 'expense' ? 'Loja / Fornecedor' : 'Origem / Cliente'}
                  </label>
                  <input
                    type="text"
                    placeholder={txType === 'expense' ? 'Ex: Atacadão, Shopee...' : 'Ex: Balcão, Feira...'}
                    value={txSupplier}
                    onChange={(e) => setTxSupplier(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl apple-input text-xs text-[#241208]"
                  />
                </div>
              </div>

              {/* 6. Foto da Notinha + Observação (compactos) */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  placeholder="Observação ou nº da nota (opcional)..."
                  value={txNotes}
                  onChange={(e) => setTxNotes(e.target.value)}
                  className="flex-1 px-3.5 py-2 rounded-xl apple-input text-xs text-[#241208]"
                />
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
                  className="apple-pill-btn px-3.5 py-2 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#9B6B36]" />
                  <span>
                    {isCompressingReceipt ? 'Anexando...' : txReceiptUrl ? 'Trocar foto' : 'Foto da notinha'}
                  </span>
                </button>
              </div>

              {txReceiptUrl && (
                <div className="flex items-center gap-3">
                  <div className="relative w-24 h-24 rounded-xl overflow-hidden bg-white ring-1 ring-[#2E1609]/[0.1] shrink-0">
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
                  {txType === 'expense' && (
                    <button
                      type="button"
                      disabled={isScanningReceipt}
                      onClick={() => void scanReceiptImageDataUrl(txReceiptUrl)}
                      className="apple-pill-btn px-3.5 py-2 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <ScanLine className={`w-3.5 h-3.5 text-[#9B6B36] ${isScanningReceipt ? 'animate-pulse' : ''}`} />
                      <span>{isScanningReceipt ? 'Lendo cupom...' : 'Ler itens da foto'}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Ações */}
              <div className="pt-3 border-t border-[#2E1609]/[0.07] flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsTxModalOpen(false)}
                  className="apple-pill-btn px-4 py-2.5 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                {!editingTx && (
                  <button
                    type="button"
                    onClick={() => saveTransaction(true)}
                    className="px-4 py-2.5 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.14] text-[#241208] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#9B6B36]" />
                    <span>Salvar e lançar outra</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-semibold shadow-[0_6px_16px_-4px_rgba(36,18,8,0.35)] cursor-pointer"
                >
                  {editingTx
                    ? 'Salvar alterações'
                    : isFutureMode
                    ? txInstallments > 1
                      ? `Lançar em ${txInstallments}x`
                      : 'Lançar na Fatura'
                    : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: CONFIGURAR MARCO ZERO & CARTÃO DE CRÉDITO ======================= */}
      {isMarcoZeroModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsMarcoZeroModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-md bg-[#FFFDFA] rounded-t-[26px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">
                  Marco Zero & Cartão de Crédito
                </h3>
                <p className="text-[11px] text-[#7A6353]">
                  Abertura do caixa, corte dos recebíveis e datas da fatura do cartão.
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
                const parsedClosing = Math.min(28, Math.max(1, parseInt(mzCardClosingDay, 10) || 3));
                const parsedDue = Math.min(28, Math.max(1, parseInt(mzCardDueDay, 10) || 10));
                updateSettings({
                  financialCashZeroDate: mzCashZeroDate || '2026-12-15',
                  financialReceivableStartDate: mzReceivableStartDate || '2026-11-22',
                  financialOpeningBalance: parsedOpening,
                  creditCardClosingDay: parsedClosing,
                  creditCardDueDay: parsedDue,
                  creditCardDefaultName: mzCardDefaultName.trim() || undefined,
                });
                setIsMarcoZeroModalOpen(false);
                showToast('Configurações salvas e sincronizadas na nuvem!');
              }}
              className="p-5 overflow-y-auto space-y-4 text-xs"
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
                  Pagamentos e gastos anteriores a esta data ficam fora do saldo atual.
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
              </div>

              {/* Configuração do Cartão de Crédito Padrão (Paleta Chocolate & Caramelo) */}
              <div className="p-3.5 rounded-2xl bg-[#FAF2E6]/85 border border-[#E8D4BA] space-y-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#9B6B36]" />
                  <span className="font-semibold text-[#241208]">Cartão de Crédito Padrão</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5A4435] mb-1">
                      Dia de fechamento
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={mzCardClosingDay}
                      onChange={(e) => setMzCardClosingDay(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2CEB5] text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5A4435] mb-1">
                      Dia de vencimento
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={mzCardDueDay}
                      onChange={(e) => setMzCardDueDay(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2CEB5] text-xs tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#5A4435] mb-1">
                    Nome padrão do cartão (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Nubank, Inter, Cartão da Loja"
                    value={mzCardDefaultName}
                    onChange={(e) => setMzCardDefaultName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2CEB5] text-xs"
                  />
                </div>
                <span className="text-[11px] text-[#7A5A3E] block leading-snug">
                  Usado para calcular automaticamente a fatura certa ao lançar compras no crédito.
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                <button
                  type="button"
                  onClick={() => setIsMarcoZeroModalOpen(false)}
                  className="apple-pill-btn px-4 py-2 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-semibold cursor-pointer"
                >
                  Salvar configurações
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

      {/* ======================= DIALOGS CUPERTINO (SUBSTITUEM CONFIRM NATIVO) ======================= */}
      {(() => {
        if (!deleteTxDialog) return null;
        const { tx, siblings, scope: deleteScope, revertStock } = deleteTxDialog;
        const targets = deleteScope === 'all' && siblings.length > 1 ? siblings : [tx];
        const linkedStockItems = targets.flatMap((item) => item.stockItems || []);
        const totalToDelete = roundMoney(targets.reduce((acc, item) => acc + item.amount, 0));

        return (
          <ConfirmDialog
            open={true}
            variant="danger"
            title={
              targets.length > 1
                ? `Excluir ${targets.length} parcelas?`
                : 'Excluir lançamento?'
            }
            description={`"${tx.description}" · ${formatCurrency(totalToDelete)}. Esta ação não pode ser desfeita.`}
            confirmLabel={
              targets.length > 1 ? `Excluir ${targets.length} parcelas` : 'Excluir lançamento'
            }
            onConfirm={confirmDeleteTx}
            onCancel={() => setDeleteTxDialog(null)}
          >
            {siblings.length > 1 && (
              <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-2">
                <span className="text-[11px] font-semibold text-[#241208] block">
                  Este lançamento faz parte de um parcelamento ({siblings.length} parcelas)
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTxDialog((prev) => (prev ? { ...prev, scope: 'all' } : null))
                    }
                    className={`px-3 py-2 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                      deleteScope === 'all'
                        ? 'bg-[#241208] text-white border-[#241208]'
                        : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                    }`}
                  >
                    Todas ({siblings.length}x)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTxDialog((prev) => (prev ? { ...prev, scope: 'single' } : null))
                    }
                    className={`px-3 py-2 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                      deleteScope === 'single'
                        ? 'bg-[#241208] text-white border-[#241208]'
                        : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                    }`}
                  >
                    Só esta parcela
                  </button>
                </div>
              </div>
            )}

            {linkedStockItems.length > 0 && (
              <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#FAF2E6]/85 border border-[#E8D4BA] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={revertStock}
                  onChange={(e) =>
                    setDeleteTxDialog((prev) =>
                      prev ? { ...prev, revertStock: e.target.checked } : null
                    )
                  }
                  className="mt-0.5 w-4 h-4 accent-[#241208] rounded cursor-pointer shrink-0"
                />
                <div className="min-w-0 space-y-1">
                  <span className="font-semibold text-[#241208] block leading-tight">
                    Estornar também os {linkedStockItems.length} item(ns) do Estoque
                  </span>
                  <span className="text-[11px] text-[#6E5949] block leading-snug">
                    {linkedStockItems
                      .slice(0, 3)
                      .map(
                        (s) =>
                          `${s.name} (-${s.totalQuantity.toLocaleString('pt-BR')}${s.unit})`
                      )
                      .join(' · ')}
                    {linkedStockItems.length > 3
                      ? ` e +${linkedStockItems.length - 3} item(ns)`
                      : ''}
                  </span>
                </div>
              </label>
            )}
          </ConfirmDialog>
        );
      })()}

      <ConfirmDialog
        open={Boolean(payInvoiceDialog)}
        variant="primary"
        title={payInvoiceDialog ? `Pagar fatura de ${payInvoiceDialog.group.label}?` : ''}
        description={
          payInvoiceDialog
            ? `${payInvoiceDialog.group.transactions.length} lançamento(s) totalizando ${formatCurrency(
                payInvoiceDialog.group.totalAmount
              )}. O valor será descontado do seu Saldo em Caixa na data escolhida.`
            : undefined
        }
        confirmLabel="Confirmar pagamento"
        onConfirm={confirmPayInvoiceGroup}
        onCancel={() => setPayInvoiceDialog(null)}
      >
        {payInvoiceDialog && (
          <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-1.5">
            <label className="block text-[11px] font-semibold text-[#241208]">
              Data do pagamento da fatura
            </label>
            <input
              type="date"
              value={payInvoiceDialog.paidAt}
              onChange={(e) =>
                setPayInvoiceDialog((prev) => (prev ? { ...prev, paidAt: e.target.value } : null))
              }
              className="w-full px-3 py-2 rounded-xl apple-input text-xs text-[#241208]"
            />
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(undoPayoutDialog)}
        variant="warning"
        title={undoPayoutDialog ? `Desfazer "${undoPayoutDialog.label}"?` : ''}
        description={
          undoPayoutDialog
            ? `${undoPayoutDialog.orderIds.length} encomenda(s) (${formatCurrency(
                undoPayoutDialog.totalAmount
              )}) voltarão para pendentes de saque.`
            : undefined
        }
        confirmLabel="Sim, desfazer saque"
        onConfirm={confirmUndoPayoutGroup}
        onCancel={() => setUndoPayoutDialog(null)}
      />

      <ReceiptReviewModal
        open={Boolean(receiptScanResult)}
        scanResult={receiptScanResult}
        ingredients={ingredients}
        onCancel={() => setReceiptScanResult(null)}
        onConfirm={handleConfirmReceiptReview}
      />
    </div>
  );
}
