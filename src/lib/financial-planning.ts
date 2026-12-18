import {
  FinancialPlan,
  FinancialTransaction,
  Ingredient,
  InvestmentGoal,
  Order,
  StockMovement,
  StoreSettings,
} from '@/types';
import {
  addMonthsToYmd,
  extractLocalDateYmd,
  getOrderFinancialBreakdown,
  getTransactionCashDate,
  isPendingTransaction,
} from '@/lib/utils';

const round2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

export const DEFAULT_FINANCIAL_PLAN: FinancialPlan = {
  allocationBase: 'revenue',
  stockPercent: 35,
  fixedCostsPercent: 15,
  emergencyReservePercent: 15,
  investmentsPercent: 15,
  ownerDrawPercent: 20,
  monthlyRevenueGoal: 8000,
  emergencyReserveGoal: 5000,
  emergencyReserveCurrent: 0,
  investmentFundCurrent: 0,
  maxInstallmentCommitmentPercent: 25,
  investments: [],
};

export const HORIZON_LABELS: Record<InvestmentGoal['horizon'], string> = {
  short: 'Curto prazo (até 3 meses)',
  medium: 'Médio prazo (3–12 meses)',
  long: 'Longo prazo (12+ meses)',
};

export const PRIORITY_LABELS: Record<InvestmentGoal['priority'], string> = {
  essential: 'Essencial',
  important: 'Importante',
  nice_to_have: 'Desejável',
};

// Insumos puros (base para indicador de Estoque & CMV)
const STOCK_ONLY_CATEGORIES = new Set([
  'Insumos & Mercado',
  'Embalagens & Forminhas',
  'Insumos & Reposição',
]);

// Custos de reinvestimento operacional pagos do caixa (insumos, embalagens, ferramentas e equipamentos)
const REINVESTMENT_COST_CATEGORIES = new Set([
  'Insumos & Mercado',
  'Embalagens & Forminhas',
  'Insumos & Reposição',
  'Ferramentas & Utensílios',
  'Equipamentos',
]);

const OWNER_DRAW_CATEGORIES = new Set(['Pró-labore / Retirada']);

// Reserva 2.0: apenas aportes destinados ao Fundo de Investimentos (não despesas soltas de equipamentos!)
const INVESTMENT_FUND_CATEGORIES = new Set(['Fundo de Investimentos']);

const RESERVE_CATEGORIES = new Set(['Reserva de Emergência']);

const PAYMENT_METHOD_SHORT: Record<string, string> = {
  pix: 'Pix',
  debit: 'Débito',
  credit: 'Crédito',
  cash: 'Dinheiro',
  boleto: 'Boleto',
  transfer: 'Transf.',
};

const WASTE_REASON_PT: Record<string, string> = {
  burned: 'Queimou / passou do ponto',
  expired: 'Vencido',
  dropped: 'Caiu / danificou',
  leftover: 'Sobra sem aproveitamento',
  tasting: 'Degustação / amostra',
  other: 'Outro motivo',
};

const MONTH_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export function formatYmLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const idx = (parseInt(m || '1', 10) || 1) - 1;
  return `${MONTH_SHORT_PT[idx] || m}/${y}`;
}

export type HealthInsight = {
  severity: 'good' | 'warning' | 'danger';
  title: string;
  detail: string;
};

export type TopConsumedIngredient = {
  ingredientId: string;
  name: string;
  unit: Ingredient['unit'];
  monthlyQuantity: number;
  monthlyCost: number;
  currentStock: number;
  minStockAlert: number;
  isLow: boolean;
};

export type BreakdownEntry = {
  id: string;
  date: string;
  title: string;
  subtitle: string;
  category: string;
  amount: number;
  kind:
    | 'order_received'
    | 'order_pending'
    | 'tx_income'
    | 'tx_expense'
    | 'tx_future'
    | 'waste'
    | 'low_stock';
};

export type FinancialHealthBreakdown = {
  revenueRealizedEntries: BreakdownEntry[];
  revenuePendingEntries: BreakdownEntry[];
  reinvestmentEntries: BreakdownEntry[];
  fixedCostEntries: BreakdownEntry[];
  reserveTransferEntries: BreakdownEntry[];
  investmentFundEntries: BreakdownEntry[];
  ownerDrawEntries: BreakdownEntry[];
  futureExpenseEntries: BreakdownEntry[];
  wasteEntries: BreakdownEntry[];
  lowStockEntries: BreakdownEntry[];
};

export type PotAllocationRow = {
  id: 'stock' | 'fixed' | 'reserve' | 'investments' | 'owner';
  label: string;
  description: string;
  percent: number;
  targetMonthlyAmount: number;
  actualCurrentMonthAmount: number;
  status: 'on_track' | 'over' | 'under';
};

export type FinancialHealthReport = {
  score: number; // 0..100
  gradeLabel: 'Excelente' | 'Saudável' | 'Atenção' | 'Crítico';
  monthsAnalyzed: number;
  currentYm: string;

  // Fluxo do mês atual (realizado)
  currentMonthRevenue: number;
  currentMonthForecastRevenue: number;
  currentMonthStockSpend: number; // custos de reinvestimento (insumos, embalagens, ferramentas, equipamentos)
  currentMonthFixedSpend: number;
  currentMonthOwnerDraw: number;
  currentMonthReserveTransfer: number; // aportes do mês na Reserva de Emergência
  currentMonthInvestmentFundTransfer: number; // aportes do mês no Fundo de Investimentos (Reserva 2.0)
  currentMonthTotalExpenses: number;
  currentMonthOperatingProfit: number; // Receita - Reinvestimento - Fixos (antes de retirada e reservas)

  // Médias mensais de referência (base para projeções e simulador)
  referenceMonthlyRevenue: number;
  referenceMonthlyStockSpend: number;
  referenceMonthlyFixedSpend: number;
  referenceMonthlyOperatingProfit: number;
  referenceFreeAfterOwnerDraw: number; // Sobra operacional - Retiradas do mês
  currentMonthFreeAfterAllocations: number; // Sobra operacional - Retiradas - Aportes Reserva/Fundo
  plannedOwnerDrawMonthly: number; // Meta do pote de Retirada / Pró-labore
  companyRetainedCapacity: number; // Capacidade retida na empresa após a retirada planejada
  ownerDrawPercentOfOperatingProfit: number;
  isOwnerDrawOverTarget: boolean;
  cmvPercent: number;
  netMarginPercent: number;
  isConservativeEstimate: boolean;
  conservativeNote?: string;

  // Desperdícios (últimos 30 dias / mês atual)
  monthlyWasteCost: number;
  wastePercentOfRevenue: number;

  // Comprometimento futuro (Cartão / Boletos pendentes)
  futureByMonth: Record<string, number>;
  nextMonthFutureCommit: number;
  avgNext3MonthsFutureCommit: number;
  peakNext6MonthsFutureCommit: number;
  futureCommitmentPercent: number; // % da sobra operacional mensal

  // Reserva, Fundo de Investimentos & Fôlego
  investmentFundCurrent: number;
  monthlyEssentialBurn: number;
  totalLiquidSafety: number; // Caixa atual + Reserva blindada
  reserveRunwayMonths: number;
  reserveGoalProgressPercent: number;
  revenueGoalProgressPercent: number;

  // Separação por Potes
  pots: PotAllocationRow[];
  potSumPercent: number;
  stockBudgetMonthly: number;

  // Inteligência de Reinvestimento em Estoque
  topConsumedIngredients: TopConsumedIngredient[];
  monthlyStockConsumptionCost: number;
  lowStockCount: number;
  lowStockReplenishmentCost: number;
  suggestedMonthlyStockBudget: number;
  stockBudgetStatus: 'comfortable' | 'ideal' | 'tight';

  // Diagnóstico textual
  insights: HealthInsight[];

  // Detalhamento clicável (cada item que compõe cada métrica/pote!)
  breakdown: FinancialHealthBreakdown;
};

/**
 * Calcula o Raio-X Completo de Saúde Financeira, Separação por Potes e Inteligência de Estoque.
 */
export function computeFinancialHealthReport(params: {
  orders: Order[];
  transactions: FinancialTransaction[];
  ingredients: Ingredient[];
  stockMovements: StockMovement[];
  settings: StoreSettings;
  financialPlan: FinancialPlan;
  currentCashBalance: number;
  todayStr: string;
}): FinancialHealthReport {
  const {
    orders,
    transactions,
    ingredients,
    stockMovements,
    settings,
    financialPlan,
    currentCashBalance,
    todayStr,
  } = params;

  const currentYm = todayStr.slice(0, 7);
  const cashZeroDate = settings.financialCashZeroDate || '2026-12-15';
  const receivableStartDate = settings.financialReceivableStartDate || '2026-11-22';

  // Agrupa receitas e despesas por mês (YYYY-MM) respeitando o Marco Zero (evita distorcer margem com meses sem despesas)
  const revByMonth = new Map<string, number>();
  const reinvestmentByMonth = new Map<string, number>();
  const stockOnlyByMonth = new Map<string, number>();
  const fixedByMonth = new Map<string, number>();
  const ownerByMonth = new Map<string, number>();
  const investFundByMonth = new Map<string, number>();
  const reserveByMonth = new Map<string, number>();
  const futureByMonth: Record<string, number> = {};

  // Listas detalhadas para drill-down clicável em cada métrica e pote
  const revenueRealizedEntries: BreakdownEntry[] = [];
  const revenuePendingEntries: BreakdownEntry[] = [];
  const reinvestmentEntries: BreakdownEntry[] = [];
  const fixedCostEntries: BreakdownEntry[] = [];
  const reserveTransferEntries: BreakdownEntry[] = [];
  const investmentFundEntries: BreakdownEntry[] = [];
  const ownerDrawEntries: BreakdownEntry[] = [];
  const futureExpenseEntries: BreakdownEntry[] = [];
  const wasteEntries: BreakdownEntry[] = [];
  const lowStockEntries: BreakdownEntry[] = [];

  let currentMonthForecastExtra = 0;

  for (const order of orders) {
    if (order.orderStatus === 'cancelled') continue;
    const br = getOrderFinancialBreakdown(order);
    const paidYmd = extractLocalDateYmd(order.paidAt) || extractLocalDateYmd(order.scheduledDate) || extractLocalDateYmd(order.createdAt);
    const schedYmd = extractLocalDateYmd(order.scheduledDate) || paidYmd;
    const originLabel =
      order.source === 'partner_excel'
        ? order.partnerPayoutLabel || 'Parceiro (Planilha)'
        : order.source === 'direct_whatsapp'
        ? 'WhatsApp Direto'
        : order.source === 'referral'
        ? 'Indicação'
        : 'Loja Online';

    if (br.receivedAmount > 0 && paidYmd && paidYmd >= cashZeroDate) {
      const ym = paidYmd.slice(0, 7);
      revByMonth.set(ym, round2((revByMonth.get(ym) || 0) + br.receivedAmount));
      if (ym === currentYm) {
        revenueRealizedEntries.push({
          id: `ord-rec-${order.id}`,
          date: paidYmd,
          title: `${order.customerName} (${order.orderNumber})`,
          subtitle: `${originLabel} · ${br.status === 'paid' ? 'Quitado' : 'Sinal recebido'}`,
          category: originLabel,
          amount: round2(br.receivedAmount),
          kind: 'order_received',
        });
      }
    }

    if (
      br.pendingAmount > 0 &&
      schedYmd &&
      schedYmd >= receivableStartDate &&
      (schedYmd.slice(0, 7) === currentYm || schedYmd <= todayStr)
    ) {
      // Inclui a receber do mês atual ou pendentes já entregues pós-corte (ex: saques do parceiro)
      currentMonthForecastExtra = round2(currentMonthForecastExtra + br.pendingAmount);
      revenuePendingEntries.push({
        id: `ord-pend-${order.id}`,
        date: schedYmd,
        title: `${order.customerName} (${order.orderNumber})`,
        subtitle: `${originLabel} · A receber`,
        category: originLabel,
        amount: round2(br.pendingAmount),
        kind: 'order_pending',
      });
    }
  }

  for (const tx of transactions) {
    if (isPendingTransaction(tx)) {
      if (tx.type === 'expense') {
        const dueYmd = extractLocalDateYmd(tx.dueDate) || extractLocalDateYmd(tx.date) || todayStr;
        const ym = dueYmd.slice(0, 7);
        const amt = round2(Number(tx.amount) || 0);
        futureByMonth[ym] = round2((futureByMonth[ym] || 0) + amt);
        futureExpenseEntries.push({
          id: `fut-${tx.id}`,
          date: dueYmd,
          title: tx.description,
          subtitle: `${tx.cardName || PAYMENT_METHOD_SHORT[tx.paymentMethod || 'credit'] || 'Futuro'} · Vence ${dueYmd.split('-').reverse().join('/')}`,
          category: tx.category || 'Outras Despesas',
          amount: amt,
          kind: 'tx_future',
        });
      }
      continue;
    }

    const cashYmd = getTransactionCashDate(tx) || extractLocalDateYmd(tx.date);
    if (!cashYmd || cashYmd < cashZeroDate) continue;
    const ym = cashYmd.slice(0, 7);
    const amt = round2(Number(tx.amount) || 0);
    const payLabel = PAYMENT_METHOD_SHORT[tx.paymentMethod || 'pix'] || 'Pago';
    const txSubtitle = [tx.supplier, payLabel].filter(Boolean).join(' · ');

    if (tx.type === 'income') {
      // Evita duplicar receitas já somadas em orders
      if (tx.relatedOrderId) continue;
      revByMonth.set(ym, round2((revByMonth.get(ym) || 0) + amt));
      if (ym === currentYm) {
        revenueRealizedEntries.push({
          id: `tx-inc-${tx.id}`,
          date: cashYmd,
          title: tx.description,
          subtitle: txSubtitle || 'Entrada manual',
          category: tx.category || 'Entrada Manual',
          amount: amt,
          kind: 'tx_income',
        });
      }
    } else {
      const entry: BreakdownEntry = {
        id: `tx-exp-${tx.id}`,
        date: cashYmd,
        title: tx.description,
        subtitle: txSubtitle || 'Saída paga',
        category: tx.category || 'Outras Despesas',
        amount: amt,
        kind: 'tx_expense',
      };

      if (REINVESTMENT_COST_CATEGORIES.has(tx.category)) {
        reinvestmentByMonth.set(ym, round2((reinvestmentByMonth.get(ym) || 0) + amt));
        if (STOCK_ONLY_CATEGORIES.has(tx.category)) {
          stockOnlyByMonth.set(ym, round2((stockOnlyByMonth.get(ym) || 0) + amt));
        }
        if (ym === currentYm) reinvestmentEntries.push(entry);
      } else if (OWNER_DRAW_CATEGORIES.has(tx.category)) {
        ownerByMonth.set(ym, round2((ownerByMonth.get(ym) || 0) + amt));
        if (ym === currentYm) ownerDrawEntries.push(entry);
      } else if (INVESTMENT_FUND_CATEGORIES.has(tx.category)) {
        investFundByMonth.set(ym, round2((investFundByMonth.get(ym) || 0) + amt));
        if (ym === currentYm) investmentFundEntries.push(entry);
      } else if (RESERVE_CATEGORIES.has(tx.category)) {
        reserveByMonth.set(ym, round2((reserveByMonth.get(ym) || 0) + amt));
        if (ym === currentYm) reserveTransferEntries.push(entry);
      } else {
        fixedByMonth.set(ym, round2((fixedByMonth.get(ym) || 0) + amt));
        if (ym === currentYm) fixedCostEntries.push(entry);
      }
    }
  }

  const currentMonthRevenue = round2(revByMonth.get(currentYm) || 0);
  const currentMonthForecastRevenue = round2(currentMonthRevenue + currentMonthForecastExtra);
  const currentMonthStockSpend = round2(reinvestmentByMonth.get(currentYm) || 0);
  const currentMonthFixedSpend = round2(fixedByMonth.get(currentYm) || 0);
  const currentMonthOwnerDraw = round2(ownerByMonth.get(currentYm) || 0);
  const currentMonthInvestmentFundTransfer = round2(investFundByMonth.get(currentYm) || 0);
  const currentMonthReserveTransfer = round2(reserveByMonth.get(currentYm) || 0);
  const currentMonthTotalExpenses = round2(
    currentMonthStockSpend + currentMonthFixedSpend + currentMonthOwnerDraw
  );
  const currentMonthOperatingProfit = round2(
    currentMonthRevenue - currentMonthStockSpend - currentMonthFixedSpend
  );

  // Últimos 3 meses com atividade (incluindo o mês atual) para calcular média mensal realista
  const last3Yms = [0, -1, -2].map((offset) => addMonthsToYmd(`${currentYm}-15`, offset).slice(0, 7));
  const activeYms = last3Yms.filter(
    (ym) =>
      (revByMonth.get(ym) || 0) > 0 ||
      (reinvestmentByMonth.get(ym) || 0) > 0 ||
      (fixedByMonth.get(ym) || 0) > 0
  );
  const monthsAnalyzed = Math.max(1, activeYms.length);

  const avgRevRaw =
    activeYms.length > 0
      ? activeYms.reduce((s, ym) => s + (revByMonth.get(ym) || 0), 0) / activeYms.length
      : 0;
  // Se o histórico ainda está começando (ex.: pós Marco Zero), usa o maior entre média realizada e previsão do mês atual
  const referenceMonthlyRevenue = round2(
    Math.max(avgRevRaw, currentMonthForecastRevenue, currentMonthRevenue)
  );

  const avgStockRaw =
    activeYms.length > 0
      ? activeYms.reduce((s, ym) => s + (reinvestmentByMonth.get(ym) || 0), 0) / activeYms.length
      : 0;
  const avgStockOnlyRaw =
    activeYms.length > 0
      ? activeYms.reduce((s, ym) => s + (stockOnlyByMonth.get(ym) || 0), 0) / activeYms.length
      : 0;
  const avgFixedRaw =
    activeYms.length > 0
      ? activeYms.reduce((s, ym) => s + (fixedByMonth.get(ym) || 0), 0) / activeYms.length
      : 0;

  // Inteligência de Consumo do Estoque (usa movimentações reais + alerta de estoque baixo)
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const cutoff30dMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const consumptionByIng = new Map<string, { qty: number; cost: number }>();
  let monthlyWasteCost = 0;

  for (const mov of stockMovements) {
    if (mov.reverted) continue;
    const movMs = new Date(mov.date).getTime();
    const inLast30d = Number.isFinite(movMs) ? movMs >= cutoff30dMs : mov.date.startsWith(currentYm);
    if (!inLast30d) continue;

    if (mov.type === 'waste') {
      const wasteAmt = round2(Number(mov.estimatedCost) || 0);
      monthlyWasteCost = round2(monthlyWasteCost + wasteAmt);
      wasteEntries.push({
        id: `waste-${mov.id}`,
        date: extractLocalDateYmd(mov.date) || todayStr,
        title: `${mov.ingredientName} (${Math.abs(Number(mov.deltaQuantity) || 0)} ${mov.unit})`,
        subtitle: mov.reason || WASTE_REASON_PT[mov.wasteReason || 'other'] || 'Desperdício',
        category: WASTE_REASON_PT[mov.wasteReason || 'other'] || 'Desperdício',
        amount: wasteAmt,
        kind: 'waste',
      });
      continue;
    }

    if (
      mov.type === 'order_delivery' ||
      mov.type === 'ready_production' ||
      mov.type === 'manual_out'
    ) {
      const qtyOut = Math.abs(Number(mov.deltaQuantity) || 0);
      const costOut = Math.abs(Number(mov.estimatedCost) || 0);
      if (qtyOut <= 0 || mov.ingredientId.startsWith('product:')) continue;
      const cur = consumptionByIng.get(mov.ingredientId) || { qty: 0, cost: 0 };
      consumptionByIng.set(mov.ingredientId, {
        qty: round2(cur.qty + qtyOut),
        cost: round2(cur.cost + costOut),
      });
    }
  }

  const topConsumedIngredients: TopConsumedIngredient[] = Array.from(consumptionByIng.entries())
    .map(([ingredientId, stats]) => {
      const ing = ingMap.get(ingredientId);
      if (!ing) return null;
      return {
        ingredientId: ing.id,
        name: ing.name,
        unit: ing.unit,
        monthlyQuantity: stats.qty,
        monthlyCost: stats.cost,
        currentStock: ing.currentStock,
        minStockAlert: ing.minStockAlert,
        isLow: ing.currentStock <= ing.minStockAlert,
      };
    })
    .filter((x): x is TopConsumedIngredient => Boolean(x))
    .sort((a, b) => b.monthlyCost - a.monthlyCost)
    .slice(0, 8);

  const monthlyStockConsumptionCost = round2(
    Array.from(consumptionByIng.values()).reduce((s, c) => s + c.cost, 0)
  );

  let lowStockCount = 0;
  let lowStockReplenishmentCost = 0;
  for (const ing of ingredients) {
    if (ing.currentStock <= ing.minStockAlert) {
      lowStockCount += 1;
      const targetLevel = Math.max(ing.minStockAlert * 1.5, ing.minStockAlert + ing.packageQuantity);
      const missingQty = Math.max(0, targetLevel - ing.currentStock);
      const packsNeeded = ing.packageQuantity > 0 ? Math.ceil(missingQty / ing.packageQuantity) : 1;
      const itemReplenishCost = round2(packsNeeded * (Number(ing.packageCost) || 0));
      lowStockReplenishmentCost = round2(lowStockReplenishmentCost + itemReplenishCost);
      lowStockEntries.push({
        id: `low-${ing.id}`,
        date: todayStr,
        title: ing.name,
        subtitle: `Saldo: ${ing.currentStock} ${ing.unit} (mín: ${ing.minStockAlert} ${ing.unit}) · Comprar ~${packsNeeded} emb.`,
        category: 'Estoque Baixo',
        amount: itemReplenishCost,
        kind: 'low_stock',
      });
    }
  }

  const observedStockMonthly = round2(Math.max(avgStockRaw, monthlyStockConsumptionCost));
  const conservativeCmvRate = Math.max(32, Number(financialPlan.stockPercent) || 35);
  const isConservativeEstimate =
    referenceMonthlyRevenue > 0 && observedStockMonthly < referenceMonthlyRevenue * 0.15;
  const conservativeNote = isConservativeEstimate
    ? `Histórico de compras pós-Marco Zero ainda em formação — aplicando piso conservador de ${conservativeCmvRate}% em insumos para o simulador não superestimar sua sobra.`
    : undefined;

  const referenceMonthlyStockSpend = round2(
    isConservativeEstimate
      ? referenceMonthlyRevenue * (conservativeCmvRate / 100)
      : observedStockMonthly
  );
  const referenceMonthlyFixedSpend = round2(avgFixedRaw);
  const referenceMonthlyOperatingProfit = round2(
    Math.max(0, referenceMonthlyRevenue - referenceMonthlyStockSpend - referenceMonthlyFixedSpend)
  );

  const cmvPercent =
    referenceMonthlyRevenue > 0
      ? round2((referenceMonthlyStockSpend / referenceMonthlyRevenue) * 100)
      : 0;
  const netMarginPercent =
    referenceMonthlyRevenue > 0
      ? round2((referenceMonthlyOperatingProfit / referenceMonthlyRevenue) * 100)
      : 0;
  const wastePercentOfRevenue =
    referenceMonthlyRevenue > 0 ? round2((monthlyWasteCost / referenceMonthlyRevenue) * 100) : 0;

  // Comprometimento futuro (próximos 6 meses de cartão / boletos pendentes)
  const next6Yms = [1, 2, 3, 4, 5, 6].map((offset) => addMonthsToYmd(`${currentYm}-15`, offset).slice(0, 7));
  const nextMonthFutureCommit = round2(futureByMonth[next6Yms[0]] || 0);
  const next3Sum = next6Yms.slice(0, 3).reduce((s, ym) => s + (futureByMonth[ym] || 0), 0);
  const avgNext3MonthsFutureCommit = round2(next3Sum / 3);
  const peakNext6MonthsFutureCommit = round2(
    Math.max(...next6Yms.map((ym) => futureByMonth[ym] || 0), 0)
  );

  // Reserva & Runway
  const totalLiquidSafety = round2(
    Math.max(0, currentCashBalance) + Math.max(0, Number(financialPlan.emergencyReserveCurrent) || 0)
  );
  const monthlyEssentialBurn = Math.max(
    referenceMonthlyFixedSpend + referenceMonthlyStockSpend * 0.4,
    500
  );
  const reserveRunwayMonths = round2(totalLiquidSafety / monthlyEssentialBurn);
  const reserveGoalProgressPercent =
    financialPlan.emergencyReserveGoal > 0
      ? Math.min(
          100,
          round2(
            ((Number(financialPlan.emergencyReserveCurrent) || 0) /
              financialPlan.emergencyReserveGoal) *
              100
          )
        )
      : 100;

  const revenueGoalProgressPercent =
    financialPlan.monthlyRevenueGoal > 0
      ? Math.min(
          150,
          round2((currentMonthForecastRevenue / financialPlan.monthlyRevenueGoal) * 100)
        )
      : 0;

  // Separação por Potes (Envelopes)
  // - Modo "revenue": divide 100% do Faturamento entre os 5 potes (Estoque + Fixos + Reserva + Investimentos + Retirada)
  // - Modo "profit": Estoque e Fixos já foram pagos antes da sobra; divide 100% do Lucro/Sobra apenas entre os 3 potes de destino (Reserva + Investimentos + Retirada)
  const isProfitMode = financialPlan.allocationBase === 'profit';
  const potBaseAmount = isProfitMode
    ? Math.max(0, referenceMonthlyOperatingProfit)
    : Math.max(0, referenceMonthlyRevenue);

  const potSumPercent = isProfitMode
    ? round2(
        (Number(financialPlan.emergencyReservePercent) || 0) +
          (Number(financialPlan.investmentsPercent) || 0) +
          (Number(financialPlan.ownerDrawPercent) || 0)
      )
    : round2(
        (Number(financialPlan.stockPercent) || 0) +
          (Number(financialPlan.fixedCostsPercent) || 0) +
          (Number(financialPlan.emergencyReservePercent) || 0) +
          (Number(financialPlan.investmentsPercent) || 0) +
          (Number(financialPlan.ownerDrawPercent) || 0)
      );

  const buildPot = (
    id: PotAllocationRow['id'],
    label: string,
    description: string,
    percent: number,
    actual: number,
    isSpendPot: boolean
  ): PotAllocationRow => {
    const target = round2((potBaseAmount * percent) / 100);
    let status: PotAllocationRow['status'] = 'on_track';
    if (isSpendPot) {
      if (target > 0 && actual > target * 1.1) status = 'over';
      else if (target > 0 && actual < target * 0.5) status = 'under';
    } else {
      if (target > 0 && actual < target * 0.7) status = 'under';
    }
    return {
      id,
      label,
      description,
      percent,
      targetMonthlyAmount: target,
      actualCurrentMonthAmount: round2(actual),
      status,
    };
  };

  const pots: PotAllocationRow[] = isProfitMode
    ? [
        buildPot(
          'reserve',
          'Reserva de Emergência',
          'Caixa blindado separado (Caixinha / CDB) para imprevistos',
          financialPlan.emergencyReservePercent,
          currentMonthReserveTransfer,
          false
        ),
        buildPot(
          'investments',
          'Fundo de Investimentos',
          'Reserva 2.0 separada para freezer, equipamentos e expansão',
          financialPlan.investmentsPercent,
          currentMonthInvestmentFundTransfer,
          false
        ),
        buildPot(
          'owner',
          'Retirada / Pró-Labore',
          'Retirada pessoal segura da sobra sem descapitalizar o caixa',
          financialPlan.ownerDrawPercent,
          currentMonthOwnerDraw,
          true
        ),
      ]
    : [
        buildPot(
          'stock',
          'Reinvestimento (Custos)',
          'Insumos, embalagens, utensílios e equipamentos do dia a dia',
          financialPlan.stockPercent,
          currentMonthStockSpend,
          true
        ),
        buildPot(
          'fixed',
          'Custos Fixos & Operação',
          'Gás, energia, água, taxas, frete, marketing e manutenção',
          financialPlan.fixedCostsPercent,
          currentMonthFixedSpend,
          true
        ),
        buildPot(
          'reserve',
          'Reserva de Emergência',
          'Caixa blindado separado (Caixinha / CDB) para imprevistos',
          financialPlan.emergencyReservePercent,
          currentMonthReserveTransfer,
          false
        ),
        buildPot(
          'investments',
          'Fundo de Investimentos',
          'Reserva 2.0 separada para freezer, equipamentos e expansão',
          financialPlan.investmentsPercent,
          currentMonthInvestmentFundTransfer,
          false
        ),
        buildPot(
          'owner',
          'Retirada / Pró-Labore',
          'Retirada pessoal segura sem descapitalizar o caixa',
          financialPlan.ownerDrawPercent,
          currentMonthOwnerDraw,
          true
        ),
      ];

  // Visão pós-retirada (separa o lucro que a empresa gerou do que efetivamente ficou livre na empresa!)
  const plannedOwnerDrawMonthly = round2(
    pots.find((p) => p.id === 'owner')?.targetMonthlyAmount || 0
  );
  const referenceFreeAfterOwnerDraw = round2(
    referenceMonthlyOperatingProfit - currentMonthOwnerDraw
  );
  const currentMonthFreeAfterAllocations = round2(
    referenceMonthlyOperatingProfit -
      currentMonthOwnerDraw -
      currentMonthReserveTransfer -
      currentMonthInvestmentFundTransfer
  );
  const companyRetainedCapacity = round2(
    Math.max(0, referenceMonthlyOperatingProfit - plannedOwnerDrawMonthly)
  );
  const ownerDrawPercentOfOperatingProfit =
    referenceMonthlyOperatingProfit > 0
      ? round2((currentMonthOwnerDraw / referenceMonthlyOperatingProfit) * 100)
      : currentMonthOwnerDraw > 0
      ? 100
      : 0;
  const isOwnerDrawOverTarget =
    currentMonthOwnerDraw > 0 &&
    ((plannedOwnerDrawMonthly > 0 && currentMonthOwnerDraw > plannedOwnerDrawMonthly * 1.1) ||
      ownerDrawPercentOfOperatingProfit > 65);

  // Comprometimento futuro calculado sobre a capacidade retida na empresa (após a meta de Pró-labore!)
  const surplusForDebtRatio = Math.max(
    companyRetainedCapacity,
    referenceMonthlyOperatingProfit * 0.5,
    referenceMonthlyRevenue * 0.25,
    1
  );
  const futureCommitmentPercent = round2(
    (Math.max(nextMonthFutureCommit, avgNext3MonthsFutureCommit) / surplusForDebtRatio) * 100
  );

  // Orçamento sugerido de estoque vs Pote de Estoque
  const stockBudgetMonthly = isProfitMode
    ? referenceMonthlyStockSpend
    : pots[0]?.targetMonthlyAmount || 0;
  const suggestedMonthlyStockBudget = round2(
    Math.max(monthlyStockConsumptionCost, avgStockOnlyRaw) + lowStockReplenishmentCost * 0.5
  );
  const stockBudgetStatus: FinancialHealthReport['stockBudgetStatus'] =
    suggestedMonthlyStockBudget === 0 || stockBudgetMonthly >= suggestedMonthlyStockBudget * 1.1
      ? 'comfortable'
      : stockBudgetMonthly >= suggestedMonthlyStockBudget * 0.9
      ? 'ideal'
      : 'tight';

  // Nota de Saúde Financeira (0..100)
  let score = 0;
  // 1) Margem / CMV (25 pts)
  if (referenceMonthlyRevenue === 0) {
    score += 15;
  } else if (cmvPercent <= 36 && netMarginPercent >= 40) {
    score += 25;
  } else if (cmvPercent <= 45 && netMarginPercent >= 25) {
    score += 18;
  } else {
    score += 9;
  }

  // 2) Fôlego de Reserva (25 pts)
  if (reserveRunwayMonths >= 3) score += 25;
  else if (reserveRunwayMonths >= 1.5) score += 17;
  else if (reserveRunwayMonths >= 0.5) score += 10;
  else score += 4;

  // 3) Comprometimento de Faturas Futuras (25 pts)
  if (futureCommitmentPercent <= 15) score += 25;
  else if (futureCommitmentPercent <= 25) score += 19;
  else if (futureCommitmentPercent <= 35) score += 11;
  else score += 4;

  // 4) Controle de Desperdício (15 pts)
  if (wastePercentOfRevenue <= 1) score += 15;
  else if (wastePercentOfRevenue <= 3) score += 10;
  else score += 5;

  // 5) Ritmo de Meta de Faturamento (10 pts)
  if (revenueGoalProgressPercent >= 80) score += 10;
  else if (revenueGoalProgressPercent >= 45) score += 7;
  else score += 4;

  // Ajuste honesto se a retirada pessoal estiver drenando quase toda a sobra operacional
  if (ownerDrawPercentOfOperatingProfit >= 80) {
    score -= 15;
  } else if (isOwnerDrawOverTarget) {
    score -= 8;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const gradeLabel: FinancialHealthReport['gradeLabel'] =
    score >= 82 ? 'Excelente' : score >= 65 ? 'Saudável' : score >= 45 ? 'Atenção' : 'Crítico';

  // Insights práticos em português claro
  const insights: HealthInsight[] = [];

  if (isOwnerDrawOverTarget) {
    insights.push({
      severity: ownerDrawPercentOfOperatingProfit >= 80 ? 'danger' : 'warning',
      title: `Retirada consumiu ${ownerDrawPercentOfOperatingProfit.toFixed(0)}% da sobra operacional`,
      detail: `Você retirou ${formatMoneySimple(currentMonthOwnerDraw)} de ${formatMoneySimple(
        referenceMonthlyOperatingProfit
      )} (meta do pote: ${formatMoneySimple(plannedOwnerDrawMonthly)}). Restam ${formatMoneySimple(
        referenceFreeAfterOwnerDraw
      )} livres na empresa para Reserva, Investimentos e faturas.`,
    });
  }

  if (reserveRunwayMonths < 2) {
    insights.push({
      severity: 'warning',
      title: `Reserva cobre ${reserveRunwayMonths.toFixed(1)} mês(es) de operação`,
      detail: `Meta recomendada é de 3 meses (${formatMoneySimple(
        monthlyEssentialBurn * 3
      )}). Priorize alimentar o pote de Reserva antes de assumir parcelas longas.`,
    });
  } else {
    insights.push({
      severity: 'good',
      title: `Reserva sólida (${reserveRunwayMonths.toFixed(1)} meses de fôlego)`,
      detail: `Seu caixa + reserva somam ${formatMoneySimple(
        totalLiquidSafety
      )}, trazendo segurança para planejar novos equipamentos.`,
    });
  }

  if (futureCommitmentPercent > financialPlan.maxInstallmentCommitmentPercent) {
    insights.push({
      severity: 'danger',
      title: `Faturas futuras em ${futureCommitmentPercent.toFixed(0)}% da sobra mensal`,
      detail: `Acima do seu teto seguro de ${financialPlan.maxInstallmentCommitmentPercent}%. Evite novas compras parceladas até aliviar as próximas faturas.`,
    });
  } else if (peakNext6MonthsFutureCommit > 0) {
    insights.push({
      severity: 'good',
      title: `Cartão futuro sob controle (${futureCommitmentPercent.toFixed(0)}% da sobra)`,
      detail: `Pico previsto nos próximos 6 meses é de ${formatMoneySimple(
        peakNext6MonthsFutureCommit
      )}/mês — dentro do limite seguro de ${financialPlan.maxInstallmentCommitmentPercent}%.`,
    });
  }

  if (lowStockCount > 0) {
    insights.push({
      severity: stockBudgetStatus === 'tight' ? 'warning' : 'good',
      title: `${lowStockCount} insumo(s) abaixo do mínimo (${formatMoneySimple(
        lowStockReplenishmentCost
      )} para repor)`,
      detail:
        stockBudgetStatus === 'tight'
          ? `O pote de Estoque (${financialPlan.stockPercent}%) está apertado frente à reposição necessária — considere reforçar esse percentual.`
          : `O orçamento mensal de Estoque (${formatMoneySimple(
              stockBudgetMonthly
            )}/mês) comporta bem a reposição.`,
    });
  }

  if (monthlyWasteCost > 0) {
    insights.push({
      severity: wastePercentOfRevenue > 2.5 ? 'warning' : 'good',
      title: `Desperdício nos últimos 30 dias: ${formatMoneySimple(monthlyWasteCost)}`,
      detail:
        wastePercentOfRevenue > 2.5
          ? `Representa ${wastePercentOfRevenue.toFixed(1)}% da receita — vale revisar o principal motivo na aba Estoque → Desperdícios.`
          : `Mantido em nível baixo (${wastePercentOfRevenue.toFixed(1)}% da receita).`,
    });
  }

  if (insights.length < 3 && cashZeroDate) {
    insights.push({
      severity: potSumPercent === 100 ? 'good' : 'warning',
      title: `Separação configurada (${potSumPercent}%)`,
      detail:
        potSumPercent === 100
          ? isProfitMode
            ? `Seus 3 potes sobre o lucro somam 100% — insumos e fixos saem primeiro, e cada R$ de sobra tem destino claro.`
            : `Seus 5 potes sobre o faturamento somam 100% — cada entrada já tem destino claro.`
          : `Ajuste os percentuais dos potes para somarem 100% (atual: ${potSumPercent}%).`,
    });
  }

  const sortDesc = (a: BreakdownEntry, b: BreakdownEntry) => b.date.localeCompare(a.date);
  const sortAsc = (a: BreakdownEntry, b: BreakdownEntry) => a.date.localeCompare(b.date);

  return {
    score,
    gradeLabel,
    monthsAnalyzed,
    currentYm,
    currentMonthRevenue,
    currentMonthForecastRevenue,
    currentMonthStockSpend,
    currentMonthFixedSpend,
    currentMonthOwnerDraw,
    currentMonthReserveTransfer,
    currentMonthInvestmentFundTransfer,
    currentMonthTotalExpenses,
    currentMonthOperatingProfit,
    referenceMonthlyRevenue,
    referenceMonthlyStockSpend,
    referenceMonthlyFixedSpend,
    referenceMonthlyOperatingProfit,
    referenceFreeAfterOwnerDraw,
    currentMonthFreeAfterAllocations,
    plannedOwnerDrawMonthly,
    companyRetainedCapacity,
    ownerDrawPercentOfOperatingProfit,
    isOwnerDrawOverTarget,
    cmvPercent,
    netMarginPercent,
    isConservativeEstimate,
    conservativeNote,
    monthlyWasteCost,
    wastePercentOfRevenue,
    futureByMonth,
    nextMonthFutureCommit,
    avgNext3MonthsFutureCommit,
    peakNext6MonthsFutureCommit,
    futureCommitmentPercent,
    investmentFundCurrent: round2(Number(financialPlan.investmentFundCurrent) || 0),
    monthlyEssentialBurn: round2(monthlyEssentialBurn),
    totalLiquidSafety,
    reserveRunwayMonths,
    reserveGoalProgressPercent,
    revenueGoalProgressPercent,
    pots,
    potSumPercent,
    stockBudgetMonthly,
    topConsumedIngredients,
    monthlyStockConsumptionCost,
    lowStockCount,
    lowStockReplenishmentCost,
    suggestedMonthlyStockBudget,
    stockBudgetStatus,
    insights: insights.slice(0, 4),
    breakdown: {
      revenueRealizedEntries: revenueRealizedEntries.sort(sortDesc),
      revenuePendingEntries: revenuePendingEntries.sort(sortAsc),
      reinvestmentEntries: reinvestmentEntries.sort(sortDesc),
      fixedCostEntries: fixedCostEntries.sort(sortDesc),
      reserveTransferEntries: reserveTransferEntries.sort(sortDesc),
      investmentFundEntries: investmentFundEntries.sort(sortDesc),
      ownerDrawEntries: ownerDrawEntries.sort(sortDesc),
      futureExpenseEntries: futureExpenseEntries.sort(sortAsc),
      wasteEntries: wasteEntries.sort(sortDesc),
      lowStockEntries: lowStockEntries.sort((a, b) => b.amount - a.amount),
    },
  };
}

function formatMoneySimple(v: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
}

export type InstallmentOptionAnalysis = {
  installments: number;
  installmentValue: number;
  peakMonthLoad: number;
  peakCommitmentPercent: number;
  fitsSafely: boolean;
  status: 'safe' | 'tight' | 'risky';
};

export type InvestmentDecisionAnalysis = {
  verdict: 'buy_cash_now' | 'save_for_cash' | 'installments' | 'wait_reserve';
  verdictTitle: string;
  verdictReason: string;
  remainingCashNeeded: number;
  remainingInstallmentNeeded: number;
  cashDiscountSaved: number;

  // Cenário 1: À vista hoje
  canBuyCashNow: boolean;
  investmentFundAvailable: number;
  cashNeededFromOperating: number;
  cashLeftAfterPurchase: number;
  safeCashFloor: number;

  // Cenário 2: Juntar para comprar à vista
  monthlySavingsCapacity: number;
  monthsToSaveCash: number | null;
  targetCashDateLabel: string | null;

  // Cenário 3: Parcelado
  bestInstallmentOption: InstallmentOptionAnalysis | null;
  installmentOptions: InstallmentOptionAnalysis[];

  // Payback (se informou retorno mensal estimado)
  paybackMonths: number | null;

  // Alerta caso a retirada real do mês esteja acima da meta do pote
  ownerDrawWarning?: string;
};

/**
 * Motor de Decisão de Investimentos:
 * Compara À Vista Agora vs Juntar para À Vista vs Parcelar em Nx cruzando com seu caixa real,
 * reserva mínima e calendário real de faturas futuras do cartão!
 */
export function analyzeInvestmentDecision(params: {
  goal: InvestmentGoal;
  report: FinancialHealthReport;
  financialPlan: FinancialPlan;
  currentCashBalance: number;
  todayStr: string;
}): InvestmentDecisionAnalysis {
  const { goal, report, financialPlan, currentCashBalance, todayStr } = params;

  const cashPrice = Math.max(0, Number(goal.cashPrice) || 0);
  const installmentPrice = Math.max(cashPrice, Number(goal.installmentPrice) || cashPrice);
  const savedAmount = Math.max(0, Number(goal.savedAmount) || 0);
  const maxInstallments = Math.max(1, Math.min(24, Math.round(Number(goal.maxInstallments) || 10)));

  const remainingCashNeeded = round2(Math.max(0, cashPrice - savedAmount));
  const remainingInstallmentNeeded = round2(Math.max(0, installmentPrice - savedAmount));
  const cashDiscountSaved = round2(Math.max(0, installmentPrice - cashPrice));
  const interestRatePercent = cashPrice > 0 ? round2((cashDiscountSaved / cashPrice) * 100) : 0;

  // Piso seguro de caixa que NÃO pode ser zerado na compra à vista
  // O saldo do Fundo de Investimentos ("Reserva 2.0") entra primeiro antes de mexer no Caixa Operacional!
  const investmentFundAvailable = round2(Math.max(0, Number(financialPlan.investmentFundCurrent) || 0));
  const safeCashFloor = round2(
    Math.max(
      report.referenceMonthlyFixedSpend * 1.5,
      report.nextMonthFutureCommit,
      1000
    )
  );
  const cashNeededFromOperating = round2(Math.max(0, remainingCashNeeded - investmentFundAvailable));
  const cashLeftAfterPurchase = round2(currentCashBalance - cashNeededFromOperating);
  const canBuyCashNow = cashNeededFromOperating === 0 || cashLeftAfterPurchase >= safeCashFloor;

  // Capacidade mensal para juntar (baseada na sobra RETIDA na empresa após a meta de Pró-labore!)
  const investPot = report.pots.find((p) => p.id === 'investments')?.targetMonthlyAmount || 0;
  const retainedBasis = Math.max(0, report.companyRetainedCapacity);
  const freeMonthlySurplus = Math.max(0, retainedBasis - report.avgNext3MonthsFutureCommit);
  const monthlySavingsCapacity = round2(
    Math.min(
      Math.max(investPot, freeMonthlySurplus),
      Math.max(investPot, freeMonthlySurplus * 0.45)
    )
  );

  const monthsToSaveCash =
    remainingCashNeeded <= 0
      ? 0
      : monthlySavingsCapacity >= 50
      ? Math.ceil(remainingCashNeeded / monthlySavingsCapacity)
      : null;

  const targetCashDateLabel =
    monthsToSaveCash !== null
      ? monthsToSaveCash === 0
        ? 'Agora'
        : formatYmLabel(addMonthsToYmd(todayStr, monthsToSaveCash).slice(0, 7))
      : null;

  // Simulação no crédito de 1x (próxima fatura) até maxInstallments cruzando com faturas futuras REAIS
  // Protegida contra o Pró-labore: nunca usa o dinheiro da retirada planejada como margem pra parcela!
  const maxSafeCommitPct = Math.max(
    10,
    Math.min(50, Number(financialPlan.maxInstallmentCommitmentPercent) || 25)
  );
  const surplusDenominator = Math.max(retainedBasis, 1);
  const currentYm = todayStr.slice(0, 7);

  const installmentOptions: InstallmentOptionAnalysis[] = [];
  if (maxInstallments >= 1 && remainingInstallmentNeeded > 0) {
    for (let n = 1; n <= maxInstallments; n++) {
      // 1x no crédito normalmente usa o preço à vista (ou o que falta à vista); 2x+ usa o preço parcelado
      const baseAmount = n === 1 ? remainingCashNeeded : remainingInstallmentNeeded;
      if (baseAmount <= 0) continue;
      const installmentValue = round2(baseAmount / n);
      let peakMonthLoad = 0;
      for (let m = 1; m <= n; m++) {
        const ym = addMonthsToYmd(`${currentYm}-15`, m).slice(0, 7);
        const existingLoad = report.futureByMonth[ym] || 0;
        const monthLoad = round2(existingLoad + installmentValue);
        if (monthLoad > peakMonthLoad) peakMonthLoad = monthLoad;
      }

      const peakCommitmentPercent = round2((peakMonthLoad / surplusDenominator) * 100);
      const fitsSafely =
        retainedBasis > 0 &&
        peakCommitmentPercent <= maxSafeCommitPct &&
        peakMonthLoad <= retainedBasis * 0.85;

      const status: InstallmentOptionAnalysis['status'] = fitsSafely
        ? 'safe'
        : peakCommitmentPercent <= maxSafeCommitPct + 10
        ? 'tight'
        : 'risky';

      installmentOptions.push({
        installments: n,
        installmentValue,
        peakMonthLoad,
        peakCommitmentPercent,
        fitsSafely,
        status,
      });
    }
  }

  // Melhor opção de parcelamento = menor número de parcelas que cabe com segurança!
  const bestSafeInstallment = installmentOptions.find((o) => o.fitsSafely) || null;
  const bestTightInstallment =
    !bestSafeInstallment
      ? installmentOptions.find((o) => o.status === 'tight') || null
      : null;
  const bestInstallmentOption = bestSafeInstallment || bestTightInstallment;

  const paybackMonths =
    goal.expectedMonthlyReturn && goal.expectedMonthlyReturn > 0
      ? Math.ceil(cashPrice / goal.expectedMonthlyReturn)
      : null;

  // ==================== MOTOR DE VEREDITO ====================
  let verdict: InvestmentDecisionAnalysis['verdict'];
  let verdictTitle: string;
  let verdictReason: string;

  if (canBuyCashNow) {
    verdict = 'buy_cash_now';
    verdictTitle =
      remainingCashNeeded === 0
        ? 'Meta 100% acumulada — pode comprar à vista!'
        : `Comprar à vista agora (${formatMoneySimple(cashPrice)})`;
    verdictReason =
      cashDiscountSaved > 0
        ? `Seu caixa suporta a compra mantendo ${formatMoneySimple(
            cashLeftAfterPurchase
          )} de margem de segurança (acima do piso de ${formatMoneySimple(
            safeCashFloor
          )}) e você economiza ${formatMoneySimple(cashDiscountSaved)} de desconto/juros.`
        : `Seu caixa atual comporta a compra mantendo ${formatMoneySimple(
            cashLeftAfterPurchase
          )} livres, sem comprometer suas faturas futuras.`;
  } else if (
    bestSafeInstallment &&
    (goal.priority === 'essential' ||
      (paybackMonths !== null && paybackMonths <= 6) ||
      bestSafeInstallment.installments === 1 ||
      (interestRatePercent <= 4 && (monthsToSaveCash === null || monthsToSaveCash >= 4)))
  ) {
    verdict = 'installments';
    verdictTitle =
      bestSafeInstallment.installments === 1
        ? `Crédito em 1x na próxima fatura (${formatMoneySimple(bestSafeInstallment.installmentValue)})`
        : `Parcelar em ${bestSafeInstallment.installments}x de ${formatMoneySimple(
            bestSafeInstallment.installmentValue
          )}`;
    verdictReason =
      bestSafeInstallment.installments === 1
        ? `Cabe em 1 única fatura no crédito sem juros (pico de ${bestSafeInstallment.peakCommitmentPercent.toFixed(
            0
          )}% da sobra, dentro do teto de ${maxSafeCommitPct}%), preservando seu caixa atual de ${formatMoneySimple(
            currentCashBalance
          )}.`
        : paybackMonths !== null && paybackMonths <= 6
        ? `Cabe com folga nas faturas futuras (pico de ${bestSafeInstallment.peakCommitmentPercent.toFixed(
            0
          )}% da sobra, dentro do teto de ${maxSafeCommitPct}%) e se paga em ~${paybackMonths} mês(es) — vale antecipar sem esperar ${
            monthsToSaveCash ?? '?'
          } meses.`
        : `É o menor parcelamento que mantém suas faturas futuras dentro do teto seguro de ${maxSafeCommitPct}% (pico de ${bestSafeInstallment.peakCommitmentPercent.toFixed(
            0
          )}%), preservando seu caixa atual de ${formatMoneySimple(currentCashBalance)}.`;
  } else if (monthsToSaveCash !== null && monthsToSaveCash <= 12) {
    verdict = 'save_for_cash';
    verdictTitle = `Juntar por ${monthsToSaveCash} ${
      monthsToSaveCash === 1 ? 'mês' : 'meses'
    } e comprar à vista (${targetCashDateLabel})`;
    verdictReason =
      cashDiscountSaved > 0
        ? `Guardando ~${formatMoneySimple(
            monthlySavingsCapacity
          )}/mês no pote de Investimentos, você compra à vista em ${targetCashDateLabel}, economiza ${formatMoneySimple(
            cashDiscountSaved
          )} (${interestRatePercent.toFixed(0)}%) e não aperta as faturas futuras.`
        : `Guardando ~${formatMoneySimple(
            monthlySavingsCapacity
          )}/mês no pote de Investimentos, você compra à vista em ${targetCashDateLabel} sem comprometer seu cartão nem sua reserva.`;
  } else if (bestSafeInstallment) {
    verdict = 'installments';
    verdictTitle =
      bestSafeInstallment.installments === 1
        ? `Crédito em 1x na próxima fatura (${formatMoneySimple(bestSafeInstallment.installmentValue)})`
        : `Parcelar em ${bestSafeInstallment.installments}x de ${formatMoneySimple(
            bestSafeInstallment.installmentValue
          )}`;
    verdictReason = `Juntar à vista levaria mais de 1 ano, enquanto ${bestSafeInstallment.installments}x cabe com segurança nas suas faturas futuras (pico de ${bestSafeInstallment.peakCommitmentPercent.toFixed(
      0
    )}% da sobra mensal).`;
  } else {
    verdict = 'wait_reserve';
    verdictTitle = 'Aguardar e fortalecer caixa / faturas primeiro';
    verdictReason =
      report.referenceMonthlyOperatingProfit <= 0
        ? 'Ainda não há histórico suficiente de sobra mensal positiva após o Marco Zero — registre entradas/despesas do mês ou aumente a reserva antes de assumir este gasto.'
        : `Mesmo em ${maxInstallments}x, somado às suas faturas já abertas, o comprometimento passaria do teto seguro de ${maxSafeCommitPct}%. Priorize quitar faturas atuais ou acumular aportes antes da compra.`;
  }

  const ownerDrawWarning = report.isOwnerDrawOverTarget
    ? `Neste mês você retirou ${formatMoneySimple(
        report.currentMonthOwnerDraw
      )} em pró-labore (acima da meta de ${formatMoneySimple(
        report.plannedOwnerDrawMonthly
      )}). Para o plano acima funcionar sem apertar o caixa, mantenha a retirada dentro do pote.`
    : undefined;

  return {
    verdict,
    verdictTitle,
    verdictReason,
    remainingCashNeeded,
    remainingInstallmentNeeded,
    cashDiscountSaved,
    canBuyCashNow,
    investmentFundAvailable,
    cashNeededFromOperating,
    cashLeftAfterPurchase,
    safeCashFloor,
    monthlySavingsCapacity,
    monthsToSaveCash,
    targetCashDateLabel,
    bestInstallmentOption,
    installmentOptions,
    paybackMonths,
    ownerDrawWarning,
  };
}
