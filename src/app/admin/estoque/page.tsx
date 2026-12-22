'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import {
  Ingredient,
  PartnerPackageCompositionItem,
  ShoppingListCategory,
  StockMovement,
  StockMovementType,
  WasteReason,
} from '@/types';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import {
  DEFAULT_PARTNER_PACKAGE_COMPOSITION,
  MOVEMENT_TYPE_LABELS,
  WASTE_REASON_LABELS,
  calculateIngredientsForSingleRecipe,
  findMatchingRecipe,
} from '@/lib/stock-engine';
import ConfirmDialog from '@/components/ConfirmDialog';
import { RollingCurrency, SlidingTabs } from '@/components/ui/MotionPrimitives';
import AppleSelect from '@/components/ui/AppleSelect';
import ShoppingListPanel from '@/components/admin/ShoppingListPanel';
import {
  SHOPPING_CATEGORY_LABELS,
  STARTER_CONFEITARIA_ITEMS,
  inferShoppingCategory,
  normalizeItemName,
  resolveIngredientCategory,
} from '@/lib/starter-ingredients';
import {
  Plus,
  Minus,
  Pencil,
  Trash2,
  AlertTriangle,
  X,
  Search,
  CheckCircle2,
  Flame,
  ClipboardCheck,
  History,
  Boxes,
  Undo2,
  Check,
  ChevronDown,
  ChevronUp,
  Package,
  ArrowUpRight,
  ShoppingCart,
  ListChecks,
} from 'lucide-react';

type EstoqueTab = 'ingredients' | 'shopping' | 'inventory' | 'waste' | 'movements';

export default function AdminEstoquePage() {
  const {
    ingredients,
    recipes,
    customOptions,
    settings,
    updateSettings,
    stockMovements,
    inventorySessions,
    shoppingList,
    addIngredient,
    addIngredientsBatch,
    updateIngredient,
    deleteIngredient,
    adjustStock,
    registerStockWaste,
    revertStockMovement,
    applyInventoryCount,
    addShoppingItem,
    addShoppingItemsBatch,
    toggleShoppingItem,
    deleteShoppingItem,
    clearCheckedShoppingItems,
  } = useStore();

  const [activeTab, setActiveTab] = useState<EstoqueTab>('ingredients');
  const [search, setSearch] = useState('');

  // Modal Criar / Editar Insumo
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<'g' | 'kg' | 'ml' | 'l' | 'un'>('g');
  const [ingredientCategory, setIngredientCategory] = useState<ShoppingListCategory>('ingredient');
  const [packageQuantity, setPackageQuantity] = useState('1000');
  const [packageCost, setPackageCost] = useState('10.00');
  const [currentStock, setCurrentStock] = useState('2000');
  const [minStockAlert, setMinStockAlert] = useState('1000');

  // Modal Ajuste Rápido (Entrada / Baixa)
  const [adjustingItem, setAdjustingItem] = useState<{ item: Ingredient; isAdding: boolean } | null>(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  // Modal Desperdício / Perda
  const [isWasteModalOpen, setIsWasteModalOpen] = useState(false);
  const [wasteMode, setWasteMode] = useState<'ingredient' | 'recipe'>('ingredient');
  const [wasteIngredientId, setWasteIngredientId] = useState('');
  const [wasteRecipeId, setWasteRecipeId] = useState('');
  const [wasteQty, setWasteQty] = useState('');
  const [wasteReason, setWasteReason] = useState<WasteReason>('burned');
  const [wasteNotes, setWasteNotes] = useState('');

  // Estado da Conferência de Inventário (Balanço Físico)
  const [inventorySearch, setInventorySearch] = useState('');
  const [countedDrafts, setCountedDrafts] = useState<Record<string, string>>({});
  const [inventoryNotes, setInventoryNotes] = useState('');
  const [expandedInventoryId, setExpandedInventoryId] = useState<string | null>(null);
  const [confirmFinishInventory, setConfirmFinishInventory] = useState(false);

  // Filtro da aba Movimentações
  const [movementFilter, setMovementFilter] = useState<'all' | StockMovementType>('all');
  const [movementSearch, setMovementSearch] = useState('');

  // Modal Cadastro Rápido (14 itens sugeridos com preço e qtd em aberto)
  const [isStarterModalOpen, setIsStarterModalOpen] = useState(false);
  const [starterSelection, setStarterSelection] = useState<Record<string, boolean>>({});

  // Modal Composição Padrão do Pacote Parceiro (120 un)
  const [isPartnerCompModalOpen, setIsPartnerCompModalOpen] = useState(false);
  const [partnerCompDraft, setPartnerCompDraft] = useState<PartnerPackageCompositionItem[]>([]);

  // Dialogs Cupertino & Toast
  const [pendingDeleteIngredient, setPendingDeleteIngredient] = useState<Ingredient | null>(null);
  const [pendingRevertMovement, setPendingRevertMovement] = useState<StockMovement | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3800);
  };

  // ==================== INSUMOS ====================
  const openNewModal = () => {
    setEditingIngredient(null);
    setName('');
    setUnit('g');
    setIngredientCategory('ingredient');
    setPackageQuantity('1000');
    setPackageCost('');
    setCurrentStock('');
    setMinStockAlert('');
    setIsModalOpen(true);
  };

  const openEditModal = (ing: Ingredient) => {
    setEditingIngredient(ing);
    setName(ing.name);
    setUnit(ing.unit);
    setIngredientCategory(resolveIngredientCategory(ing));
    setPackageQuantity(ing.packageQuantity.toString());
    setPackageCost(ing.packageCost > 0 ? ing.packageCost.toString() : '');
    setCurrentStock(ing.currentStock > 0 ? ing.currentStock.toString() : '');
    setMinStockAlert(ing.minStockAlert > 0 ? ing.minStockAlert.toString() : '');
    setIsModalOpen(true);
  };

  const handleSaveIngredient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const pkgQty = parseFloat(packageQuantity) || 1;
    const pkgCost = parseFloat(packageCost.replace(',', '.')) || 0;
    const currStock = parseFloat(currentStock) || 0;
    const minAlert = parseFloat(minStockAlert) || 0;

    if (editingIngredient) {
      updateIngredient(editingIngredient.id, {
        name: name.trim(),
        unit,
        category: ingredientCategory,
        packageQuantity: pkgQty,
        packageCost: pkgCost,
        currentStock: currStock,
        minStockAlert: minAlert,
      });
      showToast(`Insumo "${name.trim()}" atualizado!`);
    } else {
      addIngredient({
        name: name.trim(),
        unit,
        category: ingredientCategory,
        packageQuantity: pkgQty,
        packageCost: pkgCost,
        currentStock: currStock,
        minStockAlert: minAlert,
      });
      showToast(`Insumo "${name.trim()}" cadastrado no estoque!`);
    }

    setIsModalOpen(false);
  };

  const handleQuickAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingItem || !adjustQty) return;

    const qty = parseFloat(adjustQty.replace(',', '.')) || 0;
    if (qty <= 0) return;
    const delta = adjustingItem.isAdding ? qty : -qty;

    adjustStock(
      adjustingItem.item.id,
      delta,
      adjustReason || (adjustingItem.isAdding ? 'Compra de Reposição' : 'Consumo / Ajuste')
    );

    showToast(
      adjustingItem.isAdding
        ? `Entrada de +${qty} ${adjustingItem.item.unit} em "${adjustingItem.item.name}".`
        : `Baixa de -${qty} ${adjustingItem.item.unit} em "${adjustingItem.item.name}".`
    );

    setAdjustingItem(null);
    setAdjustQty('');
    setAdjustReason('');
  };

  const filtered = useMemo(
    () => ingredients.filter((i) => i.name.toLowerCase().includes(search.toLowerCase())),
    [ingredients, search]
  );

  const lowStockCount = useMemo(
    () =>
      ingredients.filter(
        (i) =>
          (i.minStockAlert > 0 && i.currentStock <= i.minStockAlert) ||
          (i.currentStock === 0 && i.packageCost > 0)
      ).length,
    [ingredients]
  );

  const openPriceCount = useMemo(
    () => ingredients.filter((i) => (Number(i.packageCost) || 0) <= 0).length,
    [ingredients]
  );

  const pendingShoppingCount = useMemo(
    () => shoppingList.filter((i) => !i.checked).length,
    [shoppingList]
  );

  const pendingShoppingIngredientIds = useMemo(
    () =>
      new Set(
        shoppingList
          .filter((i) => !i.checked && i.ingredientId)
          .map((i) => i.ingredientId as string)
      ),
    [shoppingList]
  );

  const pendingShoppingNormalizedNames = useMemo(
    () => new Set(shoppingList.filter((i) => !i.checked).map((i) => normalizeItemName(i.name))),
    [shoppingList]
  );

  const existingNormalizedIngredientNames = useMemo(
    () => new Set(ingredients.map((i) => normalizeItemName(i.name))),
    [ingredients]
  );

  const missingStarterItems = useMemo(
    () =>
      STARTER_CONFEITARIA_ITEMS.filter(
        (item) => !existingNormalizedIngredientNames.has(normalizeItemName(item.name))
      ),
    [existingNormalizedIngredientNames]
  );

  const isIngredientInShoppingList = (ing: Ingredient) =>
    pendingShoppingIngredientIds.has(ing.id) ||
    pendingShoppingNormalizedNames.has(normalizeItemName(ing.name));

  const handleQuickAddToShoppingList = (ing: Ingredient) => {
    if (isIngredientInShoppingList(ing)) {
      showToast(`"${ing.name}" já está na Lista de Compras.`);
      return;
    }
    addShoppingItem({
      name: ing.name,
      ingredientId: ing.id,
      quantityLabel: `1 pct (${ing.packageQuantity} ${ing.unit})`,
      category: inferShoppingCategory(ing.name),
      notes:
        ing.packageCost <= 0
          ? 'Anotar preço na compra'
          : `Saldo: ${ing.currentStock.toLocaleString('pt-BR')} ${ing.unit}`,
    });
    showToast(`"${ing.name}" enviado para a Lista de Compras!`);
  };

  const openStarterModal = () => {
    const initialMap: Record<string, boolean> = {};
    for (const item of STARTER_CONFEITARIA_ITEMS) {
      const alreadyExists = existingNormalizedIngredientNames.has(normalizeItemName(item.name));
      initialMap[item.name] = !alreadyExists;
    }
    setStarterSelection(initialMap);
    setIsStarterModalOpen(true);
  };

  const handleConfirmStarterBatch = (onlySelected: boolean) => {
    const chosen = onlySelected
      ? STARTER_CONFEITARIA_ITEMS.filter((item) => starterSelection[item.name])
      : missingStarterItems;

    const added = addIngredientsBatch(
      chosen.map(({ name: itemName, unit: itemUnit, category: itemCat, packageQuantity: pkgQ, packageCost: pkgC, currentStock: currS, minStockAlert: minA }) => ({
        name: itemName,
        unit: itemUnit,
        category: itemCat,
        packageQuantity: pkgQ,
        packageCost: pkgC,
        currentStock: currS,
        minStockAlert: minA,
      }))
    );

    setIsStarterModalOpen(false);
    if (added > 0) {
      showToast(
        `${added} item(ns) cadastrado(s) com preço e quantidade em aberto! Atualize quando fizer a próxima compra.`
      );
    } else {
      showToast('Todos os itens selecionados já estão cadastrados no estoque.');
    }
  };

  const totalInventoryValue = useMemo(
    () =>
      Math.round(
        ingredients.reduce(
          (sum, i) => sum + (Number(i.currentStock) || 0) * (Number(i.costPerUnit) || 0),
          0
        ) * 100
      ) / 100,
    [ingredients]
  );

  // ==================== DESPERDÍCIOS ====================
  const openWasteModal = (preselectedIngredientId?: string) => {
    setWasteMode('ingredient');
    setWasteIngredientId(preselectedIngredientId || ingredients[0]?.id || '');
    setWasteRecipeId(recipes[0]?.id || '');
    setWasteQty('');
    setWasteReason('burned');
    setWasteNotes('');
    setIsWasteModalOpen(true);
  };

  const selectedWasteIngredient = useMemo(
    () => ingredients.find((i) => i.id === wasteIngredientId),
    [ingredients, wasteIngredientId]
  );

  const selectedWasteRecipe = useMemo(
    () => recipes.find((r) => r.id === wasteRecipeId),
    [recipes, wasteRecipeId]
  );

  const wastePreview = useMemo(() => {
    const qtyNum = parseFloat(wasteQty.replace(',', '.')) || 0;
    if (qtyNum <= 0) return { cost: 0, lines: 0 };
    if (wasteMode === 'ingredient' && selectedWasteIngredient) {
      return {
        cost: Math.round(qtyNum * (Number(selectedWasteIngredient.costPerUnit) || 0) * 100) / 100,
        lines: 1,
      };
    }
    if (wasteMode === 'recipe' && selectedWasteRecipe) {
      const calc = calculateIngredientsForSingleRecipe(selectedWasteRecipe, qtyNum, ingredients);
      return { cost: calc.totalEstimatedCost, lines: calc.deductions.length };
    }
    return { cost: 0, lines: 0 };
  }, [wasteMode, wasteQty, selectedWasteIngredient, selectedWasteRecipe, ingredients]);

  const handleConfirmWaste = (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = parseFloat(wasteQty.replace(',', '.')) || 0;
    if (qtyNum <= 0) {
      showToast('Informe uma quantidade maior que zero.');
      return;
    }

    const res = registerStockWaste({
      mode: wasteMode,
      ingredientId: wasteMode === 'ingredient' ? wasteIngredientId : undefined,
      recipeId: wasteMode === 'recipe' ? wasteRecipeId : undefined,
      quantity: qtyNum,
      wasteReason,
      notes: wasteNotes.trim() || undefined,
    });

    if (res.affectedIngredientsCount === 0) {
      showToast('Não foi possível registrar: verifique se a receita possui ingredientes cadastrados.');
      return;
    }

    setIsWasteModalOpen(false);
    showToast(
      `Desperdício registrado (${res.affectedIngredientsCount} insumo(s) · perda de ${formatCurrency(
        res.totalEstimatedCost
      )}).`
    );
  };

  const wasteMovements = useMemo(
    () => stockMovements.filter((m) => m.type === 'waste'),
    [stockMovements]
  );

  const wasteMonthStats = useMemo(() => {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const activeMonth = wasteMovements.filter((m) => !m.reverted && m.date.startsWith(ym));
    const totalCost = Math.round(activeMonth.reduce((s, m) => s + (Number(m.estimatedCost) || 0), 0) * 100) / 100;
    const byReason = new Map<WasteReason, number>();
    for (const m of activeMonth) {
      const r = m.wasteReason || 'other';
      byReason.set(r, (byReason.get(r) || 0) + (Number(m.estimatedCost) || 0));
    }
    let topReason: WasteReason | null = null;
    let topVal = -1;
    for (const [r, val] of byReason.entries()) {
      if (val > topVal) {
        topVal = val;
        topReason = r;
      }
    }
    return {
      totalCost,
      count: activeMonth.length,
      topReasonLabel: topReason ? WASTE_REASON_LABELS[topReason] : 'Sem perdas no mês',
    };
  }, [wasteMovements]);

  // ==================== INVENTÁRIO ====================
  const inventoryFilteredIngredients = useMemo(
    () =>
      ingredients.filter((i) =>
        i.name.toLowerCase().includes(inventorySearch.trim().toLowerCase())
      ),
    [ingredients, inventorySearch]
  );

  const inventorySummary = useMemo(() => {
    const countedMap: Record<string, number> = {};
    let countedCount = 0;
    let divergentCount = 0;
    let netCostImpact = 0;

    for (const ing of ingredients) {
      const raw = countedDrafts[ing.id];
      if (raw === undefined || raw.trim() === '') continue;
      const parsed = parseFloat(raw.replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed < 0) continue;
      countedMap[ing.id] = Math.round(parsed * 100) / 100;
      countedCount += 1;
      const delta = Math.round((countedMap[ing.id] - ing.currentStock) * 100) / 100;
      if (Math.abs(delta) >= 0.01) {
        divergentCount += 1;
        netCostImpact = Math.round((netCostImpact + delta * (Number(ing.costPerUnit) || 0)) * 100) / 100;
      }
    }

    return { countedMap, countedCount, divergentCount, netCostImpact };
  }, [ingredients, countedDrafts]);

  const handleMarkAllInventoryMatch = () => {
    const next: Record<string, string> = { ...countedDrafts };
    for (const ing of inventoryFilteredIngredients) {
      if (next[ing.id] === undefined || next[ing.id].trim() === '') {
        next[ing.id] = String(ing.currentStock);
      }
    }
    setCountedDrafts(next);
  };

  const handleFinalizeInventory = () => {
    const session = applyInventoryCount(inventorySummary.countedMap, inventoryNotes);
    setConfirmFinishInventory(false);
    if (!session) return;
    setCountedDrafts({});
    setInventoryNotes('');
    setExpandedInventoryId(session.id);
    showToast(
      session.divergentItemsCount > 0
        ? `Inventário salvo! ${session.divergentItemsCount} ajuste(s) aplicado(s) no Estoque.`
        : `Inventário salvo! Todos os ${session.totalItemsCounted} itens conferem 100%.`
    );
  };

  // ==================== MOVIMENTAÇÕES ====================
  const filteredMovements = useMemo(() => {
    const q = movementSearch.trim().toLowerCase();
    return stockMovements.filter((m) => {
      if (movementFilter !== 'all' && m.type !== movementFilter) return false;
      if (q) {
        const hay = `${m.ingredientName} ${m.reason} ${m.relatedOrderNumber || ''} ${
          m.relatedProductName || ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [stockMovements, movementFilter, movementSearch]);

  // ==================== COMPOSIÇÃO PACOTE PARCEIRO (120 UN) ====================
  const activePartnerComp = useMemo(
    () =>
      settings.partnerPackageComposition && settings.partnerPackageComposition.length > 0
        ? settings.partnerPackageComposition
        : DEFAULT_PARTNER_PACKAGE_COMPOSITION,
    [settings.partnerPackageComposition]
  );

  const openPartnerCompModal = () => {
    setPartnerCompDraft(activePartnerComp.map((c) => ({ ...c })));
    setIsPartnerCompModalOpen(true);
  };

  const handleSavePartnerComp = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = partnerCompDraft
      .map((c) => ({
        flavorName: c.flavorName.trim(),
        quantity: Math.max(0, Math.round(Number(c.quantity) || 0)),
      }))
      .filter((c) => c.flavorName && c.quantity > 0);
    if (cleaned.length === 0) {
      showToast('Adicione pelo menos um sabor na composição.');
      return;
    }
    updateSettings({ partnerPackageComposition: cleaned });
    setIsPartnerCompModalOpen(false);
    showToast('Composição do pacote do parceiro atualizada e sincronizada!');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Estoque & Insumos
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Saldo em tempo real, baixa automática por receita, desperdícios e conferência de inventário.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openPartnerCompModal}
            className="apple-pill-btn px-3.5 py-2.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Package className="w-3.5 h-3.5 text-[#9B6B36]" />
            <span>Pacote Parceiro ({activePartnerComp.reduce((s, c) => s + c.quantity, 0)})</span>
          </button>

          <button
            type="button"
            onClick={() => openWasteModal()}
            className="apple-pill-btn px-3.5 py-2.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5 text-rose-600" />
            <span>Registrar Perda</span>
          </button>

          <button
            type="button"
            onClick={openNewModal}
            className="px-4.5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>Novo Insumo</span>
          </button>
        </div>
      </div>

      {/* Resumo compacto + Abas Cupertino (pílula deslizante) */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="overflow-x-auto no-scrollbar max-w-full">
          <SlidingTabs
            idPrefix="estoque-tabs"
            variant="espresso"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { id: 'ingredients', label: `Insumos (${ingredients.length})`, icon: Boxes },
              {
                id: 'shopping',
                label:
                  pendingShoppingCount > 0
                    ? `Lista de Compras (${pendingShoppingCount})`
                    : 'Lista de Compras',
                icon: ShoppingCart,
              },
              { id: 'inventory', label: 'Inventário', icon: ClipboardCheck },
              { id: 'waste', label: `Desperdícios (${wasteMonthStats.count})`, icon: Flame },
              { id: 'movements', label: 'Movimentações', icon: History },
            ]}
          />
        </div>

        <div className="flex items-center gap-3 text-xs text-[#6A5545] tabular-nums">
          <span>
            Valor em estoque:{' '}
            <strong className="text-[#241208]">
              <RollingCurrency value={totalInventoryValue} />
            </strong>
          </span>
          {lowStockCount > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200/80 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-amber-600" />
              {lowStockCount} baixo(s)
            </span>
          )}
          {openPriceCount > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#8A5A2B] text-[11px] font-semibold">
              {openPriceCount} preço em aberto
            </span>
          )}
        </div>
      </div>

      {/* ======================= ABA 1: INSUMOS ======================= */}
      {activeTab === 'ingredients' && (
        <div key="tab-ingredients" className="space-y-4 apple-panel-enter">
          {/* Card de Cadastro Rápido dos 14 itens sugeridos (preço e qtd em aberto) */}
          {missingStarterItems.length > 0 && (
            <div className="p-4 sm:p-5 rounded-[22px] bg-[#FAF4EC] border border-[#E5CFAF] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-[#241208] text-[#DDA96D] flex items-center justify-center shrink-0 mt-0.5">
                  <ListChecks className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-semibold text-[#241208]">
                    Cadastro rápido de insumos & descartáveis ({missingStarterItems.length} pendente{missingStarterItems.length > 1 ? 's' : ''})
                  </div>
                  <p className="text-[11px] text-[#6E5643] mt-0.5 leading-relaxed">
                    Sua lista (coco ralado, granulado, paçoca, amendoim, corante, açúcar, forminhas, caixas, luvas, toucas, papel-filme e alumínio) pronta para entrar com <strong>preço e quantidade em aberto</strong>. Quando comprar, é só atualizar ou lançar a notinha no Financeiro.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={openStarterModal}
                  className="apple-pill-btn px-3.5 py-2 text-xs font-semibold cursor-pointer"
                >
                  Revisar lista
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmStarterBatch(false)}
                  className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                >
                  <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                  <span>Cadastrar todos ({missingStarterItems.length})</span>
                </button>
              </div>
            </div>
          )}

          <div className="relative w-full max-w-[280px] focus-within:max-w-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]">
            <Search className="w-4 h-4 text-[#9A8472] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar ingrediente ou embalagem..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-full apple-input text-xs sm:text-sm text-[#241208] placeholder:text-[#A38E7C]"
            />
          </div>

          {/* Cards Responsivos no Mobile */}
          <div className="md:hidden space-y-2.5">
            {filtered.length === 0 ? (
              <div className="apple-card rounded-[22px] p-8 text-center text-xs text-[#8E7765]">
                Nenhum insumo encontrado.
              </div>
            ) : (
              filtered.map((item) => {
                const isOpenPrice = (Number(item.packageCost) || 0) <= 0;
                const isLow =
                  !isOpenPrice &&
                  ((item.minStockAlert > 0 && item.currentStock <= item.minStockAlert) ||
                    item.currentStock === 0);
                const inShoppingList = isIngredientInShoppingList(item);
                return (
                  <div
                    key={`mob-${item.id}`}
                    className="apple-card rounded-[22px] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#241208] truncate">{item.name}</div>
                        <span className="text-[11px] text-[#8E7765] tabular-nums block mt-0.5">
                          {isOpenPrice
                            ? `Pct ${item.packageQuantity} ${item.unit} · Preço em aberto (definir na compra)`
                            : `Pct ${item.packageQuantity} ${item.unit} · ${formatCurrency(item.packageCost)} (${formatCurrency(item.costPerUnit)}/${item.unit})`}
                        </span>
                      </div>
                      {isOpenPrice ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#FAF2E6] text-[#8A5A2B] border border-[#EED9BD] shrink-0">
                          Em aberto
                        </span>
                      ) : isLow ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 inline-flex items-center gap-1 shrink-0">
                          <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                          Baixo
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 shrink-0">
                          Regular
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2E1609]/[0.06]">
                      <div className="tabular-nums">
                        <span className="text-[10px] uppercase tracking-[0.06em] text-[#9A8472] block">
                          Estoque atual (mín. {item.minStockAlert} {item.unit})
                        </span>
                        <span className="text-base font-semibold text-[#241208]">
                          {item.currentStock.toLocaleString('pt-BR')} {item.unit}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleQuickAddToShoppingList(item)}
                          className={`p-2 rounded-full border cursor-pointer transition-colors ${
                            inShoppingList
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#7A5A43] border-[#2E1609]/[0.08]'
                          }`}
                          aria-label="Adicionar à lista de compras"
                          title={inShoppingList ? 'Já está na lista de compras' : 'Enviar para lista de compras'}
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setAdjustingItem({ item, isAdding: true })}
                          className="px-2.5 py-1.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Entrada</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAdjustingItem({ item, isAdding: false })}
                          className="px-2.5 py-1.5 rounded-full bg-[#FAF2E6] hover:bg-[#EFE1CE] text-[#8A5A2B] font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                          <span>Baixa</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openWasteModal(item.id)}
                          className="p-2 rounded-full bg-rose-50/80 hover:bg-rose-100 text-rose-700 border border-rose-200/70 cursor-pointer"
                          aria-label="Registrar perda"
                          title="Registrar desperdício / perda"
                        >
                          <Flame className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="p-2 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#241208] border border-[#2E1609]/[0.08] cursor-pointer"
                          aria-label="Editar insumo"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteIngredient(item)}
                          className="p-2 rounded-full bg-[#FAF7F2] hover:bg-rose-50 text-[#8E7765] hover:text-rose-600 border border-[#2E1609]/[0.08] cursor-pointer"
                          aria-label="Excluir insumo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Table Desktop */}
          <div className="hidden md:block apple-card rounded-[24px] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] text-[#8E7765] text-[11px] uppercase tracking-[0.06em] font-semibold">
                    <th className="px-5 py-3.5 whitespace-nowrap">Insumo / Embalagem</th>
                    <th className="px-5 py-3.5 whitespace-nowrap">Embalagem</th>
                    <th className="px-5 py-3.5 whitespace-nowrap">Custo Unitário</th>
                    <th className="px-5 py-3.5 whitespace-nowrap">Estoque Atual</th>
                    <th className="px-5 py-3.5 whitespace-nowrap">Status</th>
                    <th className="px-5 py-3.5 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2E1609]/[0.06] text-[#5E4A3B]">
                  {filtered.map((item) => {
                    const isOpenPrice = (Number(item.packageCost) || 0) <= 0;
                    const isLow =
                      !isOpenPrice &&
                      ((item.minStockAlert > 0 && item.currentStock <= item.minStockAlert) ||
                        item.currentStock === 0);
                    const inShoppingList = isIngredientInShoppingList(item);

                    return (
                      <tr key={item.id} className="hover:bg-[#FAF7F2]/60 transition-colors">
                        <td className="px-5 py-4 font-semibold text-[#241208]">
                          <div className="text-[13px]">{item.name}</div>
                          <span className="text-[11px] text-[#9A8472] font-normal tabular-nums">
                            Mínimo: {item.minStockAlert} {item.unit}
                          </span>
                        </td>
                        <td className="px-5 py-4 tabular-nums">
                          {isOpenPrice ? (
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="text-left group cursor-pointer"
                            >
                              <div className="font-semibold text-[#9B6B36] group-hover:underline">
                                Preço em aberto
                              </div>
                              <span className="text-[11px] text-[#9A8472]">
                                Pct {item.packageQuantity} {item.unit}
                              </span>
                            </button>
                          ) : (
                            <>
                              <div className="font-medium text-[#241208]">{formatCurrency(item.packageCost)}</div>
                              <span className="text-[11px] text-[#9A8472]">
                                Pct {item.packageQuantity} {item.unit}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="px-5 py-4 font-mono font-medium text-[#241208] tabular-nums">
                          {isOpenPrice ? (
                            <span className="text-[11px] font-sans text-[#9A8472]">Definir na compra</span>
                          ) : (
                            `${formatCurrency(item.costPerUnit)} / ${item.unit}`
                          )}
                        </td>
                        <td className="px-5 py-4 tabular-nums">
                          <span className="text-sm font-semibold text-[#241208]">
                            {item.currentStock.toLocaleString('pt-BR')}
                          </span>{' '}
                          <span className="text-xs text-[#8E7765]">{item.unit}</span>
                        </td>
                        <td className="px-5 py-4 whitespace-nowrap">
                          {isOpenPrice ? (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-[#FAF2E6] text-[#8A5A2B] border border-[#EED9BD] whitespace-nowrap">
                              Em aberto
                            </span>
                          ) : isLow ? (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 inline-flex items-center gap-1 whitespace-nowrap">
                              <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                              Estoque Baixo
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 whitespace-nowrap">
                              Regular
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickAddToShoppingList(item)}
                              title={inShoppingList ? 'Já está na Lista de Compras' : 'Enviar para Lista de Compras'}
                              className={`p-1.5 rounded-full border cursor-pointer transition-colors ${
                                inShoppingList
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#7A5A43] border-[#2E1609]/[0.07]'
                              }`}
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setAdjustingItem({ item, isAdding: true })}
                              title="Dar entrada / Comprar reposição"
                              className="px-2.5 py-1.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-medium text-[11px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                            >
                              <Plus className="w-3 h-3 shrink-0" />
                              <span>Entrada</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setAdjustingItem({ item, isAdding: false })}
                              title="Dar baixa manual"
                              className="px-2.5 py-1.5 rounded-full bg-[#FAF2E6] hover:bg-[#EFE1CE] text-[#8A5A2B] font-medium text-[11px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                            >
                              <Minus className="w-3 h-3 shrink-0" />
                              <span>Baixa</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openWasteModal(item.id)}
                              title="Registrar desperdício / perda"
                              className="p-1.5 rounded-full bg-rose-50/80 hover:bg-rose-100 text-rose-700 border border-rose-200/60 cursor-pointer transition-colors"
                            >
                              <Flame className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="p-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#241208] border border-[#2E1609]/[0.07] cursor-pointer transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteIngredient(item)}
                              className="p-1.5 rounded-full bg-[#FAF7F2] hover:bg-rose-50 text-[#8E7765] hover:text-rose-600 border border-[#2E1609]/[0.07] cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================= ABA: LISTA DE COMPRAS (CHECKLIST) ======================= */}
      {activeTab === 'shopping' && (
        <div key="tab-shopping" className="space-y-5 apple-panel-enter">
          <ShoppingListPanel
            shoppingList={shoppingList}
            ingredients={ingredients}
            onAddItem={addShoppingItem}
            onAddBatch={addShoppingItemsBatch}
            onToggleItem={toggleShoppingItem}
            onDeleteItem={deleteShoppingItem}
            onClearChecked={clearCheckedShoppingItems}
            onShowToast={showToast}
          />
        </div>
      )}

      {/* ======================= ABA 2: DESPERDÍCIOS & PERDAS ======================= */}
      {activeTab === 'waste' && (
        <div key="tab-waste" className="space-y-5 apple-panel-enter">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="apple-card rounded-[22px] p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#8E7765]">
                Perdas no mês atual
              </span>
              <div className="text-2xl font-semibold text-rose-700 tabular-nums">
                {formatCurrency(wasteMonthStats.totalCost)}
              </div>
              <span className="text-[11px] text-[#7A6353] block">
                Calculado pelo custo unitário real dos insumos
              </span>
            </div>

            <div className="apple-card rounded-[22px] p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#8E7765]">
                Ocorrências no mês
              </span>
              <div className="text-2xl font-semibold text-[#241208] tabular-nums">
                {wasteMonthStats.count}
              </div>
              <span className="text-[11px] text-[#7A6353] block">
                Baixas por perda (não duplica saída no caixa)
              </span>
            </div>

            <div className="apple-card rounded-[22px] p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#8E7765]">
                Principal motivo
              </span>
              <div className="text-base font-semibold text-[#241208] pt-1 truncate">
                {wasteMonthStats.topReasonLabel}
              </div>
              <button
                type="button"
                onClick={() => openWasteModal()}
                className="text-[11px] font-semibold text-[#9B6B36] hover:underline cursor-pointer"
              >
                + Registrar novo desperdício
              </button>
            </div>
          </div>

          <div className="apple-card rounded-[24px] overflow-hidden">
            <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#241208]">
                Histórico de Desperdícios ({wasteMovements.length})
              </h2>
              <button
                type="button"
                onClick={() => openWasteModal()}
                className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Flame className="w-3.5 h-3.5 text-[#DDA96D]" />
                <span>Registrar Perda</span>
              </button>
            </div>

            {wasteMovements.length === 0 ? (
              <div className="p-10 text-center space-y-2 text-xs text-[#8E7765]">
                <Flame className="w-7 h-7 text-[#C69255]/60 mx-auto" />
                <p className="font-medium text-[#241208]">Nenhum desperdício registrado ainda.</p>
                <p>Quando algo queimar, vencer ou cair, registre aqui para manter o estoque real e acompanhar o custo das perdas.</p>
              </div>
            ) : (
              <div className="divide-y divide-[#2E1609]/[0.06]">
                {wasteMovements.map((mov) => (
                  <div
                    key={mov.id}
                    className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                      mov.reverted ? 'opacity-55 bg-[#FAF7F2]/50' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-[#241208]">{mov.ingredientName}</span>
                        <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200/70 text-rose-700 text-[10px] font-semibold tabular-nums">
                          {mov.deltaQuantity.toLocaleString('pt-BR')} {mov.unit}
                        </span>
                        {mov.wasteReason && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#8A5A2B] text-[10px] font-medium">
                            {WASTE_REASON_LABELS[mov.wasteReason]}
                          </span>
                        )}
                        {mov.reverted && (
                          <span className="px-2 py-0.5 rounded-full bg-stone-200 text-stone-700 text-[10px] font-semibold">
                            Estornado
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6E5949]">{mov.reason}</p>
                      <span className="text-[10.5px] text-[#9A8472] block">
                        {formatDateTime(mov.date)} · Saldo após: {mov.balanceAfter.toLocaleString('pt-BR')} {mov.unit}
                      </span>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span className="font-semibold text-rose-700 tabular-nums">
                        -{formatCurrency(mov.estimatedCost)}
                      </span>
                      {!mov.reverted && (
                        <button
                          type="button"
                          onClick={() => setPendingRevertMovement(mov)}
                          className="apple-pill-btn px-3 py-1 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          title="Desfazer perda e devolver ao estoque"
                        >
                          <Undo2 className="w-3 h-3 text-[#9B6B36]" />
                          <span>Estornar</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================= ABA 3: INVENTÁRIO (CONFERÊNCIA FÍSICA) ======================= */}
      {activeTab === 'inventory' && (
        <div key="tab-inventory" className="space-y-5 apple-panel-enter">
          {/* Painel de Conferência Ativa */}
          <div className="apple-card rounded-[24px] overflow-hidden">
            <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#241208]">
                  Conferência Física (Balanço de Estoque)
                </h2>
                <p className="text-[11px] text-[#7A6353]">
                  Digite a quantidade real na prateleira ou clique em <strong>Confere</strong>. Ao finalizar, o sistema ajusta automaticamente as diferenças.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleMarkAllInventoryMatch}
                  className="apple-pill-btn px-3.5 py-2 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Marcar restantes como confere</span>
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filtrar insumo na contagem..."
                    value={inventorySearch}
                    onChange={(e) => setInventorySearch(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 rounded-full apple-input text-xs text-[#241208]"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Observação do inventário (ex: Balanço semanal de sexta)..."
                  value={inventoryNotes}
                  onChange={(e) => setInventoryNotes(e.target.value)}
                  className="sm:w-80 px-3.5 py-2 rounded-full apple-input text-xs text-[#241208]"
                />
              </div>

              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {inventoryFilteredIngredients.map((ing) => {
                  const draftVal = countedDrafts[ing.id];
                  const hasCount = draftVal !== undefined && draftVal.trim() !== '';
                  const parsedCount = hasCount ? parseFloat(draftVal.replace(',', '.')) : NaN;
                  const validCount = Number.isFinite(parsedCount) && parsedCount >= 0;
                  const delta = validCount
                    ? Math.round((parsedCount - ing.currentStock) * 100) / 100
                    : 0;
                  const costImpact = validCount
                    ? Math.round(delta * (Number(ing.costPerUnit) || 0) * 100) / 100
                    : 0;

                  return (
                    <div
                      key={`inv-${ing.id}`}
                      className={`p-3 rounded-2xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                        validCount
                          ? Math.abs(delta) < 0.01
                            ? 'bg-emerald-50/45 border-emerald-200/80'
                            : 'bg-[#FAF2E6]/70 border-[#E5C9A3]'
                          : 'bg-[#FFFDFA] border-[#2E1609]/[0.07]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#241208] truncate">{ing.name}</div>
                        <div className="text-[11px] text-[#7A6353] tabular-nums">
                          No sistema:{' '}
                          <strong className="text-[#241208]">
                            {ing.currentStock.toLocaleString('pt-BR')} {ing.unit}
                          </strong>{' '}
                          · {formatCurrency(ing.costPerUnit)}/{ing.unit}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10.5px] text-[#7A6353] shrink-0">Real ({ing.unit}):</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder={String(ing.currentStock)}
                            value={draftVal ?? ''}
                            onChange={(e) =>
                              setCountedDrafts((prev) => ({ ...prev, [ing.id]: e.target.value }))
                            }
                            className="w-24 px-2.5 py-1.5 rounded-xl apple-input text-xs font-semibold text-[#241208] tabular-nums"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setCountedDrafts((prev) => ({
                              ...prev,
                              [ing.id]: String(ing.currentStock),
                            }))
                          }
                          className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            validCount && Math.abs(delta) < 0.01
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white hover:bg-emerald-50 border border-[#2E1609]/[0.1] text-[#5A4435]'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>Confere</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleQuickAddToShoppingList(ing)}
                          className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            isIngredientInShoppingList(ing)
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-white hover:bg-[#FAF2E6] border border-[#2E1609]/[0.1] text-[#7A5A43]'
                          }`}
                          title={
                            isIngredientInShoppingList(ing)
                              ? 'Já está na Lista de Compras'
                              : 'Adicionar este item na Lista de Compras'
                          }
                        >
                          <ShoppingCart className="w-3 h-3" />
                          <span>{isIngredientInShoppingList(ing) ? 'Na lista' : '+ Compras'}</span>
                        </button>

                        {validCount && Math.abs(delta) >= 0.01 && (
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold tabular-nums whitespace-nowrap ${
                              delta > 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {delta > 0 ? '+' : ''}
                            {delta.toLocaleString('pt-BR')} {ing.unit} ({delta > 0 ? '+' : ''}
                            {formatCurrency(costImpact)})
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Rodapé do Balanço */}
              <div className="pt-3 border-t border-[#2E1609]/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-[#6A5545] tabular-nums space-y-0.5">
                  <div>
                    <strong className="text-[#241208]">{inventorySummary.countedCount}</strong> de{' '}
                    {ingredients.length} item(ns) conferido(s) ·{' '}
                    <strong className="text-[#241208]">{inventorySummary.divergentCount}</strong>{' '}
                    divergência(s)
                  </div>
                  {inventorySummary.divergentCount > 0 && (
                    <div
                      className={`text-[11px] font-semibold ${
                        inventorySummary.netCostImpact >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      Impacto financeiro líquido:{' '}
                      {inventorySummary.netCostImpact >= 0 ? '+' : ''}
                      {formatCurrency(inventorySummary.netCostImpact)}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {inventorySummary.countedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCountedDrafts({})}
                      className="apple-pill-btn px-3.5 py-2 text-xs font-medium cursor-pointer"
                    >
                      Limpar contagem
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={inventorySummary.countedCount === 0}
                    onClick={() => setConfirmFinishInventory(true)}
                    className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5 text-[#DDA96D]" />
                    <span>Finalizar Inventário</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Lista de Compras integrada ao Inventário */}
          <ShoppingListPanel
            compact
            shoppingList={shoppingList}
            ingredients={ingredients}
            onAddItem={addShoppingItem}
            onAddBatch={addShoppingItemsBatch}
            onToggleItem={toggleShoppingItem}
            onDeleteItem={deleteShoppingItem}
            onClearChecked={clearCheckedShoppingItems}
            onShowToast={showToast}
          />

          {/* Histórico de Inventários Anteriores */}
          <div className="apple-card rounded-[24px] overflow-hidden">
            <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06]">
              <h3 className="text-sm font-semibold text-[#241208]">
                Inventários Anteriores ({inventorySessions.length})
              </h3>
            </div>
            {inventorySessions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8E7765]">
                Nenhum balanço salvo ainda. Faça sua primeira contagem acima para acompanhar a acuracidade do estoque.
              </div>
            ) : (
              <div className="divide-y divide-[#2E1609]/[0.06]">
                {inventorySessions.map((sess) => {
                  const isOpen = expandedInventoryId === sess.id;
                  return (
                    <div key={sess.id} className="p-4 sm:px-5 space-y-3 text-xs">
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setExpandedInventoryId(isOpen ? null : sess.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedInventoryId(isOpen ? null : sess.id);
                          }
                        }}
                        className="flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold text-[#241208]">
                            Balanço de {formatDateTime(sess.date)}
                          </div>
                          <div className="text-[11px] text-[#7A6353]">
                            {sess.totalItemsCounted} item(ns) conferidos · {sess.divergentItemsCount} divergência(s)
                            {sess.notes ? ` · "${sess.notes}"` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
                              sess.netCostImpact === 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : sess.netCostImpact > 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {sess.netCostImpact > 0 ? '+' : ''}
                            {formatCurrency(sess.netCostImpact)}
                          </span>
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4 text-[#8E7765]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#8E7765]" />
                          )}
                        </div>
                      </div>

                      {isOpen && (
                        <div className="pt-2 border-t border-[#2E1609]/[0.06] space-y-1.5">
                          {sess.items.map((it) => (
                            <div
                              key={`${sess.id}-${it.ingredientId}`}
                              className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1 px-2.5 rounded-xl bg-[#FAF7F2]/80 tabular-nums"
                            >
                              <span className="font-medium text-[#241208]">{it.ingredientName}</span>
                              <span className="text-[#6A5545]">
                                Sistema: {it.systemQuantity} {it.unit} → Real: {it.countedQuantity} {it.unit}
                              </span>
                              <span
                                className={`font-semibold ${
                                  Math.abs(it.deltaQuantity) < 0.01
                                    ? 'text-emerald-700'
                                    : it.deltaQuantity > 0
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {Math.abs(it.deltaQuantity) < 0.01
                                  ? 'Confere ✓'
                                  : `${it.deltaQuantity > 0 ? '+' : ''}${it.deltaQuantity} ${it.unit} (${
                                      it.costImpact > 0 ? '+' : ''
                                    }${formatCurrency(it.costImpact)})`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================= ABA 4: MOVIMENTAÇÕES (EXTRATO COMPLETO) ======================= */}
      {activeTab === 'movements' && (
        <div key="tab-movements" className="space-y-4 apple-panel-enter">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'purchase', label: 'Compras' },
                  { id: 'order_delivery', label: 'Encomendas' },
                  { id: 'ready_production', label: 'Pronta Entrega' },
                  { id: 'waste', label: 'Desperdícios' },
                  { id: 'inventory_adjustment', label: 'Inventário' },
                  { id: 'order_reversal', label: 'Estornos' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMovementFilter(f.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                    movementFilter === f.id
                      ? 'bg-[#241208] text-white border-[#241208]'
                      : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar insumo ou pedido..."
                value={movementSearch}
                onChange={(e) => setMovementSearch(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 rounded-full apple-input text-xs text-[#241208]"
              />
            </div>
          </div>

          <div className="apple-card rounded-[24px] overflow-hidden">
            {filteredMovements.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#8E7765]">
                Nenhuma movimentação registrada para este filtro ainda.
              </div>
            ) : (
              <div className="divide-y divide-[#2E1609]/[0.06]">
                {filteredMovements.slice(0, 150).map((mov) => {
                  const isPositive = mov.deltaQuantity > 0;
                  return (
                    <div
                      key={mov.id}
                      className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                        mov.reverted ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-[#241208]">{mov.ingredientName}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#2E1609]/[0.08] text-[#6A5545] text-[10px] font-medium">
                            {MOVEMENT_TYPE_LABELS[mov.type]}
                          </span>
                          {mov.reverted && (
                            <span className="px-2 py-0.5 rounded-full bg-stone-200 text-stone-700 text-[10px] font-semibold">
                              Estornado
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#6E5949]">{mov.reason}</p>
                        <span className="text-[10.5px] text-[#9A8472] block">
                          {formatDateTime(mov.date)} · Saldo após:{' '}
                          {mov.balanceAfter.toLocaleString('pt-BR')} {mov.unit}
                        </span>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 tabular-nums">
                        <div className="text-right">
                          <div
                            className={`text-sm font-semibold ${
                              isPositive ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {isPositive ? '+' : ''}
                            {mov.deltaQuantity.toLocaleString('pt-BR')} {mov.unit}
                          </div>
                          {mov.estimatedCost > 0 && (
                            <div className="text-[10.5px] text-[#8E7765]">
                              {formatCurrency(mov.estimatedCost)}
                            </div>
                          )}
                        </div>

                        {!mov.reverted &&
                          (mov.type === 'waste' ||
                            mov.type === 'manual_in' ||
                            mov.type === 'manual_out') && (
                            <button
                              type="button"
                              onClick={() => setPendingRevertMovement(mov)}
                              className="p-1.5 rounded-full hover:bg-[#EFE6DA] text-[#8E7765] hover:text-[#241208] cursor-pointer"
                              title="Estornar movimentação"
                            >
                              <Undo2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================= MODAL: CRIAR / EDITAR INSUMO ======================= */}
      {isModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-md bg-[#FFFDFA] rounded-t-[26px] sm:rounded-[26px] shadow-[0_24px_64px_rgba(22,11,5,0.3)] border border-[#2E1609]/[0.08] overflow-hidden p-6 space-y-4 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3">
              <h3 className="text-base font-semibold tracking-[-0.015em] text-[#241208]">
                {editingIngredient ? 'Editar Insumo' : 'Novo Insumo / Embalagem'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-7 h-7 rounded-full hover:bg-[#FAF7F2] flex items-center justify-center text-[#8E7765] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveIngredient} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-[#5E4A3B] mb-1.5">Nome do Insumo *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Leite Condensado Moça"
                  value={name}
                  onChange={(e) => {
                    const next = e.target.value;
                    setName(next);
                    if (!editingIngredient) {
                      setIngredientCategory(inferShoppingCategory(next));
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs sm:text-sm text-[#241208]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#5E4A3B] mb-1.5">Tipo / Categoria</label>
                <AppleSelect
                  value={ingredientCategory}
                  className="w-full"
                  onChange={(val) => setIngredientCategory(val as ShoppingListCategory)}
                  options={[
                    { value: 'ingredient', label: 'Ingrediente / Insumo' },
                    { value: 'packaging', label: 'Embalagem / Forminha / Caixa' },
                    { value: 'disposables', label: 'Descartável / Higiene' },
                    { value: 'other', label: 'Outros' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">Unidade</label>
                  <AppleSelect
                    value={unit}
                    className="w-full"
                    onChange={(val) => setUnit(val as 'g' | 'kg' | 'ml' | 'l' | 'un')}
                    options={[
                      { value: 'g', label: 'Gramas (g)' },
                      { value: 'kg', label: 'Quilos (kg)' },
                      { value: 'ml', label: 'Mililitros (ml)' },
                      { value: 'l', label: 'Litros (l)' },
                      { value: 'un', label: 'Unidades (un)' },
                    ]}
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">Qtd na Embalagem</label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="Ex: 395"
                    value={packageQuantity}
                    onChange={(e) => setPackageQuantity(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">
                    Preço da Embalagem (R$)
                  </label>
                  <input
                    type="text"
                    placeholder="0,00 (ou deixe em aberto)"
                    value={packageCost}
                    onChange={(e) => setPackageCost(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208] tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">Estoque Inicial ({unit})</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="0 (ou deixe em aberto)"
                    value={currentStock}
                    onChange={(e) => setCurrentStock(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208] tabular-nums"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#8E7765] -mt-1">
                Você pode deixar preço e quantidade em branco (0) para atualizar automaticamente quando registrar a compra.
              </p>

              <div>
                <label className="block font-medium text-[#5E4A3B] mb-1.5">
                  Alerta de Estoque Mínimo ({unit})
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="Ex: 1000"
                  value={minStockAlert}
                  onChange={(e) => setMinStockAlert(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208] tabular-nums"
                />
                <span className="text-[11px] text-[#9A8472] mt-1 block">
                  O painel avisará quando o estoque atingir esse limite.
                </span>
              </div>

              <div className="pt-3 flex gap-2.5">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium text-xs sm:text-sm cursor-pointer"
                >
                  {editingIngredient ? 'Salvar Insumo' : 'Cadastrar Insumo'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-full bg-[#FAF7F2] text-[#5E4A3B] font-medium text-xs cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: AJUSTE RÁPIDO (ENTRADA / BAIXA) ======================= */}
      {adjustingItem && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setAdjustingItem(null)}
        >
          <div
            className="apple-modal-panel w-full max-w-sm bg-[#FFFDFA] rounded-t-[26px] sm:rounded-[26px] shadow-[0_24px_64px_rgba(22,11,5,0.3)] border border-[#2E1609]/[0.08] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3">
              <h3 className="text-base font-semibold tracking-[-0.015em] text-[#241208]">
                {adjustingItem.isAdding ? 'Entrada de Estoque' : 'Baixa / Consumo'}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustingItem(null)}
                className="w-7 h-7 rounded-full hover:bg-[#FAF7F2] flex items-center justify-center text-[#8E7765] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickAdjust} className="space-y-3.5 text-xs">
              <p className="text-[#6A5545]">
                Insumo: <strong className="text-[#241208]">{adjustingItem.item.name}</strong> (atual:{' '}
                <span className="tabular-nums">
                  {adjustingItem.item.currentStock} {adjustingItem.item.unit}
                </span>
                )
              </p>

              <div>
                <label className="block font-medium text-[#5E4A3B] mb-1.5">
                  Quantidade a {adjustingItem.isAdding ? 'adicionar' : 'subtrair'} ({adjustingItem.item.unit})
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="Ex: 500"
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208] tabular-nums"
                />
              </div>

              <div>
                <label className="block font-medium text-[#5E4A3B] mb-1.5">Motivo / Observação</label>
                <input
                  type="text"
                  placeholder={adjustingItem.isAdding ? 'Ex: Compra no Atacadão' : 'Ex: Produção de fatias'}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                />
              </div>

              {adjustingItem.isAdding && (
                <div className="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-200/70 text-emerald-800 text-[11px] leading-snug">
                  Uma despesa será lançada automaticamente no Financeiro proporcionalmente ao valor deste lote.
                </div>
              )}

              <div className="pt-2 flex gap-2">
                <button
                  type="submit"
                  className={`flex-1 py-2.5 rounded-full text-white font-medium text-xs cursor-pointer ${
                    adjustingItem.isAdding
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-[#241208] hover:bg-[#3A1E0E]'
                  }`}
                >
                  Confirmar {adjustingItem.isAdding ? 'Entrada' : 'Baixa'}
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustingItem(null)}
                  className="px-4 py-2.5 rounded-full bg-[#FAF7F2] text-[#5E4A3B] font-medium text-xs cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: REGISTRAR DESPERDÍCIO / PERDA ======================= */}
      {isWasteModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsWasteModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-md bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">Registrar Desperdício / Perda</h3>
                <p className="text-[11px] text-[#7A6353]">
                  Dá baixa no Estoque e calcula o prejuízo em R$ sem duplicar despesa no caixa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsWasteModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmWaste} className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Switch Insumo direto vs Receita perdida */}
              <div className="grid grid-cols-2 gap-1 bg-[#EFE8DF] p-1 rounded-full">
                <button
                  type="button"
                  onClick={() => setWasteMode('ingredient')}
                  className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                    wasteMode === 'ingredient'
                      ? 'bg-[#241208] text-white shadow-xs'
                      : 'text-[#6A5545] hover:text-[#241208]'
                  }`}
                >
                  Insumo direto
                </button>
                <button
                  type="button"
                  onClick={() => setWasteMode('recipe')}
                  className={`py-2 rounded-full font-semibold cursor-pointer transition-all ${
                    wasteMode === 'recipe'
                      ? 'bg-[#241208] text-white shadow-xs'
                      : 'text-[#6A5545] hover:text-[#241208]'
                  }`}
                >
                  Receita / Produção
                </button>
              </div>

              {wasteMode === 'ingredient' ? (
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Insumo perdido *</label>
                  <AppleSelect
                    searchable
                    value={wasteIngredientId}
                    className="w-full"
                    onChange={setWasteIngredientId}
                    options={ingredients.map((i) => ({
                      value: i.id,
                      label: i.name,
                      hint: `Saldo: ${i.currentStock.toLocaleString('pt-BR')} ${i.unit}`,
                    }))}
                  />
                </div>
              ) : (
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Receita perdida *</label>
                  {recipes.length === 0 ? (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                      Nenhuma receita cadastrada ainda. Cadastre na{' '}
                      <Link href="/admin/ficha-tecnica" className="underline font-semibold">
                        Ficha Técnica
                      </Link>
                      .
                    </div>
                  ) : (
                    <AppleSelect
                      searchable
                      value={wasteRecipeId}
                      className="w-full"
                      onChange={setWasteRecipeId}
                      options={recipes.map((r) => ({
                        value: r.id,
                        label: r.name,
                        hint: `Rende ${r.yieldQuantity} ${r.yieldUnit}`,
                      }))}
                    />
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    Quantidade (
                    {wasteMode === 'ingredient'
                      ? selectedWasteIngredient?.unit || 'un'
                      : selectedWasteRecipe?.yieldUnit || 'un'}
                    ) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder={wasteMode === 'ingredient' ? 'Ex: 395' : 'Ex: 20'}
                    value={wasteQty}
                    onChange={(e) => setWasteQty(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-sm font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Motivo *</label>
                  <AppleSelect
                    value={wasteReason}
                    className="w-full"
                    onChange={(val) => setWasteReason(val as WasteReason)}
                    options={(Object.keys(WASTE_REASON_LABELS) as WasteReason[]).map((k) => ({
                      value: k,
                      label: WASTE_REASON_LABELS[k],
                    }))}
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">Observação (opcional)</label>
                <input
                  type="text"
                  placeholder="Ex: Massa passou do ponto, embalagem rasgou..."
                  value={wasteNotes}
                  onChange={(e) => setWasteNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs"
                />
              </div>

              {wastePreview.cost > 0 && (
                <div className="p-3 rounded-2xl bg-rose-50/80 border border-rose-200/80 flex items-center justify-between text-xs">
                  <span className="text-rose-900 font-medium">
                    Prejuízo estimado ({wastePreview.lines} insumo(s)):
                  </span>
                  <strong className="text-rose-700 text-sm tabular-nums">
                    -{formatCurrency(wastePreview.cost)}
                  </strong>
                </div>
              )}

              <div className="pt-2 border-t border-[#2E1609]/[0.07] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsWasteModalOpen(false)}
                  className="apple-pill-btn px-4 py-2.5 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-full bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirmar Perda
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: CADASTRO RÁPIDO (14 ITENS EM ABERTO) ======================= */}
      {isStarterModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsStarterModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-lg bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[88dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">
                  Cadastro Rápido — Itens em Aberto
                </h3>
                <p className="text-[11px] text-[#7A6353]">
                  Todos entram com preço e estoque zerados para você preencher quando comprar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsStarterModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-2 text-xs">
              {STARTER_CONFEITARIA_ITEMS.map((item) => {
                const alreadyExists = existingNormalizedIngredientNames.has(
                  normalizeItemName(item.name)
                );
                const checked = !alreadyExists && Boolean(starterSelection[item.name]);
                return (
                  <label
                    key={item.name}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-3 transition-colors ${
                      alreadyExists
                        ? 'bg-[#FAF7F2]/60 border-[#2E1609]/[0.06] opacity-60 cursor-not-allowed'
                        : checked
                        ? 'bg-[#FAF4EC] border-[#D8B88C] cursor-pointer'
                        : 'bg-white border-[#2E1609]/[0.08] hover:border-[#C69255]/50 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        disabled={alreadyExists}
                        checked={alreadyExists ? true : checked}
                        onChange={(e) =>
                          setStarterSelection((prev) => ({
                            ...prev,
                            [item.name]: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 rounded-sm"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-[#241208] truncate">{item.name}</div>
                        <div className="text-[10.5px] text-[#7A6353]">
                          {SHOPPING_CATEGORY_LABELS[item.category]} · {item.packageHint}
                        </div>
                      </div>
                    </div>

                    {alreadyExists ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold shrink-0">
                        Já cadastrado
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-white border border-[#E5CFAF] text-[#8A5A2B] text-[10px] font-semibold shrink-0">
                        Preço em aberto
                      </span>
                    )}
                  </label>
                );
              })}
            </div>

            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#2E1609]/[0.07] flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#6A5545] tabular-nums">
                {
                  STARTER_CONFEITARIA_ITEMS.filter(
                    (i) =>
                      !existingNormalizedIngredientNames.has(normalizeItemName(i.name)) &&
                      starterSelection[i.name]
                  ).length
                }{' '}
                selecionado(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsStarterModalOpen(false)}
                  className="apple-pill-btn px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmStarterBatch(true)}
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold cursor-pointer"
                >
                  Cadastrar selecionados
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODAL: COMPOSIÇÃO PACOTE PARCEIRO (120 UN) ======================= */}
      {isPartnerCompModalOpen && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setIsPartnerCompModalOpen(false)}
        >
          <div
            className="apple-modal-panel w-full max-w-md bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">
                  Composição do Pacote Parceiro
                </h3>
                <p className="text-[11px] text-[#7A6353]">
                  Usada para dar baixa automática no Estoque ao marcar encomendas da planilha como feitas. Pacotes maiores escalam proporcionalmente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPartnerCompModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePartnerComp} className="p-5 overflow-y-auto space-y-3 text-xs">
              <div className="space-y-2">
                {partnerCompDraft.map((item, idx) => {
                  const matched = findMatchingRecipe(
                    { name: item.flavorName },
                    recipes,
                    customOptions
                  );
                  return (
                    <div
                      key={`comp-${idx}`}
                      className="p-2.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] space-y-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={item.flavorName}
                          onChange={(e) =>
                            setPartnerCompDraft((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, flavorName: e.target.value } : c
                              )
                            )
                          }
                          placeholder="Nome do sabor (ex: Brigadeiro)"
                          className="flex-1 px-3 py-2 rounded-xl apple-input text-xs font-medium text-[#241208]"
                        />
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) =>
                            setPartnerCompDraft((prev) =>
                              prev.map((c, i) =>
                                i === idx
                                  ? { ...c, quantity: parseInt(e.target.value, 10) || 0 }
                                  : c
                              )
                            )
                          }
                          className="w-20 px-2.5 py-2 rounded-xl apple-input text-xs font-semibold text-center tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPartnerCompDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 rounded-full hover:bg-rose-50 text-[#8E7765] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] px-1">
                        {matched ? (
                          <span className="text-emerald-700 font-medium">
                            ✓ Receita vinculada: {matched.name}
                          </span>
                        ) : (
                          <Link
                            href="/admin/ficha-tecnica"
                            className="text-amber-700 hover:underline inline-flex items-center gap-1"
                          >
                            <span>Receita não encontrada — cadastrar na Ficha Técnica</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setPartnerCompDraft((prev) => [...prev, { flavorName: '', quantity: 20 }])
                  }
                  className="text-xs font-semibold text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar sabor</span>
                </button>
                <span className="text-xs font-semibold text-[#241208] tabular-nums">
                  Total base: {partnerCompDraft.reduce((s, c) => s + (Number(c.quantity) || 0), 0)} un
                </span>
              </div>

              <div className="pt-3 border-t border-[#2E1609]/[0.07] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsPartnerCompModalOpen(false)}
                  className="apple-pill-btn px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold cursor-pointer"
                >
                  Salvar composição
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= DIALOGS CUPERTINO ======================= */}
      <ConfirmDialog
        open={Boolean(pendingDeleteIngredient)}
        variant="danger"
        title={pendingDeleteIngredient ? `Excluir "${pendingDeleteIngredient.name}"?` : ''}
        description={
          pendingDeleteIngredient
            ? `Estoque atual: ${pendingDeleteIngredient.currentStock.toLocaleString('pt-BR')} ${pendingDeleteIngredient.unit}. Este insumo será removido da lista.`
            : undefined
        }
        confirmLabel="Excluir insumo"
        onConfirm={() => {
          if (!pendingDeleteIngredient) return;
          const deletedName = pendingDeleteIngredient.name;
          deleteIngredient(pendingDeleteIngredient.id);
          setPendingDeleteIngredient(null);
          showToast(`Insumo "${deletedName}" excluído.`);
        }}
        onCancel={() => setPendingDeleteIngredient(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRevertMovement)}
        variant="warning"
        title="Estornar esta movimentação?"
        description={
          pendingRevertMovement
            ? `"${pendingRevertMovement.ingredientName}" (${
                pendingRevertMovement.deltaQuantity > 0 ? '+' : ''
              }${pendingRevertMovement.deltaQuantity} ${pendingRevertMovement.unit}). O saldo será devolvido ao Estoque.`
            : undefined
        }
        confirmLabel="Confirmar estorno"
        onConfirm={() => {
          if (!pendingRevertMovement) return;
          const ok = revertStockMovement(pendingRevertMovement.id);
          setPendingRevertMovement(null);
          if (ok) showToast('Movimentação estornada e saldo devolvido ao Estoque!');
        }}
        onCancel={() => setPendingRevertMovement(null)}
      />

      <ConfirmDialog
        open={confirmFinishInventory}
        variant="primary"
        title={`Finalizar inventário de ${inventorySummary.countedCount} item(ns)?`}
        description={
          inventorySummary.divergentCount > 0
            ? `${inventorySummary.divergentCount} insumo(s) terão o saldo ajustado para a contagem real (impacto líquido de ${
                inventorySummary.netCostImpact >= 0 ? '+' : ''
              }${formatCurrency(inventorySummary.netCostImpact)}).`
            : 'Todos os itens conferidos estão batendo exatamente com o sistema.'
        }
        confirmLabel="Aplicar e salvar balanço"
        onConfirm={handleFinalizeInventory}
        onCancel={() => setConfirmFinishInventory(false)}
      />

      {toastMsg && (
        <div className="apple-toast fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50 max-w-[calc(100vw-2rem)] px-4 py-3 rounded-2xl text-[#FAF7F2] text-xs font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#DDA96D] shrink-0" />
          <span className="leading-snug">{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="ml-1 text-white/60 hover:text-white cursor-pointer shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
