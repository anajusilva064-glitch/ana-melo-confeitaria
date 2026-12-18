'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import {
  AllocationBaseMode,
  InvestmentGoal,
  InvestmentHorizon,
  InvestmentPriority,
} from '@/types';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  BreakdownEntry,
  HORIZON_LABELS,
  PRIORITY_LABELS,
  analyzeInvestmentDecision,
  computeFinancialHealthReport,
} from '@/lib/financial-planning';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CreditCard,
  Flame,
  Pencil,
  PiggyBank,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';

type PlanningSubTab = 'overview' | 'investments' | 'goals_stock';

type DetailModalKey =
  | null
  | 'metric_revenue'
  | 'metric_profit'
  | 'metric_future'
  | 'metric_runway'
  | 'pot_stock'
  | 'pot_fixed'
  | 'pot_reserve'
  | 'pot_investments'
  | 'pot_owner'
  | 'stock_low'
  | 'stock_waste';

type FundModalState = {
  fund: 'reserve' | 'investments';
  mode: 'deposit' | 'withdraw';
} | null;

export type FinancialPlanningViewProps = {
  currentCashBalance: number;
  todayStr: string;
  onShowToast: (msg: string) => void;
  onLaunchExpenseForInvestment: (
    goal: InvestmentGoal,
    options?: { paymentMethod?: 'pix' | 'credit'; installments?: number }
  ) => void;
};

const INVESTMENT_CATEGORIES = [
  'Equipamentos',
  'Ferramentas & Utensílios',
  'Estrutura & Ateliê',
  'Estoque Estratégico',
  'Marketing & Marca',
  'Outro Investimento',
];

function parseMoneyBr(raw: string): number {
  const cleaned = String(raw || '').replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const norm =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    return Math.round((parseFloat(norm) || 0) * 100) / 100;
  }
  if (cleaned.includes(',')) {
    return Math.round((parseFloat(cleaned.replace(',', '.')) || 0) * 100) / 100;
  }
  return Math.round((parseFloat(cleaned) || 0) * 100) / 100;
}

export default function FinancialPlanningView({
  currentCashBalance,
  todayStr,
  onShowToast,
  onLaunchExpenseForInvestment,
}: FinancialPlanningViewProps) {
  const {
    orders,
    transactions,
    addTransaction,
    ingredients,
    stockMovements,
    settings,
    financialPlan,
    updateFinancialPlan,
    addInvestmentGoal,
    updateInvestmentGoal,
    deleteInvestmentGoal,
  } = useStore();

  const [subTab, setSubTab] = useState<PlanningSubTab>('overview');
  const [horizonFilter, setHorizonFilter] = useState<'all' | InvestmentHorizon>('all');
  const [expandedInstallmentsId, setExpandedInstallmentsId] = useState<string | null>(null);

  // Simulador rápido de distribuição de um valor recebido hoje
  const [quickSplitAmount, setQuickSplitAmount] = useState('1000');

  // Edição dos percentuais dos potes
  const [isEditingPots, setIsEditingPots] = useState(false);
  const [potDraft, setPotDraft] = useState({
    allocationBase: financialPlan.allocationBase,
    stockPercent: financialPlan.stockPercent,
    fixedCostsPercent: financialPlan.fixedCostsPercent,
    emergencyReservePercent: financialPlan.emergencyReservePercent,
    investmentsPercent: financialPlan.investmentsPercent,
    ownerDrawPercent: financialPlan.ownerDrawPercent,
  });

  // Edição das metas (faturamento, reserva, fundo investimentos, teto de parcelas)
  const [isEditingGoals, setIsEditingGoals] = useState(false);
  const [goalRevenueInput, setGoalRevenueInput] = useState(String(financialPlan.monthlyRevenueGoal));
  const [goalReserveInput, setGoalReserveInput] = useState(String(financialPlan.emergencyReserveGoal));
  const [reserveCurrentInput, setReserveCurrentInput] = useState(
    String(financialPlan.emergencyReserveCurrent)
  );
  const [investFundCurrentInput, setInvestFundCurrentInput] = useState(
    String(financialPlan.investmentFundCurrent || 0)
  );
  const [maxCommitInput, setMaxCommitInput] = useState(
    String(financialPlan.maxInstallmentCommitmentPercent)
  );

  // Movimentação de Reserva de Emergência ou Fundo de Investimentos ("Reserva 2.0")
  const [fundModal, setFundModal] = useState<FundModalState>(null);
  const [fundAmountInput, setFundAmountInput] = useState('');
  const [fundSyncCashflow, setFundSyncCashflow] = useState(false);
  const [fundNoteInput, setFundNoteInput] = useState('');

  // Modal de Detalhamento (drill-down clicável em qualquer métrica ou pote!)
  const [detailModal, setDetailModal] = useState<DetailModalKey>(null);

  // Modal Criar / Editar Investimento
  const [isInvModalOpen, setIsInvModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<InvestmentGoal | null>(null);
  const [invTitle, setInvTitle] = useState('');
  const [invCategory, setInvCategory] = useState(INVESTMENT_CATEGORIES[0]);
  const [invHorizon, setInvHorizon] = useState<InvestmentHorizon>('short');
  const [invPriority, setInvPriority] = useState<InvestmentPriority>('essential');
  const [invCashPrice, setInvCashPrice] = useState('');
  const [invInstallmentPrice, setInvInstallmentPrice] = useState('');
  const [invMaxInstallments, setInvMaxInstallments] = useState('10');
  const [invSavedAmount, setInvSavedAmount] = useState('0');
  const [invExpectedReturn, setInvExpectedReturn] = useState('');
  const [invNotes, setInvNotes] = useState('');

  // Modal Aportar em um Investimento
  const [aportGoal, setAportGoal] = useState<InvestmentGoal | null>(null);
  const [aportValue, setAportValue] = useState('');

  // ConfirmDialog para excluir investimento
  const [pendingDeleteGoal, setPendingDeleteGoal] = useState<InvestmentGoal | null>(null);

  const report = useMemo(
    () =>
      computeFinancialHealthReport({
        orders,
        transactions,
        ingredients,
        stockMovements,
        settings,
        financialPlan,
        currentCashBalance,
        todayStr,
      }),
    [orders, transactions, ingredients, stockMovements, settings, financialPlan, currentCashBalance, todayStr]
  );

  const analyzedInvestments = useMemo(() => {
    const priorityOrder: Record<InvestmentPriority, number> = {
      essential: 0,
      important: 1,
      nice_to_have: 2,
    };
    const horizonOrder: Record<InvestmentHorizon, number> = {
      short: 0,
      medium: 1,
      long: 2,
    };

    return financialPlan.investments
      .filter((g) => (horizonFilter === 'all' ? true : g.horizon === horizonFilter))
      .slice()
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'planned' ? -1 : 1;
        if (horizonOrder[a.horizon] !== horizonOrder[b.horizon]) {
          return horizonOrder[a.horizon] - horizonOrder[b.horizon];
        }
        return priorityOrder[a.priority] - priorityOrder[b.priority];
      })
      .map((goal) => ({
        goal,
        analysis: analyzeInvestmentDecision({
          goal,
          report,
          financialPlan,
          currentCashBalance,
          todayStr,
        }),
      }));
  }, [financialPlan, horizonFilter, report, currentCashBalance, todayStr]);

  const plannedCount = financialPlan.investments.filter((g) => g.status === 'planned').length;

  // ==================== HANDLERS ====================
  const openEditPots = () => {
    setPotDraft({
      allocationBase: financialPlan.allocationBase,
      stockPercent: financialPlan.stockPercent,
      fixedCostsPercent: financialPlan.fixedCostsPercent,
      emergencyReservePercent: financialPlan.emergencyReservePercent,
      investmentsPercent: financialPlan.investmentsPercent,
      ownerDrawPercent: financialPlan.ownerDrawPercent,
    });
    setIsEditingPots(true);
  };

  const isDraftProfitMode = potDraft.allocationBase === 'profit';
  const draftPotSum = isDraftProfitMode
    ? (Number(potDraft.emergencyReservePercent) || 0) +
      (Number(potDraft.investmentsPercent) || 0) +
      (Number(potDraft.ownerDrawPercent) || 0)
    : (Number(potDraft.stockPercent) || 0) +
      (Number(potDraft.fixedCostsPercent) || 0) +
      (Number(potDraft.emergencyReservePercent) || 0) +
      (Number(potDraft.investmentsPercent) || 0) +
      (Number(potDraft.ownerDrawPercent) || 0);

  const handleSwitchDraftBase = (nextBase: AllocationBaseMode) => {
    setPotDraft((prev) => {
      if (prev.allocationBase === nextBase) return prev;
      if (nextBase === 'profit') {
        const currentProfitSum =
          (Number(prev.emergencyReservePercent) || 0) +
          (Number(prev.investmentsPercent) || 0) +
          (Number(prev.ownerDrawPercent) || 0);
        if (Math.abs(currentProfitSum - 100) <= 0.1) {
          return { ...prev, allocationBase: 'profit' };
        }
        return {
          ...prev,
          allocationBase: 'profit',
          emergencyReservePercent: 30,
          investmentsPercent: 30,
          ownerDrawPercent: 40,
        };
      }
      const currentRevSum =
        (Number(prev.stockPercent) || 0) +
        (Number(prev.fixedCostsPercent) || 0) +
        (Number(prev.emergencyReservePercent) || 0) +
        (Number(prev.investmentsPercent) || 0) +
        (Number(prev.ownerDrawPercent) || 0);
      if (Math.abs(currentRevSum - 100) <= 0.1) {
        return { ...prev, allocationBase: 'revenue' };
      }
      return {
        ...prev,
        allocationBase: 'revenue',
        stockPercent: 35,
        fixedCostsPercent: 15,
        emergencyReservePercent: 15,
        investmentsPercent: 15,
        ownerDrawPercent: 20,
      };
    });
  };

  const handleSavePots = (e: React.FormEvent) => {
    e.preventDefault();
    if (Math.abs(draftPotSum - 100) > 0.1) {
      onShowToast(`A soma dos potes precisa fechar 100% (atual: ${draftPotSum}%).`);
      return;
    }
    updateFinancialPlan({
      allocationBase: potDraft.allocationBase,
      stockPercent: potDraft.stockPercent,
      fixedCostsPercent: potDraft.fixedCostsPercent,
      emergencyReservePercent: potDraft.emergencyReservePercent,
      investmentsPercent: potDraft.investmentsPercent,
      ownerDrawPercent: potDraft.ownerDrawPercent,
    });
    setIsEditingPots(false);
    onShowToast('Distribuição dos potes salva e sincronizada na nuvem!');
  };

  const openEditGoals = () => {
    setGoalRevenueInput(String(financialPlan.monthlyRevenueGoal));
    setGoalReserveInput(String(financialPlan.emergencyReserveGoal));
    setReserveCurrentInput(String(financialPlan.emergencyReserveCurrent));
    setInvestFundCurrentInput(String(financialPlan.investmentFundCurrent || 0));
    setMaxCommitInput(String(financialPlan.maxInstallmentCommitmentPercent));
    setIsEditingGoals(true);
  };

  const handleSaveGoals = (e: React.FormEvent) => {
    e.preventDefault();
    updateFinancialPlan({
      monthlyRevenueGoal: Math.max(0, parseMoneyBr(goalRevenueInput)),
      emergencyReserveGoal: Math.max(0, parseMoneyBr(goalReserveInput)),
      emergencyReserveCurrent: Math.max(0, parseMoneyBr(reserveCurrentInput)),
      investmentFundCurrent: Math.max(0, parseMoneyBr(investFundCurrentInput)),
      maxInstallmentCommitmentPercent: Math.max(
        10,
        Math.min(50, Math.round(Number(maxCommitInput) || 25))
      ),
    });
    setIsEditingGoals(false);
    onShowToast('Metas e saldos atualizados!');
  };

  const openFundModal = (fund: 'reserve' | 'investments', mode: 'deposit' | 'withdraw' = 'deposit') => {
    setFundModal({ fund, mode });
    setFundAmountInput('');
    setFundSyncCashflow(false);
    setFundNoteInput('');
  };

  const handleSubmitFundMove = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fundModal) return;
    const val = parseMoneyBr(fundAmountInput);
    if (val <= 0) return;

    const isReserve = fundModal.fund === 'reserve';
    const isDeposit = fundModal.mode === 'deposit';
    const currentBal = isReserve
      ? Number(financialPlan.emergencyReserveCurrent) || 0
      : Number(financialPlan.investmentFundCurrent) || 0;
    const fundLabel = isReserve ? 'Reserva de Emergência' : 'Fundo de Investimentos';

    if (!isDeposit && val > currentBal) {
      onShowToast(
        `Saldo insuficiente na ${fundLabel} (disponível: ${formatCurrency(currentBal)}).`
      );
      return;
    }

    const nextBal = Math.max(0, Math.round((isDeposit ? currentBal + val : currentBal - val) * 100) / 100);
    if (isReserve) {
      updateFinancialPlan({ emergencyReserveCurrent: nextBal });
    } else {
      updateFinancialPlan({ investmentFundCurrent: nextBal });
    }

    if (fundSyncCashflow) {
      if (isDeposit) {
        addTransaction({
          type: 'expense',
          category: fundLabel,
          description: fundNoteInput.trim() || `Aporte para ${fundLabel}`,
          amount: val,
          date: new Date(`${todayStr}T12:00:00`).toISOString(),
          status: 'paid',
          paidAt: todayStr,
          paymentMethod: 'transfer',
          notes: `Transferido do caixa operacional para ${fundLabel}`,
        });
      } else {
        addTransaction({
          type: 'income',
          category: 'Aporte / Capital',
          description: fundNoteInput.trim() || `Resgate de ${fundLabel}`,
          amount: val,
          date: new Date(`${todayStr}T12:00:00`).toISOString(),
          status: 'paid',
          paidAt: todayStr,
          paymentMethod: 'transfer',
          notes: `Resgatado da ${fundLabel} para o caixa operacional`,
        });
      }
    }

    setFundModal(null);
    setFundAmountInput('');
    setFundNoteInput('');
    setFundSyncCashflow(false);

    if (isDeposit) {
      onShowToast(
        fundSyncCashflow
          ? `+${formatCurrency(val)} transferidos do Caixa para ${fundLabel}!`
          : `+${formatCurrency(val)} guardados em ${fundLabel}!`
      );
    } else {
      onShowToast(
        fundSyncCashflow
          ? `${formatCurrency(val)} resgatados de ${fundLabel} para o Caixa Operacional!`
          : `${formatCurrency(val)} utilizados de ${fundLabel}!`
      );
    }
  };

  const openCreateInvestmentModal = (prefillExample = false) => {
    setEditingGoal(null);
    if (prefillExample) {
      setInvTitle('Freezer Vertical 280L');
      setInvCategory('Equipamentos');
      setInvHorizon('short');
      setInvPriority('essential');
      setInvCashPrice('2650');
      setInvInstallmentPrice('2890');
      setInvMaxInstallments('10');
      setInvSavedAmount('0');
      setInvExpectedReturn('450');
      setInvNotes('Permite estocar massas e doces prontos para aceitar mais festas.');
    } else {
      setInvTitle('');
      setInvCategory(INVESTMENT_CATEGORIES[0]);
      setInvHorizon('short');
      setInvPriority('important');
      setInvCashPrice('');
      setInvInstallmentPrice('');
      setInvMaxInstallments('10');
      setInvSavedAmount('0');
      setInvExpectedReturn('');
      setInvNotes('');
    }
    setIsInvModalOpen(true);
  };

  const openEditInvestmentModal = (g: InvestmentGoal) => {
    setEditingGoal(g);
    setInvTitle(g.title);
    setInvCategory(g.category);
    setInvHorizon(g.horizon);
    setInvPriority(g.priority);
    setInvCashPrice(String(g.cashPrice).replace('.', ','));
    setInvInstallmentPrice(String(g.installmentPrice).replace('.', ','));
    setInvMaxInstallments(String(g.maxInstallments));
    setInvSavedAmount(String(g.savedAmount).replace('.', ','));
    setInvExpectedReturn(g.expectedMonthlyReturn ? String(g.expectedMonthlyReturn).replace('.', ',') : '');
    setInvNotes(g.notes || '');
    setIsInvModalOpen(true);
  };

  const handleSaveInvestment = (e: React.FormEvent) => {
    e.preventDefault();
    const title = invTitle.trim();
    const cashPrice = parseMoneyBr(invCashPrice);
    const installmentPrice = parseMoneyBr(invInstallmentPrice) || cashPrice;
    const maxInstallments = Math.max(1, Math.min(24, parseInt(invMaxInstallments, 10) || 10));
    const savedAmount = Math.max(0, parseMoneyBr(invSavedAmount));
    const expectedMonthlyReturn = parseMoneyBr(invExpectedReturn) || undefined;

    if (!title || cashPrice <= 0) {
      onShowToast('Informe o nome e o valor à vista do investimento.');
      return;
    }

    const payload = {
      title,
      category: invCategory,
      horizon: invHorizon,
      priority: invPriority,
      cashPrice,
      installmentPrice: Math.max(cashPrice, installmentPrice),
      maxInstallments,
      savedAmount,
      expectedMonthlyReturn,
      notes: invNotes.trim() || undefined,
    };

    if (editingGoal) {
      updateInvestmentGoal(editingGoal.id, payload);
      onShowToast(`Investimento "${title}" atualizado!`);
    } else {
      addInvestmentGoal(payload);
      onShowToast(`"${title}" adicionado ao plano de investimentos!`);
    }
    setIsInvModalOpen(false);
  };

  const handleConfirmAport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aportGoal) return;
    const val = parseMoneyBr(aportValue);
    if (val <= 0) return;
    const nextSaved = Math.round((aportGoal.savedAmount + val) * 100) / 100;
    updateInvestmentGoal(aportGoal.id, { savedAmount: nextSaved });
    onShowToast(`+${formatCurrency(val)} reservados para "${aportGoal.title}"!`);
    setAportGoal(null);
    setAportValue('');
  };

  const quickSplitNumeric = parseMoneyBr(quickSplitAmount);

  return (
    <div className="space-y-6">
      {/* Sub-navegação Cupertino dentro de Planejamento & Raio-X */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-[#EFE8DF]/90 p-1 rounded-full overflow-x-auto no-scrollbar max-w-full">
          {(
            [
              { id: 'overview', label: 'Raio-X & Potes', icon: Activity },
              { id: 'investments', label: `Investimentos (${plannedCount})`, icon: Sparkles },
              { id: 'goals_stock', label: 'Metas & Estoque', icon: Target },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  active
                    ? 'bg-[#241208] text-white shadow-xs'
                    : 'text-[#6A5545] hover:text-[#241208]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#DDA96D]' : 'text-[#8E7765]'}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setSubTab('investments');
            openCreateInvestmentModal(false);
          }}
          className="px-4 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] self-start sm:self-auto cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
          <span>Simular / Novo Investimento</span>
        </button>
      </div>

      {/* ======================= SUB-ABA 1: RAIO-X & POTES ======================= */}
      {subTab === 'overview' && (
        <div className="space-y-5">
          {/* Hero Espresso: Nota de Saúde Financeira 0-100 + 4 Sinais Vitais */}
          <div className="apple-hero-espresso rounded-[28px] p-5 sm:p-7 text-white space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-1.5">
                <span className="text-[11px] uppercase tracking-[0.14em] text-[#DDA96D] font-semibold inline-flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" />
                  Raio-X de Saúde Financeira
                </span>
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="text-4xl sm:text-5xl font-semibold tracking-[-0.04em] tabular-nums">
                    {report.score}
                    <span className="text-lg text-white/50 font-normal">/100</span>
                  </span>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      report.score >= 82
                        ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/30'
                        : report.score >= 65
                        ? 'bg-[#DDA96D]/20 text-[#F4D2A4] border border-[#DDA96D]/35'
                        : report.score >= 45
                        ? 'bg-amber-400/20 text-amber-200 border border-amber-300/30'
                        : 'bg-rose-500/25 text-rose-200 border border-rose-400/35'
                    }`}
                  >
                    {report.gradeLabel}
                  </span>
                </div>
                <p className="text-xs text-white/70 max-w-xl leading-relaxed">
                  Diagnóstico calculado automaticamente com base no seu caixa atual, fluxo mensal,
                  faturas futuras de cartão, consumo de insumos e desperdícios.
                </p>
              </div>

              {/* Barra visual de score */}
              <div className="w-full md:w-64 space-y-2 bg-white/[0.06] border border-white/10 rounded-2xl p-4">
                <div className="flex items-center justify-between text-[11px] text-white/75">
                  <span>Índice Geral</span>
                  <span className="font-semibold text-[#DDA96D] tabular-nums">{report.score}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#C69255] via-[#E5B87B] to-emerald-400 transition-all duration-500"
                    style={{ width: `${report.score}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] text-white/65 tabular-nums pt-0.5">
                  <span>Caixa: {formatCurrency(currentCashBalance)}</span>
                  <span>Reserva: {formatCurrency(financialPlan.emergencyReserveCurrent)}</span>
                  <span>Fundo Inv.: {formatCurrency(report.investmentFundCurrent)}</span>
                </div>
              </div>
            </div>

            {/* 4 Sinais Vitais (todos clicáveis para ver a composição exata!) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setDetailModal('metric_revenue')}
                className="text-left p-3.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] hover:border-[#DDA96D]/45 transition-all space-y-0.5 cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] text-white/65">Faturamento Ref. / Mês</span>
                  <ChevronRight className="w-3.5 h-3.5 text-white/40 group-hover:text-[#DDA96D] transition-colors shrink-0" />
                </div>
                <span className="text-base sm:text-lg font-semibold tabular-nums block">
                  {formatCurrency(report.referenceMonthlyRevenue)}
                </span>
                <span className="text-[10px] text-[#DDA96D] block tabular-nums">
                  CMV insumos: {report.cmvPercent.toFixed(0)}% · Ver itens
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDetailModal('metric_profit')}
                className="text-left p-3.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] hover:border-[#DDA96D]/45 transition-all space-y-0.5 cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] text-white/65">Sobra Operacional / Mês</span>
                  <ChevronRight className="w-3.5 h-3.5 text-white/40 group-hover:text-[#DDA96D] transition-colors shrink-0" />
                </div>
                <span className="text-base sm:text-lg font-semibold text-emerald-300 tabular-nums block">
                  {formatCurrency(report.referenceMonthlyOperatingProfit)}
                </span>
                <span
                  className={`text-[10px] block tabular-nums ${
                    report.referenceFreeAfterOwnerDraw < 0
                      ? 'text-rose-300 font-semibold'
                      : report.isOwnerDrawOverTarget
                      ? 'text-amber-200 font-semibold'
                      : 'text-white/65'
                  }`}
                >
                  Livre pós-retirada: {formatCurrency(report.referenceFreeAfterOwnerDraw)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDetailModal('metric_future')}
                className="text-left p-3.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] hover:border-[#DDA96D]/45 transition-all space-y-0.5 cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] text-white/65">Faturas Futuras</span>
                  <ChevronRight className="w-3.5 h-3.5 text-white/40 group-hover:text-[#DDA96D] transition-colors shrink-0" />
                </div>
                <span className="text-base sm:text-lg font-semibold tabular-nums block">
                  {report.futureCommitmentPercent.toFixed(0)}% da sobra
                </span>
                <span className="text-[10px] text-white/60 block tabular-nums">
                  Próx. mês: {formatCurrency(report.nextMonthFutureCommit)} · Ver parcelas
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDetailModal('metric_runway')}
                className="text-left p-3.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] hover:border-[#DDA96D]/45 transition-all space-y-0.5 cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] text-white/65">Fôlego de Caixa (Runway)</span>
                  <ChevronRight className="w-3.5 h-3.5 text-white/40 group-hover:text-[#DDA96D] transition-colors shrink-0" />
                </div>
                <span className="text-base sm:text-lg font-semibold tabular-nums block">
                  {report.reserveRunwayMonths.toFixed(1)} meses
                </span>
                <span className="text-[10px] text-white/60 block tabular-nums">
                  Desperdício 30d: {formatCurrency(report.monthlyWasteCost)} · Ver detalhes
                </span>
              </button>
            </div>

            {report.isConservativeEstimate && report.conservativeNote && (
              <div className="px-3.5 py-2.5 rounded-2xl bg-[#DDA96D]/12 border border-[#DDA96D]/30 text-[11px] text-[#F4D8B3] leading-relaxed">
                <strong>Modo Conservador ativo:</strong> {report.conservativeNote}
              </div>
            )}
          </div>

          {/* Diagnóstico Inteligente (Alertas em linguagem clara) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {report.insights.map((ins, idx) => (
              <div
                key={`ins-${idx}`}
                className={`p-4 rounded-[22px] border flex items-start gap-3 text-xs ${
                  ins.severity === 'danger'
                    ? 'bg-rose-50/80 border-rose-200/80 text-rose-950'
                    : ins.severity === 'warning'
                    ? 'bg-[#FAF2E6]/90 border-[#E8D4BA] text-[#4E2F12]'
                    : 'bg-[#FFFDFA] border-[#2E1609]/[0.08] text-[#241208]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    ins.severity === 'danger'
                      ? 'bg-rose-100 text-rose-700'
                      : ins.severity === 'warning'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {ins.severity === 'good' ? (
                    <ShieldCheck className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold leading-snug">{ins.title}</div>
                  <p className="text-[11px] opacity-80 leading-relaxed">{ins.detail}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Separação por Potes (Envelopes Estratégicos) */}
          <div className="apple-card rounded-[24px] overflow-hidden">
            <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#241208]">
                  Separação por Potes (Destino de cada R$ que entra)
                </h2>
                <p className="text-[11px] text-[#7A6353]">
                  Base atual:{' '}
                  <strong>
                    {financialPlan.allocationBase === 'revenue'
                      ? 'Sobre Faturamento Bruto'
                      : 'Sobre Sobra Operacional'}
                  </strong>{' '}
                  · Soma configurada: <strong>{report.potSumPercent}%</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={openEditPots}
                className="apple-pill-btn px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#9B6B36]" />
                <span>Ajustar % dos Potes</span>
              </button>
            </div>

            <div className="p-5 space-y-5">
              {financialPlan.allocationBase === 'profit' && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-[#FAF2E6]/85 border border-[#E8D4BA] text-[11px] text-[#5B3918]">
                  No modo <strong>Sobre Lucro / Sobra</strong>, insumos e custos fixos são pagos primeiro; os 3 potes abaixo dividem <strong>100% da sobra operacional</strong>.
                </div>
              )}

              {/* Grid dos Potes (clicáveis para ver exatamente o que entrou em cada pote!) */}
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 ${
                  report.pots.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-5'
                } gap-3`}
              >
                {report.pots.map((pot) => {
                  const ratio =
                    pot.targetMonthlyAmount > 0
                      ? Math.min(100, Math.round((pot.actualCurrentMonthAmount / pot.targetMonthlyAmount) * 100))
                      : 0;
                  const isSavingsPot = pot.id === 'reserve' || pot.id === 'investments';
                  const savedBalance =
                    pot.id === 'reserve'
                      ? financialPlan.emergencyReserveCurrent
                      : report.investmentFundCurrent;
                  const detailKey: DetailModalKey =
                    pot.id === 'stock'
                      ? 'pot_stock'
                      : pot.id === 'fixed'
                      ? 'pot_fixed'
                      : pot.id === 'reserve'
                      ? 'pot_reserve'
                      : pot.id === 'investments'
                      ? 'pot_investments'
                      : 'pot_owner';

                  return (
                    <div
                      key={pot.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setDetailModal(detailKey)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setDetailModal(detailKey);
                        }
                      }}
                      className="p-3.5 rounded-2xl bg-[#FAF7F2]/80 hover:bg-[#FAF2E6]/85 border border-[#2E1609]/[0.07] hover:border-[#C69255]/50 transition-all flex flex-col justify-between gap-3 cursor-pointer group"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[11px] font-semibold text-[#241208] leading-tight">
                            {pot.label}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[#241208] text-[#DDA96D] text-[10px] font-bold tabular-nums shrink-0">
                            {pot.percent}%
                          </span>
                        </div>
                        <p className="text-[10.5px] text-[#7A6353] leading-snug">
                          {pot.description}
                        </p>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-[#2E1609]/[0.06] tabular-nums">
                        <div>
                          <span className="text-[10px] text-[#8E7765] block">Meta mensal</span>
                          <span className="text-base font-semibold text-[#241208]">
                            {formatCurrency(pot.targetMonthlyAmount)}
                          </span>
                        </div>

                        {isSavingsPot ? (
                          <div className="space-y-1.5">
                            <div className="text-[10.5px] text-emerald-700 font-semibold">
                              Guardado: {formatCurrency(savedBalance)}
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] text-[#7A6353]">
                                Aporte mês: <strong>{formatCurrency(pot.actualCurrentMonthAmount)}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openFundModal(pot.id === 'reserve' ? 'reserve' : 'investments', 'deposit');
                                }}
                                className="px-2 py-0.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-[#DDA96D] text-[10px] font-semibold cursor-pointer shrink-0"
                              >
                                + Guardar / Usar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="h-1.5 rounded-full bg-[#E8DDD0] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  pot.status === 'over' ? 'bg-rose-600' : 'bg-[#C69255]'
                                }`}
                                style={{ width: `${ratio}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10px] text-[#7A6353]">
                              <span>
                                Realizado mês: <strong>{formatCurrency(pot.actualCurrentMonthAmount)}</strong>
                              </span>
                              <span className="text-[#9B6B36] font-semibold inline-flex items-center group-hover:translate-x-0.5 transition-transform">
                                Ver
                                <ChevronRight className="w-3 h-3" />
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Simulador Rápido: "Entrou R$ X hoje -> quanto mandar para cada pote?" */}
              <div className="p-4 rounded-2xl bg-[#FAF2E6]/75 border border-[#E8D4BA] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <Calculator className="w-4 h-4 text-[#9B6B36] shrink-0" />
                    <span className="text-xs font-semibold text-[#241208]">
                      {financialPlan.allocationBase === 'profit'
                        ? 'Simulador de Divisão Rápida (digite quanto sobrou de lucro no mês)'
                        : 'Simulador de Divisão Rápida (digite quanto entrou de saque ou vendas)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-[#6A5545]">Valor (R$):</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={quickSplitAmount}
                      onChange={(e) => setQuickSplitAmount(e.target.value)}
                      className="w-28 px-3 py-1.5 rounded-xl bg-white border border-[#DEC7AA] text-xs font-semibold text-[#241208] tabular-nums"
                    />
                  </div>
                </div>

                <div
                  className={`grid grid-cols-2 ${
                    report.pots.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-5'
                  } gap-2 text-[11px] tabular-nums`}
                >
                  {report.pots.map((pot) => (
                    <div
                      key={`qs-${pot.id}`}
                      className="p-2.5 rounded-xl bg-white/90 border border-[#E8D4BA]/70"
                    >
                      <span className="text-[10px] text-[#7A6353] block truncate">
                        {pot.label.split(' ')[0]} ({pot.percent}%)
                      </span>
                      <strong className="text-xs text-[#241208]">
                        {formatCurrency((quickSplitNumeric * pot.percent) / 100)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================= SUB-ABA 2: INVESTIMENTOS & DECISOR ======================= */}
      {subTab === 'investments' && (
        <div className="space-y-5">
          {/* Card compacto do Fundo de Investimentos ("Reserva 2.0") */}
          <div className="p-4 rounded-[22px] bg-[#FAF2E6]/85 border border-[#E8D4BA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#241208] text-[#DDA96D] flex items-center justify-center shrink-0">
                <PiggyBank className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8A5A2B] block">
                  Fundo de Investimentos (Reserva 2.0 p/ Equipamentos)
                </span>
                <div className="text-lg font-bold text-[#241208] tabular-nums">
                  {formatCurrency(report.investmentFundCurrent)}{' '}
                  <span className="text-[11px] font-normal text-[#7A6353]">
                    guardados para compras de equipamentos sem mexer no caixa
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openFundModal('investments', 'deposit')}
                className="px-3.5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                <span>Guardar / Usar</span>
              </button>
            </div>
          </div>

          {/* Filtros de Horizonte */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: 'Todos os prazos' },
                  { id: 'short', label: 'Curto prazo' },
                  { id: 'medium', label: 'Médio prazo' },
                  { id: 'long', label: 'Longo prazo' },
                ] as const
              ).map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setHorizonFilter(h.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all whitespace-nowrap cursor-pointer ${
                    horizonFilter === h.id
                      ? 'bg-[#241208] text-white border-[#241208]'
                      : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>

            <span className="text-[11px] text-[#7A6353] tabular-nums">
              Teto seguro de parcelas:{' '}
              <strong className="text-[#241208]">
                {financialPlan.maxInstallmentCommitmentPercent}%
              </strong>{' '}
              da sobra · Pote Investimentos:{' '}
              <strong className="text-[#241208]">
                {formatCurrency(
                  report.pots.find((p) => p.id === 'investments')?.targetMonthlyAmount || 0
                )}
                /mês
              </strong>
            </span>
          </div>

          {analyzedInvestments.length === 0 ? (
            <div className="apple-card rounded-[26px] p-8 sm:p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#241208] text-[#DDA96D] flex items-center justify-center mx-auto">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="text-base font-semibold text-[#241208]">
                  Nenhum investimento planejado ainda
                </h3>
                <p className="text-xs text-[#7A6353] leading-relaxed">
                  Cadastre o que você precisa comprar (ex.: Freezer, batedeira planetária, vitrine) e o sistema calcula na hora se compensa <strong>comprar à vista agora</strong>, <strong>juntar por X meses</strong> ou <strong>parcelar em Nx</strong> sem apertar suas faturas futuras.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openCreateInvestmentModal(true)}
                  className="px-4.5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#DDA96D]" />
                  <span>Simular Exemplo: Freezer R$ 2.650</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateInvestmentModal(false)}
                  className="apple-pill-btn px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#9B6B36]" />
                  <span>Cadastrar do zero</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {analyzedInvestments.map(({ goal, analysis }) => {
                const progressPct =
                  goal.cashPrice > 0
                    ? Math.min(100, Math.round((goal.savedAmount / goal.cashPrice) * 100))
                    : 0;
                const isExpanded = expandedInstallmentsId === goal.id;
                const isPurchased = goal.status === 'purchased';

                const verdictStyle =
                  analysis.verdict === 'buy_cash_now'
                    ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
                    : analysis.verdict === 'installments'
                    ? 'bg-[#FAF2E6]/95 border-[#E5C9A3] text-[#4A2B0F]'
                    : analysis.verdict === 'save_for_cash'
                    ? 'bg-amber-50/85 border-amber-200 text-amber-950'
                    : 'bg-rose-50/85 border-rose-200 text-rose-950';

                return (
                  <div
                    key={goal.id}
                    className={`apple-card rounded-[24px] p-5 space-y-4 ${
                      isPurchased ? 'opacity-70' : ''
                    }`}
                  >
                    {/* Cabeçalho do investimento */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-semibold text-[#241208]">{goal.title}</h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-[#FAF7F2] border border-[#2E1609]/[0.08] text-[#6A5545] text-[10px] font-semibold">
                            {HORIZON_LABELS[goal.horizon]}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                              goal.priority === 'essential'
                                ? 'bg-[#241208] text-[#DDA96D]'
                                : goal.priority === 'important'
                                ? 'bg-[#FAF2E6] text-[#8A5A2B] border border-[#EED9BD]'
                                : 'bg-stone-100 text-stone-600'
                            }`}
                          >
                            {PRIORITY_LABELS[goal.priority]}
                          </span>
                          {isPurchased && (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              ✓ Comprado
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#6A5545] tabular-nums flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span>
                            À vista: <strong className="text-[#241208]">{formatCurrency(goal.cashPrice)}</strong>
                          </span>
                          {goal.installmentPrice > goal.cashPrice && (
                            <span>
                              Parcelado: <strong>{formatCurrency(goal.installmentPrice)}</strong> (até{' '}
                              {goal.maxInstallments}x)
                            </span>
                          )}
                          {analysis.paybackMonths && (
                            <span className="text-emerald-700 font-medium">
                              Payback: ~{analysis.paybackMonths} mês(es) (+{formatCurrency(goal.expectedMonthlyReturn || 0)}/mês)
                            </span>
                          )}
                        </div>
                        {goal.notes && (
                          <p className="text-[11px] text-[#7A6353] italic">{goal.notes}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isPurchased ? (
                          <button
                            type="button"
                            onClick={() => {
                              updateInvestmentGoal(goal.id, {
                                status: 'planned',
                                purchasedAt: undefined,
                              });
                              onShowToast(`"${goal.title}" voltou para planejamento.`);
                            }}
                            className="apple-pill-btn px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title="Voltar este item para planejado"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-[#9B6B36]" />
                            <span>Reabrir</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setAportGoal(goal);
                              setAportValue('');
                            }}
                            className="apple-pill-btn px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <PiggyBank className="w-3.5 h-3.5 text-[#9B6B36]" />
                            <span>Aportar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditInvestmentModal(goal)}
                          className="p-2 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#241208] border border-[#2E1609]/[0.08] cursor-pointer"
                          title="Editar"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteGoal(goal)}
                          className="p-2 rounded-full bg-[#FAF7F2] hover:bg-rose-50 text-[#8E7765] hover:text-rose-600 border border-[#2E1609]/[0.08] cursor-pointer"
                          title="Excluir"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Barra de progresso do que já foi reservado */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className="text-[#6A5545]">
                          Já reservado:{' '}
                          <strong className="text-[#241208]">{formatCurrency(goal.savedAmount)}</strong> de{' '}
                          {formatCurrency(goal.cashPrice)}
                        </span>
                        <span className="font-semibold text-[#9B6B36]">{progressPct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#EFE8DF] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#241208] to-[#C69255] transition-all"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>

                    {!isPurchased && (
                      <>
                        {/* VEREDITO INTELIGENTE */}
                        <div className={`p-3.5 rounded-2xl border space-y-1 ${verdictStyle}`}>
                          <div className="text-xs font-bold flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            <span>Melhor decisão: {analysis.verdictTitle}</span>
                          </div>
                          <p className="text-[11px] opacity-90 leading-relaxed">
                            {analysis.verdictReason}
                          </p>
                        </div>

                        {analysis.ownerDrawWarning && (
                          <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50/90 border border-amber-200 text-[11px] text-amber-950 flex items-start gap-2">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">{analysis.ownerDrawWarning}</span>
                          </div>
                        )}

                        {/* 3 CENÁRIOS LADO A LADO */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                          {/* Cenário 1: À Vista Agora */}
                          <div className="p-3.5 rounded-2xl bg-[#FAF7F2]/80 border border-[#2E1609]/[0.07] space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-[#241208] inline-flex items-center gap-1">
                                <Wallet className="w-3.5 h-3.5 text-[#9B6B36]" />
                                À Vista Agora
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  analysis.canBuyCashNow
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {analysis.canBuyCashNow ? 'Viável' : 'Aperta caixa'}
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-[#241208] tabular-nums">
                              Falta: {formatCurrency(analysis.remainingCashNeeded)}
                            </div>
                            {analysis.investmentFundAvailable > 0 && (
                              <div className="text-[10.5px] text-emerald-700 font-medium tabular-nums">
                                Fundo Inv. disponível: {formatCurrency(analysis.investmentFundAvailable)}
                              </div>
                            )}
                            <p className="text-[10.5px] text-[#7A6353] tabular-nums">
                              Caixa após compra:{' '}
                              <strong
                                className={
                                  analysis.cashLeftAfterPurchase >= analysis.safeCashFloor
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }
                              >
                                {formatCurrency(analysis.cashLeftAfterPurchase)}
                              </strong>{' '}
                              (piso seguro: {formatCurrency(analysis.safeCashFloor)})
                            </p>
                          </div>

                          {/* Cenário 2: Juntar para À Vista */}
                          <div className="p-3.5 rounded-2xl bg-[#FAF7F2]/80 border border-[#2E1609]/[0.07] space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-[#241208] inline-flex items-center gap-1">
                                <PiggyBank className="w-3.5 h-3.5 text-[#9B6B36]" />
                                Juntar p/ À Vista
                              </span>
                              {analysis.cashDiscountSaved > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 tabular-nums">
                                  -{formatCurrency(analysis.cashDiscountSaved)}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-[#241208] tabular-nums">
                              {analysis.monthsToSaveCash !== null
                                ? analysis.monthsToSaveCash === 0
                                  ? 'Pronto agora!'
                                  : `${analysis.monthsToSaveCash} ${
                                      analysis.monthsToSaveCash === 1 ? 'mês' : 'meses'
                                    } (${analysis.targetCashDateLabel})`
                                : 'Sem sobra definida'}
                            </div>
                            <p className="text-[10.5px] text-[#7A6353] tabular-nums">
                              Ritmo estimado:{' '}
                              <strong>{formatCurrency(analysis.monthlySavingsCapacity)}/mês</strong> pelo pote de Investimentos.
                            </p>
                          </div>

                          {/* Cenário 3: Melhor Parcelamento */}
                          <div className="p-3.5 rounded-2xl bg-[#FAF7F2]/80 border border-[#2E1609]/[0.07] space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-[#241208] inline-flex items-center gap-1">
                                <CreditCard className="w-3.5 h-3.5 text-[#9B6B36]" />
                                Melhor Parcelamento
                              </span>
                              {analysis.bestInstallmentOption && (
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    analysis.bestInstallmentOption.fitsSafely
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {analysis.bestInstallmentOption.fitsSafely ? 'Seguro' : 'No limite'}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-[#241208] tabular-nums">
                              {analysis.bestInstallmentOption
                                ? `${analysis.bestInstallmentOption.installments}x de ${formatCurrency(
                                    analysis.bestInstallmentOption.installmentValue
                                  )}`
                                : 'Acima do teto seguro'}
                            </div>
                            <p className="text-[10.5px] text-[#7A6353] tabular-nums">
                              {analysis.bestInstallmentOption
                                ? `Pico c/ faturas atuais: ${formatCurrency(
                                    analysis.bestInstallmentOption.peakMonthLoad
                                  )} (${analysis.bestInstallmentOption.peakCommitmentPercent.toFixed(0)}%)`
                                : `Mesmo em ${goal.maxInstallments}x ultrapassa o limite seguro.`}
                            </p>
                          </div>
                        </div>

                        {/* Rodapé: expandir tabela de parcelas + atalho para lançar no Financeiro */}
                        <div className="pt-2 border-t border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
                          {analysis.installmentOptions.length > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedInstallmentsId(isExpanded ? null : goal.id)
                              }
                              className="text-[11px] font-semibold text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>
                                {isExpanded
                                  ? 'Ocultar tabela de parcelas'
                                  : `Ver simulação no crédito (1x até ${goal.maxInstallments}x)`}
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : (
                            <span />
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const useCredit = analysis.verdict === 'installments';
                                onLaunchExpenseForInvestment(goal, {
                                  paymentMethod: useCredit ? 'credit' : 'pix',
                                  installments: useCredit
                                    ? analysis.bestInstallmentOption?.installments || 1
                                    : 1,
                                });
                              }}
                              className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5 text-[#DDA96D]" />
                              <span>Comprar e lançar no Financeiro</span>
                            </button>
                          </div>
                        </div>

                        {/* Tabela expansível de todas as opções de crédito (1x..Nx) */}
                        {isExpanded && analysis.installmentOptions.length > 0 && (
                          <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] overflow-x-auto">
                            <table className="w-full min-w-[420px] text-left text-[11px] tabular-nums">
                              <thead>
                                <tr className="text-[#8E7765] border-b border-[#2E1609]/[0.07]">
                                  <th className="py-1.5 pr-3">Parcelas</th>
                                  <th className="py-1.5 pr-3">Valor da parcela</th>
                                  <th className="py-1.5 pr-3">Pico mês (c/ faturas atuais)</th>
                                  <th className="py-1.5 pr-3">% da sobra</th>
                                  <th className="py-1.5 text-right">Avaliação</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#2E1609]/[0.05]">
                                {analysis.installmentOptions.map((opt) => {
                                  const isRecommended =
                                    analysis.bestInstallmentOption?.installments === opt.installments;
                                  return (
                                    <tr
                                      key={`${goal.id}-${opt.installments}x`}
                                      className={isRecommended ? 'bg-[#FAF2E6]/90 font-semibold' : ''}
                                    >
                                      <td className="py-1.5 pr-3 text-[#241208]">
                                        {opt.installments === 1 ? '1x (próx. fatura)' : `${opt.installments}x`}{' '}
                                        {isRecommended ? '★ Ideal' : ''}
                                      </td>
                                      <td className="py-1.5 pr-3">{formatCurrency(opt.installmentValue)}</td>
                                      <td className="py-1.5 pr-3">{formatCurrency(opt.peakMonthLoad)}</td>
                                      <td className="py-1.5 pr-3">{opt.peakCommitmentPercent.toFixed(0)}%</td>
                                      <td className="py-1.5 text-right">
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                            opt.status === 'safe'
                                              ? 'bg-emerald-100 text-emerald-800'
                                              : opt.status === 'tight'
                                              ? 'bg-amber-100 text-amber-800'
                                              : 'bg-rose-100 text-rose-800'
                                          }`}
                                        >
                                          {opt.status === 'safe'
                                            ? 'Seguro'
                                            : opt.status === 'tight'
                                            ? 'Apertado'
                                            : 'Arriscado'}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================= SUB-ABA 3: METAS & REINVESTIMENTO EM ESTOQUE ======================= */}
      {subTab === 'goals_stock' && (
        <div className="space-y-5">
          {/* Metas Financeiras & Reservas Separadas */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Meta de Faturamento Mensal */}
            <div className="apple-card rounded-[24px] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
                    Meta de Faturamento Mensal
                  </span>
                  <div className="text-2xl font-semibold text-[#241208] tabular-nums mt-0.5">
                    {formatCurrency(financialPlan.monthlyRevenueGoal)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openEditGoals}
                  className="apple-pill-btn px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Pencil className="w-3 h-3 text-[#9B6B36]" />
                  <span>Editar</span>
                </button>
              </div>

              <div className="space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#6A5545]">
                    Previsto no mês: <strong className="text-[#241208]">{formatCurrency(report.currentMonthForecastRevenue)}</strong>
                  </span>
                  <span className="font-semibold text-[#9B6B36]">
                    {Math.min(100, Math.round(report.revenueGoalProgressPercent))}%
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#EFE8DF] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#241208] to-[#C69255]"
                    style={{ width: `${Math.min(100, report.revenueGoalProgressPercent)}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#7A6353]">
                  {report.currentMonthForecastRevenue >= financialPlan.monthlyRevenueGoal
                    ? 'Meta mensal atingida! Excelente ritmo de vendas.'
                    : `Faltam ${formatCurrency(
                        Math.max(0, financialPlan.monthlyRevenueGoal - report.currentMonthForecastRevenue)
                      )} para bater a meta deste mês.`}
                </p>
              </div>
            </div>

            {/* Meta de Reserva de Emergência */}
            <div className="apple-card rounded-[24px] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
                    Reserva de Emergência
                  </span>
                  <div className="text-2xl font-semibold text-emerald-700 tabular-nums mt-0.5">
                    {formatCurrency(financialPlan.emergencyReserveCurrent)}{' '}
                    <span className="text-xs font-normal text-[#8E7765]">
                      / {formatCurrency(financialPlan.emergencyReserveGoal)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openFundModal('reserve', 'deposit')}
                  className="px-3 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3 text-[#DDA96D]" />
                  <span>Guardar / Usar</span>
                </button>
              </div>

              <div className="space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#6A5545]">
                    Fôlego (Caixa + Reserva): <strong>{report.reserveRunwayMonths.toFixed(1)} meses</strong>
                  </span>
                  <span className="font-semibold text-emerald-700">
                    {Math.round(report.reserveGoalProgressPercent)}%
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#EFE8DF] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600"
                    style={{ width: `${Math.min(100, report.reserveGoalProgressPercent)}%` }}
                  />
                </div>
                <p className="text-[10.5px] text-[#7A6353]">
                  Caixa blindado para imprevistos (Caixinha / CDB separado do dia a dia).
                </p>
              </div>
            </div>

            {/* Fundo de Investimentos ("Reserva 2.0") */}
            <div className="apple-card rounded-[24px] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
                    Fundo de Investimentos (Reserva 2.0)
                  </span>
                  <div className="text-2xl font-semibold text-[#241208] tabular-nums mt-0.5">
                    {formatCurrency(report.investmentFundCurrent)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openFundModal('investments', 'deposit')}
                  className="px-3 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3 text-[#DDA96D]" />
                  <span>Guardar / Usar</span>
                </button>
              </div>

              <div className="space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#6A5545]">
                    Guardado no mês: <strong>{formatCurrency(report.currentMonthInvestmentFundTransfer)}</strong>
                  </span>
                  <span className="font-semibold text-[#9B6B36]">
                    {financialPlan.investmentsPercent}% / mês
                  </span>
                </div>
                <p className="text-[10.5px] text-[#7A6353] leading-relaxed">
                  Dinheiro separado exclusivamente para comprar equipamentos (freezer, batedeira, vitrine) sem apertar o caixa operacional.
                </p>
              </div>
            </div>
          </div>

          {/* Inteligência de Reinvestimento em Estoque (integrado com consumo real!) */}
          <div className="apple-card rounded-[24px] overflow-hidden">
            <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#241208] inline-flex items-center gap-1.5">
                  <Boxes className="w-4 h-4 text-[#9B6B36]" />
                  <span>Indicadores de Reinvestimento em Estoque (Últimos 30 dias)</span>
                </h3>
                <p className="text-[11px] text-[#7A6353]">
                  Baseado na baixa automática das encomendas entregues, lotes de pronta entrega e alertas de estoque mínimo.
                </p>
              </div>
              <Link
                href="/admin/estoque"
                className="text-xs font-semibold text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1"
              >
                <span>Abrir Estoque</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums">
                <button
                  type="button"
                  onClick={() => setDetailModal('pot_stock')}
                  className="text-left p-3.5 rounded-2xl bg-[#FAF7F2] hover:bg-[#FAF2E6] border border-[#2E1609]/[0.07] hover:border-[#C69255]/50 transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] text-[#8E7765]">
                      {financialPlan.allocationBase === 'profit'
                        ? 'Orçamento Ref. de Estoque'
                        : `Pote Reinvestimento (${financialPlan.stockPercent}%)`}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#8E7765] group-hover:text-[#9B6B36] shrink-0" />
                  </div>
                  <strong className="text-base text-[#241208] block">
                    {formatCurrency(report.stockBudgetMonthly)}/mês
                  </strong>
                  <span
                    className={`mt-1 inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      report.stockBudgetStatus === 'comfortable'
                        ? 'bg-emerald-100 text-emerald-800'
                        : report.stockBudgetStatus === 'ideal'
                        ? 'bg-[#FAF2E6] text-[#8A5A2B]'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {report.stockBudgetStatus === 'comfortable'
                      ? 'Folgado p/ demanda'
                      : report.stockBudgetStatus === 'ideal'
                      ? 'No ponto ideal'
                      : 'Abaixo do necessário'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setDetailModal('stock_low')}
                  className="text-left p-3.5 rounded-2xl bg-[#FAF7F2] hover:bg-[#FAF2E6] border border-[#2E1609]/[0.07] hover:border-[#C69255]/50 transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] text-[#8E7765]">
                      Reposição Imediata ({report.lowStockCount} baixos)
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#8E7765] group-hover:text-[#9B6B36] shrink-0" />
                  </div>
                  <strong className="text-base text-[#241208] block">
                    {formatCurrency(report.lowStockReplenishmentCost)}
                  </strong>
                  <span className="text-[10px] text-[#7A6353] block mt-0.5">
                    Clique para ver os itens abaixo do mínimo
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setDetailModal('stock_waste')}
                  className="text-left p-3.5 rounded-2xl bg-[#FAF7F2] hover:bg-[#FAF2E6] border border-[#2E1609]/[0.07] hover:border-[#C69255]/50 transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] text-[#8E7765]">Consumo + Desperdício (30d)</span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#8E7765] group-hover:text-[#9B6B36] shrink-0" />
                  </div>
                  <strong className="text-base text-[#241208] block">
                    {formatCurrency(report.monthlyStockConsumptionCost)}
                  </strong>
                  <span className="text-[10px] text-rose-700 inline-flex items-center gap-1 mt-0.5">
                    <Flame className="w-3 h-3" />
                    Perdas: {formatCurrency(report.monthlyWasteCost)} · Ver perdas
                  </span>
                </button>
              </div>

              {report.topConsumedIngredients.length === 0 ? (
                <div className="p-5 rounded-2xl bg-[#FAF7F2]/70 border border-dashed border-[#2E1609]/[0.12] text-center text-xs text-[#7A6353]">
                  Conforme você marcar encomendas como entregues e registrar lotes de pronta entrega, os <strong>insumos mais consumidos por mês</strong> aparecerão automaticamente aqui para guiar suas compras em atacado!
                </div>
              ) : (
                <div className="space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
                    Insumos mais utilizados nos últimos 30 dias
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {report.topConsumedIngredients.map((item) => (
                      <div
                        key={item.ingredientId}
                        className="p-3 rounded-xl bg-[#FAF7F2]/80 border border-[#2E1609]/[0.07] flex items-center justify-between gap-2 text-xs tabular-nums"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#241208] truncate">{item.name}</div>
                          <span className="text-[10.5px] text-[#7A6353]">
                            Usado: {item.monthlyQuantity.toLocaleString('pt-BR')} {item.unit} · Saldo:{' '}
                            <strong className={item.isLow ? 'text-amber-700' : 'text-[#241208]'}>
                              {item.currentStock.toLocaleString('pt-BR')} {item.unit}
                            </strong>
                          </span>
                        </div>
                        <span className="font-semibold text-[#241208] shrink-0">
                          {formatCurrency(item.monthlyCost)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODAL: AJUSTAR % DOS POTES ======================= */}
      {isEditingPots && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsEditingPots(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-md bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">Configurar % dos Potes</h3>
                <p className="text-[11px] text-[#7A6353]">
                  {isDraftProfitMode
                    ? 'Os 3 potes de destino do lucro devem fechar 100%.'
                    : 'A soma dos 5 potes sobre faturamento deve fechar 100%.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingPots(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePots} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-1 bg-[#EFE8DF] p-1 rounded-full">
                {(
                  [
                    { id: 'revenue', label: 'Sobre Faturamento' },
                    { id: 'profit', label: 'Sobre Lucro / Sobra' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSwitchDraftBase(m.id as AllocationBaseMode)}
                    className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                      potDraft.allocationBase === m.id
                        ? 'bg-[#241208] text-white'
                        : 'text-[#6A5545]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {isDraftProfitMode && (
                <div className="p-3 rounded-2xl bg-[#FAF2E6]/85 border border-[#E8D4BA] text-[11px] text-[#5B3918] leading-relaxed">
                  Neste modo, <strong>Insumos e Custos Fixos são pagos primeiro</strong> com base nos seus gastos reais. Você define abaixo apenas como dividir <strong>100% do que sobra</strong>.
                </div>
              )}

              {(isDraftProfitMode
                ? ([
                    { key: 'emergencyReservePercent', label: 'Reserva de Emergência (%)' },
                    { key: 'investmentsPercent', label: 'Fundo de Investimentos (%)' },
                    { key: 'ownerDrawPercent', label: 'Retirada / Pró-Labore (%)' },
                  ] as const)
                : ([
                    { key: 'stockPercent', label: 'Reinvestimento — Estoque & Custos (%)' },
                    { key: 'fixedCostsPercent', label: 'Custos Fixos & Operação (%)' },
                    { key: 'emergencyReservePercent', label: 'Reserva de Emergência (%)' },
                    { key: 'investmentsPercent', label: 'Fundo de Investimentos (%)' },
                    { key: 'ownerDrawPercent', label: 'Retirada / Pró-Labore (%)' },
                  ] as const)
              ).map((field) => (
                <div key={field.key} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-[#241208]">{field.label}</label>
                    <span className="font-bold text-[#9B6B36] tabular-nums">{potDraft[field.key]}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={isDraftProfitMode ? 100 : 70}
                    step={1}
                    value={potDraft[field.key]}
                    onChange={(e) =>
                      setPotDraft((prev) => ({
                        ...prev,
                        [field.key]: parseInt(e.target.value, 10) || 0,
                      }))
                    }
                    className="w-full accent-[#241208] cursor-pointer"
                  />
                </div>
              ))}

              <div
                className={`p-3 rounded-2xl border flex items-center justify-between font-semibold tabular-nums ${
                  draftPotSum === 100
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <span>Total distribuído:</span>
                <span>{draftPotSum}% {draftPotSum === 100 ? '✓' : '(precisa ser 100%)'}</span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                <button
                  type="button"
                  onClick={() => setIsEditingPots(false)}
                  className="apple-pill-btn px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={draftPotSum !== 100}
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                >
                  Salvar potes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: CRIAR / EDITAR INVESTIMENTO ======================= */}
      {isInvModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsInvModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-lg bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[92dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">
                  {editingGoal ? 'Editar Investimento' : 'Planejar Novo Investimento'}
                </h3>
                <p className="text-[11px] text-[#7A6353]">
                  O motor vai comparar à vista, juntar por meses e melhor parcelamento automaticamente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsInvModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveInvestment} className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">O que você quer investir? *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Freezer Vertical 280L"
                    value={invTitle}
                    onChange={(e) => setInvTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Categoria</label>
                  <select
                    value={invCategory}
                    onChange={(e) => setInvCategory(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  >
                    {INVESTMENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Horizonte</label>
                  <select
                    value={invHorizon}
                    onChange={(e) => setInvHorizon(e.target.value as InvestmentHorizon)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  >
                    <option value="short">Curto prazo (até 3 meses)</option>
                    <option value="medium">Médio prazo (3 a 12 meses)</option>
                    <option value="long">Longo prazo (12+ meses)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Prioridade</label>
                  <select
                    value={invPriority}
                    onChange={(e) => setInvPriority(e.target.value as InvestmentPriority)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  >
                    <option value="essential">Essencial (aumenta produção)</option>
                    <option value="important">Importante</option>
                    <option value="nice_to_have">Desejável</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Valor à vista (R$) *</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="Ex: 2650,00"
                    value={invCashPrice}
                    onChange={(e) => setInvCashPrice(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Valor parcelado (R$)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Igual ao à vista se s/ juros"
                    value={invInstallmentPrice}
                    onChange={(e) => setInvInstallmentPrice(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs font-semibold tabular-nums"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-semibold text-[#241208] mb-1">Máx. parcelas</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={invMaxInstallments}
                    onChange={(e) => setInvMaxInstallments(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs font-semibold tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Já reservado (R$)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={invSavedAmount}
                    onChange={(e) => setInvSavedAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    Retorno/ganho mensal est. (opc.)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex: 450,00"
                    value={invExpectedReturn}
                    onChange={(e) => setInvExpectedReturn(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">Observação / Modelo (opcional)</label>
                <input
                  type="text"
                  placeholder="Ex: Consul CVU30 ou Brastemp Frost Free..."
                  value={invNotes}
                  onChange={(e) => setInvNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#2E1609]/[0.07]">
                <button
                  type="button"
                  onClick={() => setIsInvModalOpen(false)}
                  className="apple-pill-btn px-4 py-2.5 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold cursor-pointer"
                >
                  {editingGoal ? 'Salvar alterações' : 'Analisar e Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: EDITAR METAS ======================= */}
      {isEditingGoals && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsEditingGoals(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-sm bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3">
              <h3 className="text-base font-semibold text-[#241208]">Editar Metas & Limites</h3>
              <button
                type="button"
                onClick={() => setIsEditingGoals(false)}
                className="w-7 h-7 rounded-full hover:bg-[#FAF7F2] flex items-center justify-center text-[#8E7765] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGoals} className="space-y-3">
              <div>
                <label className="block font-semibold text-[#241208] mb-1">Meta de Faturamento Mensal (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={goalRevenueInput}
                  onChange={(e) => setGoalRevenueInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input font-semibold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#241208] mb-1">Meta da Reserva de Emergência (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={goalReserveInput}
                  onChange={(e) => setGoalReserveInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input font-semibold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#241208] mb-1">Saldo já guardado na Reserva de Emergência (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={reserveCurrentInput}
                  onChange={(e) => setReserveCurrentInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input font-semibold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#241208] mb-1">Saldo no Fundo de Investimentos — Reserva 2.0 (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={investFundCurrentInput}
                  onChange={(e) => setInvestFundCurrentInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input font-semibold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Teto seguro de faturas futuras (% da sobra mensal)
                </label>
                <input
                  type="number"
                  min={10}
                  max={50}
                  value={maxCommitInput}
                  onChange={(e) => setMaxCommitInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input font-semibold tabular-nums"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditingGoals(false)}
                  className="apple-pill-btn px-4 py-2 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-semibold cursor-pointer"
                >
                  Salvar metas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: APORTAR EM INVESTIMENTO / RESERVA ======================= */}
      {aportGoal && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setAportGoal(null)}
        >
          <div
            className="apple-modal-panel w-full max-w-sm bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3">
              <h3 className="text-base font-semibold text-[#241208]">Aportar em {aportGoal.title}</h3>
              <button
                type="button"
                onClick={() => setAportGoal(null)}
                className="w-7 h-7 rounded-full hover:bg-[#FAF7F2] flex items-center justify-center text-[#8E7765] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmAport} className="space-y-3">
              <div>
                <label className="block font-semibold text-[#241208] mb-1">Quanto você separou hoje? (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  placeholder="Ex: 350,00"
                  value={aportValue}
                  onChange={(e) => setAportValue(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-sm font-semibold tabular-nums"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAportGoal(null)}
                  className="apple-pill-btn px-4 py-2 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] text-white font-semibold cursor-pointer"
                >
                  Registrar aporte
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: MOVIMENTAR RESERVA / FUNDO DE INVESTIMENTOS ======================= */}
      {fundModal && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setFundModal(null)}
        >
          <div
            className="apple-modal-panel w-full max-w-sm bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">
                  {fundModal.fund === 'reserve'
                    ? 'Reserva de Emergência'
                    : 'Fundo de Investimentos (Reserva 2.0)'}
                </h3>
                <p className="text-[11px] text-[#7A6353] tabular-nums">
                  Saldo atual:{' '}
                  <strong>
                    {formatCurrency(
                      fundModal.fund === 'reserve'
                        ? financialPlan.emergencyReserveCurrent
                        : report.investmentFundCurrent
                    )}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFundModal(null)}
                className="w-7 h-7 rounded-full hover:bg-[#FAF7F2] flex items-center justify-center text-[#8E7765] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 bg-[#EFE8DF] p-1 rounded-full">
              <button
                type="button"
                onClick={() => setFundModal((prev) => (prev ? { ...prev, mode: 'deposit' } : null))}
                className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                  fundModal.mode === 'deposit' ? 'bg-[#241208] text-white' : 'text-[#6A5545]'
                }`}
              >
                + Guardar (Aporte)
              </button>
              <button
                type="button"
                onClick={() => setFundModal((prev) => (prev ? { ...prev, mode: 'withdraw' } : null))}
                className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                  fundModal.mode === 'withdraw' ? 'bg-[#241208] text-white' : 'text-[#6A5545]'
                }`}
              >
                − Usar / Resgatar
              </button>
            </div>

            <form onSubmit={handleSubmitFundMove} className="space-y-3">
              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  {fundModal.mode === 'deposit' ? 'Quanto você vai guardar? (R$)' : 'Quanto você vai usar/resgatar? (R$)'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  placeholder="Ex: 500,00"
                  value={fundAmountInput}
                  onChange={(e) => setFundAmountInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-sm font-semibold tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">Descrição (opcional)</label>
                <input
                  type="text"
                  placeholder={
                    fundModal.mode === 'deposit'
                      ? 'Ex: Aporte do saque da semana'
                      : 'Ex: Compra do Freezer Vertical'
                  }
                  value={fundNoteInput}
                  onChange={(e) => setFundNoteInput(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl apple-input text-xs"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] cursor-pointer">
                <input
                  type="checkbox"
                  checked={fundSyncCashflow}
                  onChange={(e) => setFundSyncCashflow(e.target.checked)}
                  className="mt-0.5 accent-[#241208] cursor-pointer"
                />
                <span className="text-[11px] text-[#5A4435] leading-snug">
                  {fundModal.mode === 'deposit' ? (
                    <>
                      <strong>Descontar do Caixa Operacional</strong> (marque se está transferindo da conta da loja para a Caixinha/CDB hoje, sem contar como custo fixo).
                    </>
                  ) : (
                    <>
                      <strong>Transferir de volta para o Caixa Operacional</strong> (marque se o dinheiro está voltando para a conta da loja; deixe desmarcado se você pagou direto da Caixinha).
                    </>
                  )}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setFundModal(null)}
                  className="apple-pill-btn px-4 py-2 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2 rounded-full text-white font-semibold cursor-pointer ${
                    fundModal.mode === 'deposit'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-[#241208] hover:bg-[#3A1E0E]'
                  }`}
                >
                  {fundModal.mode === 'deposit' ? 'Guardar valor' : 'Confirmar uso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: DETALHAMENTO CLICÁVEL (DRILL-DOWN DE MÉTRICAS & POTES) ======================= */}
      {detailModal && (() => {
        const renderEntriesList = (entries: BreakdownEntry[], emptyMsg: string, accent = 'text-[#241208]') => {
          if (entries.length === 0) {
            return (
              <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-dashed border-[#2E1609]/[0.12] text-center text-[11px] text-[#7A6353]">
                {emptyMsg}
              </div>
            );
          }
          return (
            <div className="divide-y divide-[#2E1609]/[0.06] rounded-2xl border border-[#2E1609]/[0.08] bg-white overflow-hidden">
              {entries.map((item) => (
                <div key={item.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#241208] truncate">{item.title}</div>
                    <div className="text-[10.5px] text-[#7A6353] flex flex-wrap items-center gap-x-1.5">
                      <span>{formatDate(item.date)}</span>
                      <span>·</span>
                      <span className="font-medium text-[#9B6B36]">{item.category}</span>
                      {item.subtitle && (
                        <>
                          <span>·</span>
                          <span className="truncate">{item.subtitle}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className={`font-semibold tabular-nums shrink-0 ${accent}`}>
                    {formatCurrency(item.amount)}
                  </span>
                </div>
              ))}
            </div>
          );
        };

        let title = '';
        let subtitle = '';
        let body: React.ReactNode = null;
        let footerAction: React.ReactNode = null;

        if (detailModal === 'metric_revenue') {
          title = 'Composição: Faturamento Ref. / Mês';
          subtitle =
            'Considera as entradas efetivadas pós-Marco Zero no mês atual + valores a receber confirmados (encomendas e saques do parceiro).';
          body = (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">Já entrou (mês)</span>
                  <strong className="text-sm text-emerald-700">{formatCurrency(report.currentMonthRevenue)}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">Previsto (c/ a receber)</span>
                  <strong className="text-sm text-[#241208]">{formatCurrency(report.currentMonthForecastRevenue)}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">Ref. usada no Raio-X</span>
                  <strong className="text-sm text-[#9B6B36]">{formatCurrency(report.referenceMonthlyRevenue)}</strong>
                </div>
              </div>
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8E7765] block">
                  Entradas já recebidas no mês ({report.breakdown.revenueRealizedEntries.length})
                </span>
                {renderEntriesList(
                  report.breakdown.revenueRealizedEntries,
                  'Nenhuma entrada paga registrada neste mês ainda.',
                  'text-emerald-700'
                )}
              </div>
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8E7765] block">
                  Pendentes a receber ({report.breakdown.revenuePendingEntries.length})
                </span>
                {renderEntriesList(
                  report.breakdown.revenuePendingEntries,
                  'Nenhuma encomenda pendente de recebimento no período.',
                  'text-[#9B6B36]'
                )}
              </div>
            </div>
          );
        } else if (detailModal === 'metric_profit') {
          title = 'Mini-DRE: Sobra Operacional & Livre Pós-Retirada';
          subtitle =
            'Mostra primeiro quanto a empresa gerou na operação e, logo abaixo, o que já saiu em Pró-labore/Retiradas e aportes nas reservas.';
          body = (
            <div className="space-y-4">
              {/* Bloco 1: Resultado da Operação */}
              <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-2 text-xs tabular-nums">
                <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#8E7765] block">
                  1. Resultado da Operação (Empresa)
                </span>
                <div className="flex justify-between">
                  <span className="text-[#6A5545]">Faturamento de referência</span>
                  <strong className="text-[#241208]">{formatCurrency(report.referenceMonthlyRevenue)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6A5545]">
                    (−) Reinvestimento / Insumos ({report.cmvPercent.toFixed(0)}%)
                    {report.isConservativeEstimate ? ' *' : ''}
                  </span>
                  <strong className="text-rose-700">− {formatCurrency(report.referenceMonthlyStockSpend)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6A5545]">(−) Custos Fixos & Operação</span>
                  <strong className="text-rose-700">− {formatCurrency(report.referenceMonthlyFixedSpend)}</strong>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#2E1609]/[0.08] text-sm">
                  <span className="font-semibold text-[#241208]">
                    (=) Sobra Operacional ({report.netMarginPercent.toFixed(0)}%)
                  </span>
                  <strong className="text-emerald-700">{formatCurrency(report.referenceMonthlyOperatingProfit)}</strong>
                </div>
              </div>

              {/* Bloco 2: Destino da Sobra no Mês */}
              <div className="p-3.5 rounded-2xl bg-[#FAF2E6]/75 border border-[#E8D4BA] space-y-2 text-xs tabular-nums">
                <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#8A5A2B] block">
                  2. Destino da Sobra neste mês
                </span>
                <div className="flex justify-between">
                  <span className="text-[#6A5545]">
                    (−) Retirada / Pró-labore realizada ({report.ownerDrawPercentOfOperatingProfit.toFixed(0)}%)
                  </span>
                  <strong className={report.isOwnerDrawOverTarget ? 'text-rose-700' : 'text-[#241208]'}>
                    − {formatCurrency(report.currentMonthOwnerDraw)}
                  </strong>
                </div>
                <div className="flex justify-between text-[11px] text-[#7A6353]">
                  <span>↳ Meta planejada do pote de Retirada</span>
                  <span>{formatCurrency(report.plannedOwnerDrawMonthly)}/mês</span>
                </div>
                {(report.currentMonthReserveTransfer > 0 ||
                  report.currentMonthInvestmentFundTransfer > 0) && (
                  <div className="flex justify-between">
                    <span className="text-[#6A5545]">(−) Aportes em Reserva / Fundo Inv.</span>
                    <strong className="text-[#241208]">
                      −{' '}
                      {formatCurrency(
                        report.currentMonthReserveTransfer + report.currentMonthInvestmentFundTransfer
                      )}
                    </strong>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-[#E8D4BA] text-sm">
                  <span className="font-semibold text-[#241208]">(=) Livre pós-retirada na empresa</span>
                  <strong
                    className={
                      report.referenceFreeAfterOwnerDraw < 0
                        ? 'text-rose-700'
                        : report.isOwnerDrawOverTarget
                        ? 'text-amber-800'
                        : 'text-emerald-700'
                    }
                  >
                    {formatCurrency(report.referenceFreeAfterOwnerDraw)}
                  </strong>
                </div>
                <p className="text-[10.5px] text-[#7A6353] pt-0.5">
                  O Simulador de Investimentos usa a capacidade retida na empresa após o pote de Retirada (
                  <strong>{formatCurrency(report.companyRetainedCapacity)}/mês</strong>) para nunca comprometer seu pró-labore.
                </p>
              </div>

              {report.isConservativeEstimate && report.conservativeNote && (
                <div className="p-3 rounded-2xl bg-[#FAF2E6] border border-[#E8D4BA] text-[11px] text-[#5B3918]">
                  * <strong>Modo Conservador:</strong> {report.conservativeNote}
                </div>
              )}

              {report.breakdown.ownerDrawEntries.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8E7765] block">
                    Retiradas / Pró-labore deste mês ({report.breakdown.ownerDrawEntries.length})
                  </span>
                  {renderEntriesList(
                    report.breakdown.ownerDrawEntries,
                    'Nenhuma retirada lançada neste mês.',
                    'text-amber-800'
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8E7765] block">
                  Custos pagos neste mês ({report.breakdown.reinvestmentEntries.length + report.breakdown.fixedCostEntries.length})
                </span>
                {renderEntriesList(
                  [...report.breakdown.reinvestmentEntries, ...report.breakdown.fixedCostEntries].sort((a, b) =>
                    b.date.localeCompare(a.date)
                  ),
                  'Nenhum custo pago lançado neste mês ainda.',
                  'text-rose-700'
                )}
              </div>
            </div>
          );
        } else if (detailModal === 'metric_future') {
          title = 'Composição: Faturas Futuras (Crédito & Boletos)';
          subtitle =
            'Todas as parcelas em aberto no cartão de crédito ou boletos a vencer. O simulador soma cada nova compra a essa agenda real.';
          body = (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">Próximo mês</span>
                  <strong className="text-sm text-[#241208]">{formatCurrency(report.nextMonthFutureCommit)}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">Pico (6 meses)</span>
                  <strong className="text-sm text-[#241208]">{formatCurrency(report.peakNext6MonthsFutureCommit)}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">% da sobra</span>
                  <strong className="text-sm text-[#9B6B36]">{report.futureCommitmentPercent.toFixed(0)}%</strong>
                </div>
              </div>
              {renderEntriesList(
                report.breakdown.futureExpenseEntries,
                'Nenhuma fatura ou parcela futura em aberto — cartão 100% livre!',
                'text-amber-800'
              )}
            </div>
          );
        } else if (detailModal === 'metric_runway') {
          title = 'Composição: Fôlego de Caixa (Runway) & Perdas';
          subtitle =
            'Quantos meses a confeitaria conseguiria manter seus custos essenciais usando apenas o Caixa Operacional + Reserva de Emergência.';
          body = (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#6A5545]">Caixa Operacional Real</span>
                  <strong>{formatCurrency(currentCashBalance)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6A5545]">(+) Reserva de Emergência</span>
                  <strong className="text-emerald-700">{formatCurrency(financialPlan.emergencyReserveCurrent)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6A5545]">(÷) Custo essencial mensal estimado</span>
                  <strong>{formatCurrency(report.monthlyEssentialBurn)}/mês</strong>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#2E1609]/[0.08] text-sm">
                  <span className="font-semibold text-[#241208]">(=) Fôlego de segurança</span>
                  <strong className="text-emerald-700">{report.reserveRunwayMonths.toFixed(1)} meses</strong>
                </div>
              </div>
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8E7765] block">
                  Desperdícios registrados nos últimos 30 dias ({report.breakdown.wasteEntries.length})
                </span>
                {renderEntriesList(
                  report.breakdown.wasteEntries,
                  'Zero desperdícios registrados nos últimos 30 dias!',
                  'text-rose-700'
                )}
              </div>
            </div>
          );
        } else if (detailModal === 'pot_stock') {
          title = 'Pote: Reinvestimento (Estoque & Custos)';
          subtitle =
            'Agrupa todos os gastos pagos do mês ligados à produção: Insumos & Mercado, Embalagens & Forminhas, Ferramentas & Utensílios e Equipamentos.';
          body = (
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] text-xs tabular-nums">
                <span>Total realizado neste mês:</span>
                <strong className="text-sm text-[#241208]">{formatCurrency(report.currentMonthStockSpend)}</strong>
              </div>
              {renderEntriesList(
                report.breakdown.reinvestmentEntries,
                'Nenhum gasto de insumos, embalagens ou equipamentos pago neste mês ainda.',
                'text-rose-700'
              )}
            </div>
          );
        } else if (detailModal === 'pot_fixed') {
          title = 'Pote: Custos Fixos & Operação';
          subtitle =
            'Contas operacionais pagas no mês: Gás, Energia & Água, Frete & Combustível, Marketing, Taxas & Impostos, Manutenção e Outras Despesas.';
          body = (
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] text-xs tabular-nums">
                <span>Total realizado neste mês:</span>
                <strong className="text-sm text-[#241208]">{formatCurrency(report.currentMonthFixedSpend)}</strong>
              </div>
              {renderEntriesList(
                report.breakdown.fixedCostEntries,
                'Nenhum custo fixo ou conta operacional paga neste mês ainda.',
                'text-rose-700'
              )}
            </div>
          );
        } else if (detailModal === 'pot_reserve') {
          title = 'Pote: Reserva de Emergência';
          subtitle =
            'Caixa blindado separado (Caixinha / CDB) para imprevistos e meses fracos. Só entram aqui aportes reais na categoria "Reserva de Emergência".';
          body = (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/70">
                  <span className="text-[10px] text-emerald-800 block">Saldo guardado hoje</span>
                  <strong className="text-base text-emerald-800">{formatCurrency(financialPlan.emergencyReserveCurrent)}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">Aportes no mês</span>
                  <strong className="text-base text-[#241208]">{formatCurrency(report.currentMonthReserveTransfer)}</strong>
                </div>
              </div>
              {renderEntriesList(
                report.breakdown.reserveTransferEntries,
                'Nenhuma transferência para Reserva de Emergência registrada no extrato deste mês.',
                'text-emerald-700'
              )}
            </div>
          );
          footerAction = (
            <button
              type="button"
              onClick={() => {
                setDetailModal(null);
                openFundModal('reserve', 'deposit');
              }}
              className="px-4 py-2 rounded-full bg-[#241208] text-white text-xs font-semibold cursor-pointer"
            >
              + Guardar / Usar Reserva
            </button>
          );
        } else if (detailModal === 'pot_investments') {
          title = 'Pote: Fundo de Investimentos (Reserva 2.0)';
          subtitle =
            'Dinheiro guardado separado para comprar equipamentos maiores (freezer, batedeira, vitrine). Compras avulsas do caixa entram em Reinvestimento, não aqui.';
          body = (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                <div className="p-3 rounded-2xl bg-[#FAF2E6] border border-[#E8D4BA]">
                  <span className="text-[10px] text-[#8A5A2B] block">Saldo guardado (Reserva 2.0)</span>
                  <strong className="text-base text-[#241208]">{formatCurrency(report.investmentFundCurrent)}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  <span className="text-[10px] text-[#8E7765] block">Aportes no mês</span>
                  <strong className="text-base text-[#241208]">{formatCurrency(report.currentMonthInvestmentFundTransfer)}</strong>
                </div>
              </div>
              {renderEntriesList(
                report.breakdown.investmentFundEntries,
                'Nenhum aporte no Fundo de Investimentos registrado neste mês. Use "+ Guardar / Usar" quando separar dinheiro para equipamentos.',
                'text-emerald-700'
              )}
            </div>
          );
          footerAction = (
            <button
              type="button"
              onClick={() => {
                setDetailModal(null);
                openFundModal('investments', 'deposit');
              }}
              className="px-4 py-2 rounded-full bg-[#241208] text-white text-xs font-semibold cursor-pointer"
            >
              + Guardar / Usar Fundo
            </button>
          );
        } else if (detailModal === 'pot_owner') {
          title = 'Pote: Retirada / Pró-Labore';
          subtitle =
            'Todas as retiradas pessoais lançadas neste mês na categoria "Pró-labore / Retirada".';
          body = (
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] text-xs tabular-nums">
                <span>Total retirado neste mês:</span>
                <strong className="text-sm text-[#241208]">{formatCurrency(report.currentMonthOwnerDraw)}</strong>
              </div>
              {renderEntriesList(
                report.breakdown.ownerDrawEntries,
                'Nenhuma retirada pessoal (Pró-labore) lançada neste mês ainda.',
                'text-[#241208]'
              )}
            </div>
          );
        } else if (detailModal === 'stock_low') {
          title = `Itens Abaixo do Mínimo (${report.lowStockCount})`;
          subtitle =
            'Insumos cujo saldo atual está igual ou abaixo do alerta mínimo, com o custo estimado de embalagens para normalizar.';
          body = renderEntriesList(
            report.breakdown.lowStockEntries,
            'Todos os insumos estão acima do estoque mínimo!',
            'text-amber-800'
          );
        } else if (detailModal === 'stock_waste') {
          title = 'Desperdícios Registrados (Últimos 30 dias)';
          subtitle =
            'Perdas registradas em Estoque → Desperdícios (queima, vencimento, queda ou sobra) nos últimos 30 dias.';
          body = renderEntriesList(
            report.breakdown.wasteEntries,
            'Nenhum desperdício registrado nos últimos 30 dias.',
            'text-rose-700'
          );
        }

        return (
          <div
            className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
            onClick={() => setDetailModal(null)}
          >
            <div
              className="apple-modal-panel w-full max-w-lg bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[88dvh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-[#241208]">{title}</h3>
                  <p className="text-[11px] text-[#7A6353] leading-relaxed mt-0.5">{subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModal(null)}
                  className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4">{body}</div>
              <div className="px-5 py-3.5 bg-[#FAF7F2]/80 border-t border-[#2E1609]/[0.07] flex items-center justify-end gap-2">
                {footerAction}
                <button
                  type="button"
                  onClick={() => setDetailModal(null)}
                  className="apple-pill-btn px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <ConfirmDialog
        open={Boolean(pendingDeleteGoal)}
        variant="danger"
        title={pendingDeleteGoal ? `Excluir "${pendingDeleteGoal.title}"?` : ''}
        description="Este objetivo de investimento será removido do seu planejamento."
        confirmLabel="Excluir investimento"
        onConfirm={() => {
          if (!pendingDeleteGoal) return;
          deleteInvestmentGoal(pendingDeleteGoal.id);
          onShowToast(`"${pendingDeleteGoal.title}" removido do planejamento.`);
          setPendingDeleteGoal(null);
        }}
        onCancel={() => setPendingDeleteGoal(null)}
      />
    </div>
  );
}
