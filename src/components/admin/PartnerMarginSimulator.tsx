'use client';

import React, { useMemo, useState } from 'react';
import {
  CustomOrderOption,
  Ingredient,
  Order,
  PartnerPortalConfig,
  PartnerPortalPackage,
  Recipe,
  StoreSettings,
} from '@/types';
import { formatCurrency } from '@/lib/utils';
import { resolvePartnerPortalConfig } from '@/lib/partner-portal';
import {
  DEFAULT_PARTNER_PACKAGE_COMPOSITION,
  findMatchingRecipe,
} from '@/lib/stock-engine';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  Check,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  TrendingUp,
  Package,
  AlertTriangle,
} from 'lucide-react';

interface PartnerMarginSimulatorProps {
  recipes: Recipe[];
  ingredientsMap: Map<string, Ingredient>;
  customOptions: CustomOrderOption[];
  orders: Order[];
  settings: StoreSettings;
  onUpdateSettings: (updates: Partial<StoreSettings>) => void;
  onShowToast: (msg: string) => void;
}

function calcRecipeUnitCost(recipe: Recipe, ingredientsMap: Map<string, Ingredient>): number {
  const ingCost = recipe.ingredients.reduce((s, item) => {
    const ing = ingredientsMap.get(item.ingredientId);
    return s + (ing ? (Number(item.quantity) || 0) * ing.costPerUnit : 0);
  }, 0);
  const pkgCost = recipe.packaging.reduce((s, item) => {
    const ing = ingredientsMap.get(item.ingredientId);
    return s + (ing ? (Number(item.quantity) || 0) * ing.costPerUnit : 0);
  }, 0);
  const safeYield = recipe.yieldQuantity > 0 ? recipe.yieldQuantity : 1;
  return (ingCost + pkgCost) / safeYield;
}

function getCategoryShort(cat: Recipe['category']): string {
  if (cat === 'sweet_traditional') return 'Tradicional';
  if (cat === 'sweet_gourmet') return 'Gourmet';
  if (cat === 'sweet_fine') return 'Fino';
  return 'Outro';
}

export default function PartnerMarginSimulator({
  recipes,
  ingredientsMap,
  customOptions,
  orders,
  settings,
  onUpdateSettings,
  onShowToast,
}: PartnerMarginSimulatorProps) {
  const portalConfig: PartnerPortalConfig = useMemo(
    () => resolvePartnerPortalConfig(settings.partnerPortal),
    [settings.partnerPortal]
  );

  // Composição editável do Pacote Base (120 doces: 30 Brigadeiro, 20 Ferrero, 25 Ninho c/ Nutella, 20 Oreo, 25 Beijinho)
  const [compositionDraft, setCompositionDraft] = useState<
    Array<{ flavorName: string; quantity: number }>
  >(() =>
    settings.partnerPackageComposition && settings.partnerPackageComposition.length > 0
      ? settings.partnerPackageComposition.map((c) => ({ ...c }))
      : DEFAULT_PARTNER_PACKAGE_COMPOSITION.map((c) => ({ ...c }))
  );

  // Rascunho editável dos pacotes pré-estabelecidos
  const [packagesDraft, setPackagesDraft] = useState<PartnerPortalPackage[]>(
    () => portalConfig.packages
  );
  const [unitPriceDraft, setUnitPriceDraft] = useState<string>(() =>
    portalConfig.unitPricePerSweet.toFixed(2)
  );
  const [flavorPricesDraft, setFlavorPricesDraft] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(portalConfig.flavorUnitPrices || {})) {
      out[k] = v.toFixed(2);
    }
    return out;
  });

  // Simulador de aumento (%)
  const [simPercent, setSimPercent] = useState<number>(0);
  const [estimatedMonthlyEvents, setEstimatedMonthlyEvents] = useState<number>(() => {
    const partnerOrders = orders.filter(
      (o) => o.source === 'partner_excel' && o.orderStatus !== 'cancelled'
    );
    if (partnerOrders.length === 0) return 12;
    const months = new Set(partnerOrders.map((o) => (o.scheduledDate || '').slice(0, 7)).filter(Boolean));
    const avg = Math.round(partnerOrders.length / Math.max(1, months.size));
    return Math.max(1, Math.min(60, avg || 12));
  });
  const [confirmApplyRaise, setConfirmApplyRaise] = useState(false);

  const sweetRecipes = useMemo(
    () =>
      recipes.filter(
        (r) =>
          r.category === 'sweet_traditional' ||
          r.category === 'sweet_gourmet' ||
          r.category === 'sweet_fine'
      ),
    [recipes]
  );

  const parsedUnitPrice = useMemo(() => {
    const val = parseFloat(unitPriceDraft.replace(',', '.'));
    return Number.isFinite(val) && val > 0 ? val : portalConfig.unitPricePerSweet;
  }, [unitPriceDraft, portalConfig.unitPricePerSweet]);

  const simMultiplier = 1 + simPercent / 100;

  // Calcula custo real detalhado por sabor da composição do pacote base (120 doces)
  const compositionBreakdown = useMemo(() => {
    const rows = compositionDraft.map((entry, idx) => {
      const rec = findMatchingRecipe({ name: entry.flavorName }, recipes, customOptions);
      const unitCost = rec ? calcRecipeUnitCost(rec, ingredientsMap) : 0;
      const qty = Math.max(0, Math.round(Number(entry.quantity) || 0));
      const lineCost = unitCost * qty;
      const currentUnitRev = parsedUnitPrice;
      const simUnitRev = Math.round(currentUnitRev * simMultiplier * 100) / 100;
      const lineRevenueCurrent = currentUnitRev * qty;
      const lineRevenueSim = simUnitRev * qty;
      const lineProfitCurrent = lineRevenueCurrent - lineCost;
      const lineProfitSim = lineRevenueSim - lineCost;
      const marginCurrent =
        lineRevenueCurrent > 0 && rec ? (lineProfitCurrent / lineRevenueCurrent) * 100 : null;
      const marginSim =
        lineRevenueSim > 0 && rec ? (lineProfitSim / lineRevenueSim) * 100 : null;

      return {
        idx,
        flavorName: entry.flavorName,
        quantity: qty,
        recipe: rec || null,
        unitCost,
        lineCost,
        lineRevenueCurrent,
        lineProfitCurrent,
        lineProfitSim,
        marginCurrent,
        marginSim,
      };
    });

    const totalUnits = rows.reduce((s, r) => s + r.quantity, 0);
    const matchedRows = rows.filter((r) => r.recipe);
    const matchedUnits = matchedRows.reduce((s, r) => s + r.quantity, 0);
    const matchedCost = matchedRows.reduce((s, r) => s + r.lineCost, 0);
    const missingNames = rows.filter((r) => !r.recipe).map((r) => r.flavorName);

    return {
      rows,
      totalUnits,
      matchedUnits,
      matchedCost,
      missingNames,
    };
  }, [compositionDraft, recipes, customOptions, ingredientsMap, parsedUnitPrice, simMultiplier]);

  // Calcula custo real médio por doce (baseado na composição real do pacote do parceiro ou média das receitas)
  const partnerMixMetrics = useMemo(() => {
    if (compositionBreakdown.matchedUnits > 0) {
      return {
        avgUnitCost: compositionBreakdown.matchedCost / compositionBreakdown.matchedUnits,
        source: 'composition' as const,
        missingNames: compositionBreakdown.missingNames,
      };
    }

    if (sweetRecipes.length > 0) {
      const sum = sweetRecipes.reduce((s, r) => s + calcRecipeUnitCost(r, ingredientsMap), 0);
      return {
        avgUnitCost: sum / sweetRecipes.length,
        source: 'average' as const,
        missingNames: compositionBreakdown.missingNames,
      };
    }

    return { avgUnitCost: 0, source: 'none' as const, missingNames: compositionBreakdown.missingNames };
  }, [compositionBreakdown, sweetRecipes, ingredientsMap]);

  // Raio-X de cada sabor no preço do parceiro
  const flavorRows = useMemo(() => {
    return sweetRecipes.map((rec) => {
      const unitCost = calcRecipeUnitCost(rec, ingredientsMap);
      const customRaw = flavorPricesDraft[rec.id];
      const customParsed =
        customRaw !== undefined && customRaw.trim() !== ''
          ? parseFloat(customRaw.replace(',', '.'))
          : NaN;
      const hasCustomPrice = Number.isFinite(customParsed) && customParsed > 0;
      const currentPartnerUnit = hasCustomPrice ? customParsed : parsedUnitPrice;
      const simulatedPartnerUnit = Math.round(currentPartnerUnit * simMultiplier * 100) / 100;

      const currentMargin =
        currentPartnerUnit > 0 ? ((currentPartnerUnit - unitCost) / currentPartnerUnit) * 100 : 0;
      const simulatedMargin =
        simulatedPartnerUnit > 0
          ? ((simulatedPartnerUnit - unitCost) / simulatedPartnerUnit) * 100
          : 0;

      return {
        recipe: rec,
        unitCost,
        hasCustomPrice,
        currentPartnerUnit,
        simulatedPartnerUnit,
        profit120Current: (currentPartnerUnit - unitCost) * 120,
        profit120Simulated: (simulatedPartnerUnit - unitCost) * 120,
        currentMargin,
        simulatedMargin,
      };
    });
  }, [sweetRecipes, ingredientsMap, flavorPricesDraft, parsedUnitPrice, simMultiplier]);

  // Pacote de referência (120 un ou primeiro pacote)
  const basePackage = useMemo(
    () => packagesDraft.find((p) => p.quantity === 120) || packagesDraft[0],
    [packagesDraft]
  );

  const basePkgSummary = useMemo(() => {
    const qty = basePackage?.quantity || 120;
    const currentPrice = basePackage?.price || 155;
    const simulatedPrice = Math.round(currentPrice * simMultiplier * 100) / 100;
    const cost = partnerMixMetrics.avgUnitCost * qty;
    const currentProfit = currentPrice - cost;
    const simulatedProfit = simulatedPrice - cost;
    const currentMargin = currentPrice > 0 ? (currentProfit / currentPrice) * 100 : 0;
    const simulatedMargin = simulatedPrice > 0 ? (simulatedProfit / simulatedPrice) * 100 : 0;
    const extraPerEvent = simulatedPrice - currentPrice;
    const extraPerMonth = extraPerEvent * estimatedMonthlyEvents;

    return {
      qty,
      currentPrice,
      simulatedPrice,
      cost,
      currentProfit,
      simulatedProfit,
      currentMargin,
      simulatedMargin,
      extraPerEvent,
      extraPerMonth,
    };
  }, [basePackage, simMultiplier, partnerMixMetrics.avgUnitCost, estimatedMonthlyEvents]);

  const handleSaveComposition = () => {
    const cleaned = compositionDraft
      .map((c) => ({
        flavorName: c.flavorName.trim(),
        quantity: Math.max(0, Math.round(Number(c.quantity) || 0)),
      }))
      .filter((c) => c.flavorName && c.quantity > 0);

    if (cleaned.length === 0) {
      onShowToast('Adicione pelo menos um sabor na composição do pacote.');
      return;
    }

    const totalQty = cleaned.reduce((s, c) => s + c.quantity, 0);
    const updatedPackages = packagesDraft.map((p) =>
      p.id === 'pkg-120' || p.quantity === totalQty ? { ...p, composition: cleaned } : p
    );
    setPackagesDraft(updatedPackages);

    onUpdateSettings({
      partnerPackageComposition: cleaned,
      partnerPortal: {
        ...portalConfig,
        packages: updatedPackages,
      },
    });
    onShowToast(`Composição do pacote (${totalQty} doces) salva no Portal e no Estoque!`);
  };

  const handleSetTargetUnitPrice = (targetUnit: number) => {
    if (parsedUnitPrice <= 0) return;
    const pct = Math.round(((targetUnit - parsedUnitPrice) / parsedUnitPrice) * 1000) / 10;
    setSimPercent(pct);
  };

  const handleSetTargetMargin = (targetMarginPct: number) => {
    if (partnerMixMetrics.avgUnitCost <= 0 || !basePackage || basePackage.price <= 0) {
      onShowToast('Cadastre ao menos uma receita de doce para calcular pela margem alvo.');
      return;
    }
    const costPkg = partnerMixMetrics.avgUnitCost * basePackage.quantity;
    const neededPrice = costPkg / (1 - targetMarginPct / 100);
    const pct = Math.round(((neededPrice - basePackage.price) / basePackage.price) * 1000) / 10;
    setSimPercent(Math.max(-30, Math.min(200, pct)));
  };

  const persistPartnerChanges = (
    nextPackages: PartnerPortalPackage[],
    nextUnitPrice: number,
    nextFlavorPrices: Record<string, number>,
    toastMessage: string
  ) => {
    const cleanedPackages = nextPackages
      .map((p, idx) => ({
        id: p.id || `pkg-${Date.now()}-${idx}`,
        label: (p.label || `${p.quantity} doces`).trim(),
        quantity: Math.max(10, Math.round(Number(p.quantity) || 120)),
        price: Math.max(0, Math.round((Number(p.price) || 0) * 100) / 100),
        badge: p.badge?.trim() || undefined,
      }))
      .filter((p) => p.quantity > 0);

    onUpdateSettings({
      partnerPortal: {
        ...portalConfig,
        unitPricePerSweet: Math.round(nextUnitPrice * 100) / 100,
        packages: cleanedPackages.length > 0 ? cleanedPackages : portalConfig.packages,
        flavorUnitPrices: nextFlavorPrices,
      },
    });
    onShowToast(toastMessage);
  };

  const handleSaveCurrentConfig = () => {
    const flavorNumMap: Record<string, number> = {};
    for (const [k, raw] of Object.entries(flavorPricesDraft)) {
      const parsed = parseFloat(raw.replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) {
        flavorNumMap[k] = Math.round(parsed * 100) / 100;
      }
    }
    persistPartnerChanges(
      packagesDraft,
      parsedUnitPrice,
      flavorNumMap,
      'Pacotes e preços do parceiro salvos e atualizados no Portal Mobile!'
    );
  };

  const handleApplySimulatedRaise = () => {
    const mult = 1 + simPercent / 100;
    const raisedPackages = packagesDraft.map((p) => ({
      ...p,
      price: Math.round(p.price * mult * 100) / 100,
    }));
    const raisedUnit = Math.round(parsedUnitPrice * mult * 100) / 100;
    const raisedFlavorMap: Record<string, number> = {};
    const raisedFlavorDraft: Record<string, string> = {};

    for (const [k, raw] of Object.entries(flavorPricesDraft)) {
      const parsed = parseFloat(raw.replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) {
        const nextVal = Math.round(parsed * mult * 100) / 100;
        raisedFlavorMap[k] = nextVal;
        raisedFlavorDraft[k] = nextVal.toFixed(2);
      }
    }

    setPackagesDraft(raisedPackages);
    setUnitPriceDraft(raisedUnit.toFixed(2));
    setFlavorPricesDraft(raisedFlavorDraft);
    setSimPercent(0);
    setConfirmApplyRaise(false);

    persistPartnerChanges(
      raisedPackages,
      raisedUnit,
      raisedFlavorMap,
      `Reajuste de ${simPercent > 0 ? '+' : ''}${simPercent}% aplicado aos pacotes do parceiro!`
    );
  };

  return (
    <div className="space-y-5 apple-panel-enter">
      {/* ==================== 1. HERO: SIMULADOR DE REAJUSTE ==================== */}
      <div className="apple-hero-espresso rounded-[26px] p-5 sm:p-6 text-[#FAF7F2] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#DDA96D]">
              Rentabilidade & Reajuste · {portalConfig.partnerName}
            </span>
            <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-white">
              Simulador de Pacotes e Aumento do Parceiro
            </h2>
            <p className="text-xs text-[#D8C4B2] max-w-2xl">
              Compare o custo real das suas receitas com os preços praticados para o parceiro e simule um reajuste antes de aplicar no Portal Mobile.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveCurrentConfig}
              className="px-4 py-2 rounded-full bg-white/12 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Save className="w-3.5 h-3.5 text-[#DDA96D]" />
              <span>Salvar preços atuais</span>
            </button>
            {simPercent !== 0 && (
              <button
                type="button"
                onClick={() => setConfirmApplyRaise(true)}
                className="px-4 py-2 rounded-full bg-[#C69255] hover:bg-[#DDA96D] text-[#1C0D06] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-md"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>
                  Aplicar {simPercent > 0 ? `+${simPercent}%` : `${simPercent}%`} no Portal
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Controles do Simulador */}
        <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/[0.1] space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#D8C4B2] mr-1">Simular aumento:</span>
              {[0, 5, 10, 15, 20, 25].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setSimPercent(pct)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold tabular-nums transition-all cursor-pointer ${
                    simPercent === pct
                      ? 'bg-[#DDA96D] text-[#1C0D06]'
                      : 'bg-white/[0.08] text-[#FAF7F2] hover:bg-white/[0.16]'
                  }`}
                >
                  {pct === 0 ? 'Atual (0%)' : `+${pct}%`}
                </button>
              ))}
              <div className="flex items-center gap-1 bg-white/[0.08] rounded-full px-2.5 py-1 border border-white/15">
                <input
                  type="number"
                  step="1"
                  min="-30"
                  max="200"
                  value={simPercent}
                  onChange={(e) => setSimPercent(parseFloat(e.target.value) || 0)}
                  className="w-12 bg-transparent text-xs font-bold text-white text-center outline-hidden tabular-nums"
                  aria-label="Percentual personalizado de aumento"
                />
                <span className="text-[11px] text-[#DDA96D] font-bold">%</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[#D8C4B2]">Preço/un alvo:</span>
              {[1.35, 1.4, 1.45, 1.5].map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => handleSetTargetUnitPrice(u)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-white font-semibold tabular-nums cursor-pointer transition-colors"
                >
                  {formatCurrency(u)}
                </button>
              ))}
              <span className="text-[#D8C4B2] ml-1">Margem:</span>
              {[50, 55, 60].map((target) => (
                <button
                  key={target}
                  type="button"
                  onClick={() => handleSetTargetMargin(target)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-[#DDA96D] font-semibold cursor-pointer transition-colors"
                >
                  {target}%
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.08] text-[11px] text-[#D8C4B2]">
            <div className="flex items-center gap-2">
              <span>Média de festas do parceiro / mês:</span>
              <input
                type="number"
                min={1}
                max={100}
                value={estimatedMonthlyEvents}
                onChange={(e) =>
                  setEstimatedMonthlyEvents(Math.max(1, parseInt(e.target.value, 10) || 1))
                }
                className="w-14 px-2 py-0.5 rounded-lg bg-white/10 border border-white/15 text-white font-bold text-center tabular-nums"
              />
            </div>
            <div className="flex items-center gap-2">
              <span>Valor unitário avulso (Portal):</span>
              <div className="flex items-center gap-1 bg-white/10 border border-white/15 rounded-lg px-2 py-0.5">
                <span className="text-[#DDA96D]">R$</span>
                <input
                  type="text"
                  value={unitPriceDraft}
                  onChange={(e) => setUnitPriceDraft(e.target.value)}
                  className="w-14 bg-transparent text-white font-bold tabular-nums outline-hidden"
                />
                <span className="text-[10px] text-[#D8C4B2]">/un</span>
              </div>
            </div>
          </div>
        </div>

        {/* 4 KPIs Comparativos */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-white/[0.07] border border-white/[0.09] space-y-0.5">
            <span className="text-[10.5px] text-[#D8C4B2] block">
              Pacote {basePkgSummary.qty} un
            </span>
            <div className="text-base sm:text-lg font-bold text-white tabular-nums">
              {formatCurrency(basePkgSummary.simulatedPrice)}
            </div>
            <span className="text-[10.5px] text-[#DDA96D] tabular-nums block">
              {simPercent !== 0
                ? `Antes: ${formatCurrency(basePkgSummary.currentPrice)}`
                : `Custo real: ${formatCurrency(basePkgSummary.cost)}`}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-white/[0.07] border border-white/[0.09] space-y-0.5">
            <span className="text-[10.5px] text-[#D8C4B2] block">Lucro / Pacote</span>
            <div className="text-base sm:text-lg font-bold text-emerald-300 tabular-nums">
              {formatCurrency(basePkgSummary.simulatedProfit)}
            </div>
            <span className="text-[10.5px] text-[#D8C4B2] tabular-nums block">
              {simPercent !== 0
                ? `Atual: ${formatCurrency(basePkgSummary.currentProfit)}`
                : 'Lucro líquido de insumos'}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-white/[0.07] border border-white/[0.09] space-y-0.5">
            <span className="text-[10.5px] text-[#D8C4B2] block">Margem do Pacote</span>
            <div
              className={`text-base sm:text-lg font-bold tabular-nums ${
                basePkgSummary.simulatedMargin >= 55
                  ? 'text-emerald-300'
                  : basePkgSummary.simulatedMargin >= 40
                  ? 'text-amber-300'
                  : 'text-rose-300'
              }`}
            >
              {partnerMixMetrics.avgUnitCost > 0
                ? `${basePkgSummary.simulatedMargin.toFixed(1)}%`
                : '—'}
            </div>
            <span className="text-[10.5px] text-[#D8C4B2] tabular-nums block">
              {partnerMixMetrics.avgUnitCost > 0
                ? simPercent !== 0
                  ? `Atual: ${basePkgSummary.currentMargin.toFixed(1)}%`
                  : 'Baseado nas receitas'
                : 'Cadastre receitas'}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-white/[0.07] border border-white/[0.09] space-y-0.5">
            <span className="text-[10.5px] text-[#D8C4B2] block">Ganho Extra / Mês</span>
            <div className="text-base sm:text-lg font-bold text-[#DDA96D] tabular-nums">
              {basePkgSummary.extraPerMonth >= 0 ? '+' : ''}
              {formatCurrency(basePkgSummary.extraPerMonth)}
            </div>
            <span className="text-[10.5px] text-[#D8C4B2] tabular-nums block">
              {estimatedMonthlyEvents} festas/mês ({basePkgSummary.extraPerEvent >= 0 ? '+' : ''}
              {formatCurrency(basePkgSummary.extraPerEvent)}/festa)
            </span>
          </div>
        </div>
      </div>

      {/* ==================== 1.5 COMPOSIÇÃO REAL DO PACOTE BASE (120 DOCES) ==================== */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#241208]">
              Composição do Pacote Padrão ({compositionBreakdown.totalUnits} doces ·{' '}
              {formatCurrency(parsedUnitPrice)}/un)
            </h3>
            <p className="text-[11px] text-[#7A6353]">
              Sabores pré-estabelecidos inclusos no pacote base. Mostra o custo e lucro real de cada sabor dentro do pacote (usado no Portal e na baixa automática do Estoque).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setCompositionDraft(DEFAULT_PARTNER_PACKAGE_COMPOSITION.map((c) => ({ ...c })))
              }
              className="apple-pill-btn px-3 py-1.5 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              title="Restaurar: 30 Brigadeiro, 20 Ferrero, 25 Ninho c/ Nutella, 20 Oreo, 25 Beijinho"
            >
              <RotateCcw className="w-3 h-3 text-[#7A6353]" />
              <span>Padrão 120 un</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setCompositionDraft((prev) => [...prev, { flavorName: '', quantity: 20 }])
              }
              className="apple-pill-btn px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#9B6B36]" />
              <span>Sabor</span>
            </button>
            <button
              type="button"
              onClick={handleSaveComposition}
              className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-[#DDA96D]" />
              <span>Salvar composição</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-2">
          {compositionBreakdown.rows.map((row) => (
            <div
              key={`comp-row-${row.idx}`}
              className="p-3 rounded-2xl border border-[#2E1609]/[0.08] bg-[#FFFDFA] flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-xs"
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <input
                  type="text"
                  value={row.flavorName}
                  onChange={(e) =>
                    setCompositionDraft((prev) =>
                      prev.map((c, i) =>
                        i === row.idx ? { ...c, flavorName: e.target.value } : c
                      )
                    )
                  }
                  placeholder="Nome do sabor (ex: Brigadeiro)"
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-xl apple-input text-xs font-semibold text-[#241208]"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={1}
                    step={5}
                    value={row.quantity}
                    onChange={(e) =>
                      setCompositionDraft((prev) =>
                        prev.map((c, i) =>
                          i === row.idx
                            ? { ...c, quantity: Math.max(0, parseInt(e.target.value, 10) || 0) }
                            : c
                        )
                      )
                    }
                    className="w-16 px-2 py-1.5 rounded-xl apple-input text-xs font-bold text-center text-[#241208] tabular-nums"
                  />
                  <span className="text-[11px] text-[#7A6353]">un</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 tabular-nums text-[11px]">
                {row.recipe ? (
                  <>
                    <span className="text-[#6A5545]">
                      Custo:{' '}
                      <strong className="text-[#241208]">{formatCurrency(row.lineCost)}</strong>{' '}
                      <span className="text-[#9A8472]">({formatCurrency(row.unitCost)}/un)</span>
                    </span>
                    <span className="text-[#6A5545]">
                      Lucro:{' '}
                      <strong
                        className={
                          row.lineProfitCurrent >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }
                      >
                        {formatCurrency(
                          simPercent !== 0 ? row.lineProfitSim : row.lineProfitCurrent
                        )}
                      </strong>
                    </span>
                    {row.marginCurrent !== null && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          (simPercent !== 0 ? row.marginSim ?? 0 : row.marginCurrent) >= 55
                            ? 'bg-emerald-50 text-emerald-700'
                            : (simPercent !== 0 ? row.marginSim ?? 0 : row.marginCurrent) >= 40
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {(simPercent !== 0 ? row.marginSim ?? 0 : row.marginCurrent).toFixed(1)}%
                      </span>
                    )}
                  </>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-medium">
                    Sem receita cadastrada ainda
                  </span>
                )}

                {compositionDraft.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCompositionDraft((prev) => prev.filter((_, i) => i !== row.idx))
                    }
                    className="p-1.5 rounded-lg text-[#9A8472] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Remover sabor"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}

          {/* Totais da composição */}
          <div className="pt-2.5 mt-1 border-t border-[#2E1609]/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
            <span className="text-[#6A5545]">
              Total do pacote:{' '}
              <strong className="text-[#241208]">{compositionBreakdown.totalUnits} doces</strong>
              {compositionBreakdown.matchedUnits > 0 && (
                <>
                  {' · '}Custo mapeado:{' '}
                  <strong className="text-[#241208]">
                    {formatCurrency(compositionBreakdown.matchedCost)}
                  </strong>
                </>
              )}
            </span>
            <span className="font-semibold text-[#241208]">
              Valor em {formatCurrency(parsedUnitPrice * simMultiplier)}/un:{' '}
              <strong>
                {formatCurrency(
                  compositionBreakdown.totalUnits * parsedUnitPrice * simMultiplier
                )}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* ==================== 2. PACOTES PRÉ-ESTABELECIDOS EDITÁVEIS ==================== */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[#9B6B36]" />
            <div>
              <h3 className="text-sm font-semibold text-[#241208]">
                Pacotes Pré-estabelecidos do Parceiro (Editáveis)
              </h3>
              <p className="text-[11px] text-[#7A6353]">
                Estes são os pacotes que aparecem com 1 toque no Portal Mobile do parceiro. Edite nomes, quantidades ou valores quando quiser.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setPackagesDraft((prev) => [
                  ...prev,
                  {
                    id: `pkg-${Date.now()}`,
                    label: '150 doces',
                    quantity: 150,
                    price: Math.round(150 * parsedUnitPrice * 100) / 100,
                  },
                ])
              }
              className="apple-pill-btn px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#9B6B36]" />
              <span>Novo Pacote</span>
            </button>
            <button
              type="button"
              onClick={handleSaveCurrentConfig}
              className="px-4 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-[#DDA96D]" />
              <span>Salvar</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-2.5">
          {packagesDraft.map((pkg, idx) => {
            const estCost = partnerMixMetrics.avgUnitCost * pkg.quantity;
            const currentProfit = pkg.price - estCost;
            const currentMargin = pkg.price > 0 ? (currentProfit / pkg.price) * 100 : 0;
            const simPrice = Math.round(pkg.price * simMultiplier * 100) / 100;
            const simProfit = simPrice - estCost;
            const simMargin = simPrice > 0 ? (simProfit / simPrice) * 100 : 0;

            return (
              <div
                key={pkg.id}
                className="p-3.5 rounded-2xl border border-[#2E1609]/[0.08] bg-[#FFFDFA] space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
                  <div className="sm:col-span-4">
                    <label className="block text-[10.5px] font-semibold text-[#7A6353] mb-1">
                      Nome do pacote
                    </label>
                    <input
                      type="text"
                      value={pkg.label}
                      onChange={(e) =>
                        setPackagesDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl apple-input text-xs font-semibold text-[#241208]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10.5px] font-semibold text-[#7A6353] mb-1">
                      Qtd (doces)
                    </label>
                    <input
                      type="number"
                      min={10}
                      step={10}
                      value={pkg.quantity}
                      onChange={(e) =>
                        setPackagesDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, quantity: Math.max(10, parseInt(e.target.value, 10) || 10) }
                              : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl apple-input text-xs font-bold text-[#241208] tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[10.5px] font-semibold text-[#7A6353] mb-1">
                      Preço atual (R$)
                    </label>
                    <input
                      type="number"
                      step="0.10"
                      min={0}
                      value={pkg.price}
                      onChange={(e) =>
                        setPackagesDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, price: Math.max(0, parseFloat(e.target.value) || 0) }
                              : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl apple-input text-xs font-bold text-[#241208] tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[10.5px] font-semibold text-[#7A6353] mb-1">
                      Selo (opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Mais pedido"
                      value={pkg.badge || ''}
                      onChange={(e) =>
                        setPackagesDraft((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, badge: e.target.value } : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl apple-input text-xs text-[#241208]"
                    />
                  </div>

                  <div className="sm:col-span-1 flex justify-end">
                    {packagesDraft.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPackagesDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-2 rounded-xl text-[#9A8472] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Remover pacote"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Barra de rentabilidade do pacote */}
                <div className="pt-2 border-t border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-3 text-[#6A5545]">
                    <span>
                      Unitário:{' '}
                      <strong className="text-[#241208]">
                        {formatCurrency(pkg.quantity > 0 ? pkg.price / pkg.quantity : 0)}/un
                      </strong>
                    </span>
                    {partnerMixMetrics.avgUnitCost > 0 && (
                      <>
                        <span>
                          Custo estimado:{' '}
                          <strong className="text-[#241208]">{formatCurrency(estCost)}</strong>
                        </span>
                        <span>
                          Lucro atual:{' '}
                          <strong
                            className={currentProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}
                          >
                            {formatCurrency(currentProfit)} ({currentMargin.toFixed(1)}%)
                          </strong>
                        </span>
                      </>
                    )}
                  </div>

                  {simPercent !== 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#E5CFAF] text-[#8A5A2B] font-semibold">
                      Simulado ({simPercent > 0 ? `+${simPercent}%` : `${simPercent}%`}):{' '}
                      <strong>{formatCurrency(simPrice)}</strong>
                      {partnerMixMetrics.avgUnitCost > 0
                        ? ` · Margem ${simMargin.toFixed(1)}%`
                        : ''}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ==================== 3. MARGEM POR SABOR NO PREÇO DO PARCEIRO ==================== */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#9B6B36]" />
            <div>
              <h3 className="text-sm font-semibold text-[#241208]">
                Margem de Lucro por Sabor (Tabela do Parceiro)
              </h3>
              <p className="text-[11px] text-[#7A6353]">
                Veja quanto cada sabor lucra no preço do parceiro — e defina preço específico por sabor caso algum custe mais caro.
              </p>
            </div>
          </div>
          {partnerMixMetrics.missingNames.length > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-semibold inline-flex items-center gap-1 self-start sm:self-auto">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>{partnerMixMetrics.missingNames.length} sabor(es) do pacote ainda sem receita</span>
            </span>
          )}
        </div>

        {flavorRows.length === 0 ? (
          <div className="p-10 text-center space-y-2 text-xs text-[#8E7765]">
            <p className="font-semibold text-[#241208]">Nenhuma receita de doce cadastrada ainda</p>
            <p>
              Cadastre os ingredientes e embalagens dos seus sabores na aba <strong>Receitas</strong> para enxergar a margem exata de cada sabor nos pacotes do parceiro.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF7F2]/70 border-b border-[#2E1609]/[0.06] text-[#7A6353] text-[11px] uppercase tracking-[0.05em] font-semibold">
                  <th className="px-4 py-3">Sabor</th>
                  <th className="px-4 py-3 text-right">Custo / un</th>
                  <th className="px-4 py-3 text-right">Preço Parceiro / un</th>
                  <th className="px-4 py-3 text-right">Lucro (120 un)</th>
                  <th className="px-4 py-3 text-right">Margem Atual</th>
                  {simPercent !== 0 && (
                    <th className="px-4 py-3 text-right">
                      Com {simPercent > 0 ? `+${simPercent}%` : `${simPercent}%`}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E1609]/[0.06]">
                {flavorRows.map((row) => (
                  <tr key={row.recipe.id} className="hover:bg-[#FAF7F2]/60 transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#241208]">{row.recipe.name}</div>
                      <span className="text-[10.5px] text-[#8E7765]">
                        {getCategoryShort(row.recipe.category)} · Venda direta:{' '}
                        {formatCurrency(row.recipe.sellingPricePerUnit)}/un
                      </span>
                    </td>

                    <td className="px-4 py-3 text-right font-mono text-[#5E4A3B] tabular-nums">
                      {formatCurrency(row.unitCost)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <span className="text-[10.5px] text-[#8E7765]">R$</span>
                        <input
                          type="text"
                          placeholder={parsedUnitPrice.toFixed(2)}
                          value={flavorPricesDraft[row.recipe.id] ?? ''}
                          onChange={(e) =>
                            setFlavorPricesDraft((prev) => ({
                              ...prev,
                              [row.recipe.id]: e.target.value,
                            }))
                          }
                          className={`w-18 px-2 py-1 rounded-lg border text-right text-xs font-semibold tabular-nums focus:outline-hidden focus:border-[#241208] ${
                            row.hasCustomPrice
                              ? 'border-[#C69255] bg-[#FAF2E6] text-[#241208]'
                              : 'border-[#2E1609]/[0.12] bg-white text-[#5E4A3B]'
                          }`}
                        />
                        {row.hasCustomPrice && (
                          <button
                            type="button"
                            onClick={() =>
                              setFlavorPricesDraft((prev) => {
                                const next = { ...prev };
                                delete next[row.recipe.id];
                                return next;
                              })
                            }
                            title="Voltar ao preço padrão do parceiro"
                            className="p-1 rounded-md text-[#9A8472] hover:text-[#241208] cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right tabular-nums">
                      <span
                        className={`font-semibold ${
                          row.profit120Current >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatCurrency(row.profit120Current)}
                      </span>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums ${
                          row.currentMargin >= 55
                            ? 'bg-emerald-50 text-emerald-700'
                            : row.currentMargin >= 40
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {row.currentMargin.toFixed(1)}%
                      </span>
                    </td>

                    {simPercent !== 0 && (
                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="font-semibold text-[#241208]">
                          {formatCurrency(row.simulatedPartnerUnit)}/un
                        </div>
                        <span
                          className={`text-[10.5px] font-bold ${
                            row.simulatedMargin >= 55
                              ? 'text-emerald-700'
                              : row.simulatedMargin >= 40
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          Margem {row.simulatedMargin.toFixed(1)}%
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmApplyRaise}
        variant="primary"
        title={`Aplicar reajuste de ${simPercent > 0 ? `+${simPercent}%` : `${simPercent}%`} aos pacotes?`}
        description={`Todos os pacotes pré-estabelecidos e o preço unitário do parceiro serão atualizados imediatamente no Portal Mobile (ex: pacote ${basePkgSummary.qty} un vai de ${formatCurrency(
          basePkgSummary.currentPrice
        )} para ${formatCurrency(basePkgSummary.simulatedPrice)}).`}
        confirmLabel="Aplicar novo preço"
        onConfirm={handleApplySimulatedRaise}
        onCancel={() => setConfirmApplyRaise(false)}
      />
    </div>
  );
}
