'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '@/context/StoreContext';
import { Ingredient, Recipe, RecipeCategory, RecipeIngredientItem } from '@/types';
import { formatCurrency } from '@/lib/utils';
import ConfirmDialog, { ConfirmDialogVariant } from '@/components/ConfirmDialog';
import {
  AnimatedCollapse,
  RollingNumber,
  SlidingTabs,
} from '@/components/ui/MotionPrimitives';
import AppleSelect from '@/components/ui/AppleSelect';
import PartnerMarginSimulator from '@/components/admin/PartnerMarginSimulator';
import { resolveIngredientCategory } from '@/lib/starter-ingredients';
import { resolvePartnerPortalConfig } from '@/lib/partner-portal';
import {
  Plus,
  Trash2,
  Copy,
  Check,
  Search,
  AlertTriangle,
  Package,
  Calculator,
  Save,
  BookOpen,
  Layers,
  X,
  TrendingUp,
  Pencil,
  ArrowLeft,
} from 'lucide-react';

type CatalogRecipeEntry = {
  id: string;
  name: string;
  category: RecipeCategory;
  linkedOptionId?: string;
  linkedProductId?: string;
  defaultYield: number;
  defaultYieldUnit: 'un' | 'kg' | 'porção';
  defaultSellingPrice: number;
  isSweet: boolean;
  isCustomOnly?: boolean;
};

type ProductionLine = {
  id: string;
  recipeId: string;
  quantity: number;
};

const PARTNER_120_PRICE = 155.0;

const CATEGORY_TABS: Array<{ id: RecipeCategory; label: string }> = [
  { id: 'sweet_traditional', label: 'Tradicionais' },
  { id: 'sweet_gourmet', label: 'Gourmet' },
  { id: 'sweet_fine', label: 'Finos' },
  { id: 'cake_base', label: 'Bolos / Outros' },
  { id: 'custom', label: 'Bases & Livres' },
];

function isSweetCategory(cat: RecipeCategory): boolean {
  return cat === 'sweet_traditional' || cat === 'sweet_gourmet' || cat === 'sweet_fine';
}

function getCategoryLabel(cat: RecipeCategory): string {
  switch (cat) {
    case 'sweet_traditional':
      return 'Tradicional';
    case 'sweet_gourmet':
      return 'Gourmet';
    case 'sweet_fine':
      return 'Fino';
    case 'cake_base':
    case 'ready_item':
      return 'Bolo / Produto';
    case 'custom':
    default:
      return 'Base / Livre';
  }
}

function formatUnitCost(cost: number, unit: string): string {
  if (!Number.isFinite(cost) || cost <= 0) return `R$ 0,00/${unit}`;
  if (cost < 0.1) {
    return `R$ ${cost.toFixed(4).replace('.', ',')}/${unit}`;
  }
  return `${formatCurrency(cost)}/${unit}`;
}

function formatQuantity(qty: number, unit: string): string {
  const rounded = Math.round(qty * 100) / 100;
  return `${rounded.toLocaleString('pt-BR')} ${unit}`;
}

function calculateRecipeMetrics(
  recipe: Pick<Recipe, 'yieldQuantity' | 'sellingPricePerUnit' | 'ingredients' | 'packaging'>,
  ingredientsMap: Map<string, Ingredient>,
  partner120Price = PARTNER_120_PRICE
) {
  const ingredientsCost = recipe.ingredients.reduce((sum, item) => {
    const ing = ingredientsMap.get(item.ingredientId);
    if (!ing) return sum;
    return sum + (Number(item.quantity) || 0) * ing.costPerUnit;
  }, 0);

  const packagingCost = recipe.packaging.reduce((sum, item) => {
    const ing = ingredientsMap.get(item.ingredientId);
    if (!ing) return sum;
    return sum + (Number(item.quantity) || 0) * ing.costPerUnit;
  }, 0);

  const totalBatchCost = ingredientsCost + packagingCost;
  const safeYield = recipe.yieldQuantity > 0 ? recipe.yieldQuantity : 1;
  const unitCost = totalBatchCost / safeYield;
  const unitIngredientsCost = ingredientsCost / safeYield;
  const unitPackagingCost = packagingCost / safeYield;
  const sellingPrice = Number(recipe.sellingPricePerUnit) || 0;
  const unitProfit = sellingPrice - unitCost;

  // CMV (% do preço de venda que vai para insumos + embalagens) e Margem Bruta (%)
  const cmvPercent = sellingPrice > 0 ? (unitCost / sellingPrice) * 100 : 0;
  const marginPercent = sellingPrice > 0 ? (unitProfit / sellingPrice) * 100 : 0;
  const markup = unitCost > 0 ? sellingPrice / unitCost : 0;

  // Preço sugerido para manter 60% de margem bruta (CMV de 40%)
  const suggestedUnitPrice60 = unitCost > 0 ? unitCost / 0.4 : 0;

  // Simulação Parceiro (120 unidades)
  const cost120 = unitCost * 120;
  const partnerProfit120 = partner120Price - cost120;
  const partnerMargin120 = partner120Price > 0 ? (partnerProfit120 / partner120Price) * 100 : 0;

  return {
    ingredientsCost,
    packagingCost,
    totalBatchCost,
    unitCost,
    unitIngredientsCost,
    unitPackagingCost,
    cost25: unitCost * 25,
    cost50: unitCost * 50,
    cost100: unitCost * 100,
    cost120,
    sellingPrice,
    sellingPrice25: sellingPrice * 25,
    sellingPrice50: sellingPrice * 50,
    sellingPrice100: sellingPrice * 100,
    unitProfit,
    profit25: unitProfit * 25,
    profit50: unitProfit * 50,
    profit100: unitProfit * 100,
    partnerProfit120,
    partnerMargin120,
    cmvPercent,
    marginPercent,
    markup,
    suggestedUnitPrice60,
  };
}

export default function AdminFichaTecnicaPage() {
  const {
    products,
    customOptions,
    ingredients,
    recipes,
    orders,
    settings,
    updateSettings,
    saveRecipe,
    deleteRecipe,
    consumeStockBatch,
  } = useStore();

  const [activeView, setActiveView] = useState<'recipes' | 'compare' | 'partner' | 'simulator'>('recipes');
  const [activeCategory, setActiveCategory] = useState<RecipeCategory>('sweet_traditional');
  const [searchFlavor, setSearchFlavor] = useState('');
  const [compareSort, setCompareSort] = useState<'margin_desc' | 'margin_asc' | 'cost_asc' | 'name'>('margin_desc');
  const [toast, setToast] = useState<string | null>(null);

  // Listas separadas: ingredientes culinários vs embalagens/forminhas/caixas
  const culinaryIngredients = useMemo(
    () =>
      ingredients.filter((i) => {
        const cat = resolveIngredientCategory(i);
        return cat === 'ingredient' || cat === 'other';
      }),
    [ingredients]
  );

  const packagingIngredients = useMemo(
    () =>
      ingredients.filter((i) => {
        const cat = resolveIngredientCategory(i);
        return cat === 'packaging' || cat === 'disposables';
      }),
    [ingredients]
  );

  const activePartner120Price = useMemo(() => {
    const cfg = resolvePartnerPortalConfig(settings.partnerPortal);
    const pkg120 = cfg.packages.find((p) => p.quantity === 120);
    if (pkg120 && pkg120.price > 0) return pkg120.price;
    return Math.round(cfg.unitPricePerSweet * 120 * 100) / 100 || PARTNER_120_PRICE;
  }, [settings.partnerPortal]);

  // Separação clara: Visualizar vs Editar
  const [isEditing, setIsEditing] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const ingredientsMap = useMemo(() => {
    const map = new Map<string, Ingredient>();
    ingredients.forEach((i) => map.set(i.id, i));
    return map;
  }, [ingredients]);

  const savedRecipesMap = useMemo(() => {
    const map = new Map<string, Recipe>();
    recipes.forEach((r) => map.set(r.id, r));
    return map;
  }, [recipes]);

  // Catálogo unificado: Sabores do Cardápio + Bolos/Pronta Entrega + Bases/Livres
  const catalogEntries = useMemo<CatalogRecipeEntry[]>(() => {
    const entries: CatalogRecipeEntry[] = [];

    customOptions
      .filter((o) => o.type === 'sweet_traditional' && o.isAvailable)
      .forEach((o) => {
        entries.push({
          id: `rec-${o.id}`,
          name: o.name,
          category: 'sweet_traditional',
          linkedOptionId: o.id,
          defaultYield: 25,
          defaultYieldUnit: 'un',
          defaultSellingPrice: 1.4,
          isSweet: true,
        });
      });

    customOptions
      .filter((o) => o.type === 'sweet_gourmet' && o.isAvailable)
      .forEach((o) => {
        entries.push({
          id: `rec-${o.id}`,
          name: o.name,
          category: 'sweet_gourmet',
          linkedOptionId: o.id,
          defaultYield: 25,
          defaultYieldUnit: 'un',
          defaultSellingPrice: 1.8,
          isSweet: true,
        });
      });

    customOptions
      .filter((o) => o.type === 'sweet_fine' && o.isAvailable)
      .forEach((o) => {
        entries.push({
          id: `rec-${o.id}`,
          name: o.name,
          category: 'sweet_fine',
          linkedOptionId: o.id,
          defaultYield: 25,
          defaultYieldUnit: 'un',
          defaultSellingPrice: o.extraPrice > 0 ? o.extraPrice : 3.5,
          isSweet: true,
        });
      });

    products
      .filter((p) => p.productType !== 'sweets')
      .forEach((p) => {
        entries.push({
          id: `rec-${p.id}`,
          name: p.name,
          category: 'cake_base',
          linkedProductId: p.id,
          defaultYield: 1,
          defaultYieldUnit: p.productType === 'cake' ? 'kg' : 'un',
          defaultSellingPrice: p.price,
          isSweet: false,
        });
      });

    recipes
      .filter((r) => r.category === 'custom' || !entries.some((e) => e.id === r.id))
      .forEach((r) => {
        if (!entries.some((e) => e.id === r.id)) {
          entries.push({
            id: r.id,
            name: r.name,
            category: r.category === 'ready_item' ? 'cake_base' : r.category,
            defaultYield: r.yieldQuantity,
            defaultYieldUnit: r.yieldUnit,
            defaultSellingPrice: r.sellingPricePerUnit,
            isSweet: isSweetCategory(r.category),
            isCustomOnly: true,
          });
        }
      });

    return entries;
  }, [customOptions, products, recipes]);

  const [selectedEntryId, setSelectedEntryId] = useState<string>('');

  const entriesInCategory = useMemo(() => {
    const q = searchFlavor.trim().toLowerCase();
    return catalogEntries.filter((e) => {
      if (e.category !== activeCategory) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalogEntries, activeCategory, searchFlavor]);

  useEffect(() => {
    if (!selectedEntryId && catalogEntries.length > 0) {
      setSelectedEntryId(catalogEntries[0].id);
    }
  }, [catalogEntries, selectedEntryId]);

  const selectedEntry = useMemo(
    () => catalogEntries.find((e) => e.id === selectedEntryId) || entriesInCategory[0] || catalogEntries[0] || null,
    [catalogEntries, entriesInCategory, selectedEntryId]
  );

  const selectedSavedRecipe = selectedEntry ? savedRecipesMap.get(selectedEntry.id) || null : null;

  // Rascunho usado apenas no modo Edição
  const [draftName, setDraftName] = useState('');
  const [draftYield, setDraftYield] = useState<number>(25);
  const [draftYieldUnit, setDraftYieldUnit] = useState<'un' | 'kg' | 'porção'>('un');
  const [draftSellingPrice, setDraftSellingPrice] = useState<string>('1.40');
  const [draftIngredients, setDraftIngredients] = useState<RecipeIngredientItem[]>([]);
  const [draftPackaging, setDraftPackaging] = useState<RecipeIngredientItem[]>([]);
  const [draftNotes, setDraftNotes] = useState('');
  const [openPickerTarget, setOpenPickerTarget] = useState<'ingredients' | 'packaging' | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');

  // Modal Nova Receita Livre
  const [isNewRecipeModalOpen, setIsNewRecipeModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    variant: ConfirmDialogVariant;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);
  const [newRecipeName, setNewRecipeName] = useState('');
  const [newRecipeCategory, setNewRecipeCategory] = useState<RecipeCategory>('custom');
  const [newRecipeYield, setNewRecipeYield] = useState('25');
  const [newRecipeYieldUnit, setNewRecipeYieldUnit] = useState<'un' | 'kg' | 'porção'>('un');
  const [newRecipePrice, setNewRecipePrice] = useState('0');

  // Sempre que trocar o sabor selecionado, volta para o modo Visualizar
  const selectEntry = (id: string) => {
    setSelectedEntryId(id);
    setIsEditing(false);
  };

  const openEditorForEntry = (entry: CatalogRecipeEntry, cloneFromRecipeId?: string) => {
    const saved = savedRecipesMap.get(entry.id);
    const cloneSource = cloneFromRecipeId ? savedRecipesMap.get(cloneFromRecipeId) : null;

    if (cloneSource) {
      setDraftName(saved?.name || entry.name);
      setDraftYield(cloneSource.yieldQuantity);
      setDraftYieldUnit(cloneSource.yieldUnit);
      setDraftSellingPrice(String(saved?.sellingPricePerUnit ?? entry.defaultSellingPrice));
      setDraftIngredients(cloneSource.ingredients.map((i) => ({ ...i })));
      setDraftPackaging(cloneSource.packaging.map((i) => ({ ...i })));
      setDraftNotes(cloneSource.notes || '');
      showToast(`Base copiada de "${cloneSource.name}". Ajuste os ingredientes e salve.`);
    } else if (saved) {
      setDraftName(saved.name);
      setDraftYield(saved.yieldQuantity);
      setDraftYieldUnit(saved.yieldUnit);
      setDraftSellingPrice(String(saved.sellingPricePerUnit));
      setDraftIngredients(saved.ingredients.map((i) => ({ ...i })));
      setDraftPackaging(saved.packaging.map((i) => ({ ...i })));
      setDraftNotes(saved.notes || '');
    } else {
      setDraftName(entry.name);
      setDraftYield(entry.defaultYield);
      setDraftYieldUnit(entry.defaultYieldUnit);
      setDraftSellingPrice(String(entry.defaultSellingPrice));
      setDraftIngredients([]);
      setDraftPackaging([]);
      setDraftNotes('');
    }
    setIsEditing(true);
  };

  const parsedDraftSellingPrice = useMemo(() => {
    const val = parseFloat(String(draftSellingPrice).replace(',', '.'));
    return Number.isNaN(val) || val < 0 ? 0 : val;
  }, [draftSellingPrice]);

  const draftMetrics = useMemo(
    () =>
      calculateRecipeMetrics(
        {
          yieldQuantity: draftYield,
          sellingPricePerUnit: parsedDraftSellingPrice,
          ingredients: draftIngredients,
          packaging: draftPackaging,
        },
        ingredientsMap
      ),
    [draftYield, parsedDraftSellingPrice, draftIngredients, draftPackaging, ingredientsMap]
  );

  const viewMetrics = useMemo(() => {
    if (!selectedSavedRecipe) return null;
    return calculateRecipeMetrics(selectedSavedRecipe, ingredientsMap, activePartner120Price);
  }, [selectedSavedRecipe, ingredientsMap]);

  // Indicadores Executivos de Gestão (no topo da tela)
  const managementOverview = useMemo(() => {
    const sweetCatalogTotal = catalogEntries.filter((e) => e.isSweet).length;
    const savedWithMetrics = recipes
      .map((r) => ({ recipe: r, metrics: calculateRecipeMetrics(r, ingredientsMap) }))
      .filter((x) => x.metrics.totalBatchCost > 0);

    const savedSweetCount = recipes.filter((r) => isSweetCategory(r.category)).length;
    const priced = savedWithMetrics.filter((x) => x.metrics.sellingPrice > 0);

    const avgMargin =
      priced.length > 0
        ? priced.reduce((acc, x) => acc + x.metrics.marginPercent, 0) / priced.length
        : null;

    const avgCmv =
      priced.length > 0
        ? priced.reduce((acc, x) => acc + x.metrics.cmvPercent, 0) / priced.length
        : null;

    const sortedByMargin = [...priced].sort((a, b) => b.metrics.marginPercent - a.metrics.marginPercent);
    const bestMargin = sortedByMargin[0] || null;
    const lowestMargin = sortedByMargin.length > 1 ? sortedByMargin[sortedByMargin.length - 1] : null;
    const lowMarginAlerts = priced.filter((x) => x.metrics.marginPercent < 40).length;

    const tradRecipes = savedWithMetrics.filter((x) => x.recipe.category === 'sweet_traditional');
    const gourmetRecipes = savedWithMetrics.filter((x) => x.recipe.category === 'sweet_gourmet');
    const avgTradCento =
      tradRecipes.length > 0
        ? tradRecipes.reduce((acc, x) => acc + x.metrics.cost100, 0) / tradRecipes.length
        : null;
    const avgGourmetCento =
      gourmetRecipes.length > 0
        ? gourmetRecipes.reduce((acc, x) => acc + x.metrics.cost100, 0) / gourmetRecipes.length
        : null;

    return {
      totalCatalog: catalogEntries.length,
      sweetCatalogTotal,
      savedCount: recipes.length,
      savedSweetCount,
      avgMargin,
      avgCmv,
      bestMargin,
      lowestMargin,
      lowMarginAlerts,
      avgTradCento,
      avgGourmetCento,
    };
  }, [catalogEntries, recipes, ingredientsMap]);

  // Curva ABC dos insumos da receita visualizada (ordenado do maior custo para o menor)
  const viewCostBreakdown = useMemo(() => {
    if (!selectedSavedRecipe || !viewMetrics) return [];
    const safeYield = selectedSavedRecipe.yieldQuantity > 0 ? selectedSavedRecipe.yieldQuantity : 1;
    const combined = [
      ...selectedSavedRecipe.ingredients.map((item) => ({ ...item, kind: 'Ingrediente' as const })),
      ...selectedSavedRecipe.packaging.map((item) => ({ ...item, kind: 'Embalagem' as const })),
    ];

    return combined
      .map((item) => {
        const ing = ingredientsMap.get(item.ingredientId);
        const batchCost = ing ? item.quantity * ing.costPerUnit : 0;
        const sharePercent = viewMetrics.totalBatchCost > 0 ? (batchCost / viewMetrics.totalBatchCost) * 100 : 0;
        const qtyPer100 = (item.quantity / safeYield) * 100;
        return {
          ...item,
          ingredient: ing,
          batchCost,
          sharePercent,
          qtyPer100,
        };
      })
      .sort((a, b) => b.batchCost - a.batchCost);
  }, [selectedSavedRecipe, viewMetrics, ingredientsMap]);

  const handleTogglePicker = (target: 'ingredients' | 'packaging') => {
    if (ingredients.length === 0) {
      showToast('Cadastre pelo menos 1 insumo na aba Estoque primeiro.');
      return;
    }
    if (openPickerTarget === target) {
      setOpenPickerTarget(null);
      setPickerSearch('');
    } else {
      setOpenPickerTarget(target);
      setPickerSearch('');
    }
  };

  const handlePickIngredientForRecipe = (
    target: 'ingredients' | 'packaging',
    ing: Ingredient
  ) => {
    const setter = target === 'ingredients' ? setDraftIngredients : setDraftPackaging;
    setter((prev) => {
      const existsIdx = prev.findIndex((r) => r.ingredientId === ing.id);
      if (existsIdx >= 0) {
        return prev.filter((_, i) => i !== existsIdx);
      }
      const defaultQty =
        target === 'packaging' && ing.unit === 'un'
          ? selectedEntry?.isSweet
            ? draftYield
            : 1
          : 0;
      return [...prev, { ingredientId: ing.id, quantity: defaultQty }];
    });
  };

  const handleUpdateRow = (
    target: 'ingredients' | 'packaging',
    index: number,
    field: 'ingredientId' | 'quantity',
    value: string | number
  ) => {
    const setter = target === 'ingredients' ? setDraftIngredients : setDraftPackaging;
    setter((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  };

  const handleRemoveRow = (target: 'ingredients' | 'packaging', index: number) => {
    const setter = target === 'ingredients' ? setDraftIngredients : setDraftPackaging;
    setter((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCopyInsideEditor = (sourceRecipeId: string) => {
    if (!sourceRecipeId) return;
    const source = savedRecipesMap.get(sourceRecipeId);
    if (!source) return;
    setDraftYield(source.yieldQuantity);
    setDraftYieldUnit(source.yieldUnit);
    setDraftIngredients(source.ingredients.map((i) => ({ ...i })));
    setDraftPackaging(source.packaging.map((i) => ({ ...i })));
    if (source.notes && !draftNotes) setDraftNotes(source.notes);
    showToast(`Insumos copiados de "${source.name}".`);
  };

  const handleSaveCurrentRecipe = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedEntry) return;
    const cleanIngredients = draftIngredients.filter((r) => r.ingredientId && r.quantity > 0);
    const cleanPackaging = draftPackaging.filter((r) => r.ingredientId && r.quantity > 0);

    saveRecipe({
      id: selectedEntry.id,
      name: draftName.trim() || selectedEntry.name,
      category: selectedEntry.category,
      linkedOptionId: selectedEntry.linkedOptionId,
      linkedProductId: selectedEntry.linkedProductId,
      yieldQuantity: Math.max(1, Number(draftYield) || 1),
      yieldUnit: draftYieldUnit,
      sellingPricePerUnit: parsedDraftSellingPrice,
      ingredients: cleanIngredients,
      packaging: cleanPackaging,
      notes: draftNotes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
    setIsEditing(false);
    setOpenPickerTarget(null);
    setPickerSearch('');
    showToast(`Receita de "${draftName.trim() || selectedEntry.name}" salva!`);
  };

  const handleDeleteCurrentRecipe = () => {
    if (!selectedEntry || !selectedSavedRecipe) return;
    const entryId = selectedEntry.id;
    const recipeName = selectedSavedRecipe.name;
    setConfirmDialog({
      title: `Excluir receita "${recipeName}"?`,
      description: 'Os ingredientes e cálculos desta ficha técnica serão removidos.',
      variant: 'danger',
      confirmLabel: 'Excluir receita',
      onConfirm: () => {
        deleteRecipe(entryId);
        setIsEditing(false);
        setConfirmDialog(null);
        showToast('Receita removida.');
      },
    });
  };

  const handleCreateCustomRecipe = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRecipeName.trim()) return;
    const id = `rec-custom-${Date.now()}`;
    const yQty = Math.max(1, parseFloat(newRecipeYield.replace(',', '.')) || 1);
    const price = Math.max(0, parseFloat(newRecipePrice.replace(',', '.')) || 0);

    const created: Recipe = {
      id,
      name: newRecipeName.trim(),
      category: newRecipeCategory,
      yieldQuantity: yQty,
      yieldUnit: newRecipeYieldUnit,
      sellingPricePerUnit: price,
      ingredients: [],
      packaging: [],
      updatedAt: new Date().toISOString(),
    };
    saveRecipe(created);

    setActiveCategory(newRecipeCategory);
    setSelectedEntryId(id);
    setDraftName(created.name);
    setDraftYield(created.yieldQuantity);
    setDraftYieldUnit(created.yieldUnit);
    setDraftSellingPrice(String(created.sellingPricePerUnit));
    setDraftIngredients([]);
    setDraftPackaging([]);
    setDraftNotes('');
    setIsEditing(true);

    setNewRecipeName('');
    setNewRecipeYield('25');
    setNewRecipePrice('0');
    setIsNewRecipeModalOpen(false);
    showToast('Receita criada! Adicione os insumos e salve.');
  };

  // Comparativo ordenado
  const sortedCompareRows = useMemo(() => {
    const list = recipes.map((r) => ({
      recipe: r,
      metrics: calculateRecipeMetrics(r, ingredientsMap, activePartner120Price),
    }));
    switch (compareSort) {
      case 'margin_asc':
        return list.sort((a, b) => a.metrics.marginPercent - b.metrics.marginPercent);
      case 'cost_asc':
        return list.sort((a, b) => a.metrics.unitCost - b.metrics.unitCost);
      case 'name':
        return list.sort((a, b) => a.recipe.name.localeCompare(b.recipe.name));
      case 'margin_desc':
      default:
        return list.sort((a, b) => b.metrics.marginPercent - a.metrics.marginPercent);
    }
  }, [recipes, ingredientsMap, compareSort]);

  // ==================== SIMULADOR DE PRODUÇÃO ====================
  const [simLines, setSimLines] = useState<ProductionLine[]>([]);
  const [simSelectedRecipeId, setSimSelectedRecipeId] = useState<string>('');
  const [simQty, setSimQty] = useState<number>(100);

  useEffect(() => {
    if (!simSelectedRecipeId && recipes.length > 0) {
      setSimSelectedRecipeId(recipes[0].id);
    }
  }, [recipes, simSelectedRecipeId]);

  const handleAddSimLine = () => {
    const targetId = simSelectedRecipeId || recipes[0]?.id;
    if (!targetId) return;
    const qty = Math.max(1, Number(simQty) || 1);
    setSimLines((prev) => {
      const existing = prev.find((l) => l.recipeId === targetId);
      if (existing) {
        return prev.map((l) => (l.recipeId === targetId ? { ...l, quantity: l.quantity + qty } : l));
      }
      return [...prev, { id: `sim-${Date.now()}`, recipeId: targetId, quantity: qty }];
    });
  };

  const simulationSummary = useMemo(() => {
    const neededMap = new Map<string, number>();
    let totalCost = 0;
    let totalRevenue = 0;

    for (const line of simLines) {
      const rec = savedRecipesMap.get(line.recipeId);
      if (!rec) continue;
      const safeYield = rec.yieldQuantity > 0 ? rec.yieldQuantity : 1;
      const factor = line.quantity / safeYield;

      for (const item of [...rec.ingredients, ...rec.packaging]) {
        const needed = item.quantity * factor;
        neededMap.set(item.ingredientId, (neededMap.get(item.ingredientId) || 0) + needed);
      }

      const metrics = calculateRecipeMetrics(rec, ingredientsMap);
      totalCost += metrics.unitCost * line.quantity;
      totalRevenue += metrics.sellingPrice * line.quantity;
    }

    const neededRows = Array.from(neededMap.entries())
      .map(([ingredientId, neededQty]) => {
        const ing = ingredientsMap.get(ingredientId);
        const cost = ing ? neededQty * ing.costPerUnit : 0;
        const currentStock = ing?.currentStock ?? 0;
        const missing = Math.max(0, neededQty - currentStock);
        return { ingredientId, ingredient: ing, neededQty, cost, currentStock, missing };
      })
      .sort((a, b) => b.cost - a.cost);

    return {
      neededRows,
      totalCost,
      totalRevenue,
      totalProfit: totalRevenue - totalCost,
    };
  }, [simLines, savedRecipesMap, ingredientsMap]);

  const handleDeductSimulationFromStock = () => {
    if (simulationSummary.neededRows.length === 0) return;
    const rowsToDeduct = simulationSummary.neededRows.map((r) => ({
      ingredientId: r.ingredientId,
      quantity: Math.round(r.neededQty * 100) / 100,
    }));
    setConfirmDialog({
      title: `Dar baixa em ${rowsToDeduct.length} insumo(s)?`,
      description:
        'As quantidades calculadas nesta simulação de produção serão descontadas do Estoque atual.',
      variant: 'primary',
      confirmLabel: 'Confirmar baixa',
      onConfirm: () => {
        consumeStockBatch(rowsToDeduct);
        setConfirmDialog(null);
        showToast('Baixa aplicada no Estoque!');
      },
    });
  };

  const categoryStats = useMemo(() => {
    const stats: Record<RecipeCategory, { total: number; saved: number }> = {
      sweet_traditional: { total: 0, saved: 0 },
      sweet_gourmet: { total: 0, saved: 0 },
      sweet_fine: { total: 0, saved: 0 },
      cake_base: { total: 0, saved: 0 },
      ready_item: { total: 0, saved: 0 },
      custom: { total: 0, saved: 0 },
    };
    catalogEntries.forEach((e) => {
      stats[e.category].total += 1;
      if (savedRecipesMap.has(e.id)) stats[e.category].saved += 1;
    });
    return stats;
  }, [catalogEntries, savedRecipesMap]);

  const renderEditIngredientRows = (
    title: string,
    target: 'ingredients' | 'packaging',
    rows: RecipeIngredientItem[],
    emptyHint: string
  ) => {
    const isPickerOpen = openPickerTarget === target;
    const selectedIds = new Set(rows.map((r) => r.ingredientId).filter(Boolean));
    const q = pickerSearch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    const targetPool = target === 'packaging' ? packagingIngredients : culinaryIngredients;
    const pickerList = targetPool
      .filter((ing) => {
        if (!q) return true;
        return ing.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        // Prioriza unidades adequadas para embalagens no topo, depois ordem alfabética
        if (target === 'packaging') {
          const aUn = a.unit === 'un' ? 0 : 1;
          const bUn = b.unit === 'un' ? 0 : 1;
          if (aUn !== bUn) return aUn - bUn;
        }
        return a.name.localeCompare(b.name, 'pt-BR');
      });

    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E4F38]">{title}</span>
          <button
            type="button"
            onClick={() => handleTogglePicker(target)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-all ${
              isPickerOpen
                ? 'bg-[#EFE8DF] text-[#241208] border border-[#2E1609]/[0.14]'
                : 'bg-[#241208] hover:bg-[#3A1E0E] text-white'
            }`}
          >
            {isPickerOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />}
            <span>
              {isPickerOpen
                ? 'Fechar lista'
                : target === 'ingredients'
                ? 'Adicionar Insumo'
                : 'Adicionar Embalagem'}
            </span>
          </button>
        </div>

        {/* Seletor pesquisável: o usuário escolhe exatamente quais insumos/embalagens adicionar (zero pré-seleção!) */}
        <AnimatedCollapse open={isPickerOpen}>
          <div className="rounded-2xl bg-white border border-[#E5D5C3] shadow-[0_8px_24px_-12px_rgba(36,18,8,0.16)] overflow-hidden">
            <div className="p-2.5 border-b border-[#2E1609]/[0.07] bg-[#FAF7F2]/80 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  placeholder={
                    target === 'ingredients'
                      ? 'Buscar insumo no estoque (ex: Leite Condensado, Nutella...)'
                      : 'Buscar embalagem (ex: Forminha, Caixa, Tampa...)'
                  }
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 rounded-xl apple-input text-xs text-[#241208]"
                />
              </div>
              {pickerSearch && (
                <button
                  type="button"
                  onClick={() => setPickerSearch('')}
                  className="p-1.5 rounded-lg text-[#8E7765] hover:text-[#241208] hover:bg-[#EFE8DF] cursor-pointer"
                  title="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-[#2E1609]/[0.05]">
              {pickerList.length === 0 ? (
                <div className="p-4 text-center text-xs text-[#7A6353]">
                  {pickerSearch.trim()
                    ? `Nenhum item encontrado para "${pickerSearch.trim()}".`
                    : target === 'packaging'
                    ? 'Nenhuma embalagem cadastrada no Estoque ainda (cadastre como "Embalagem / Forminha / Caixa" na aba Estoque).'
                    : 'Nenhum insumo cadastrado no Estoque ainda.'}
                </div>
              ) : (
                pickerList.map((ing) => {
                  const isSelected = selectedIds.has(ing.id);
                  return (
                    <button
                      key={`pick-${target}-${ing.id}`}
                      type="button"
                      onClick={() => handlePickIngredientForRecipe(target, ing)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#FAF2E6]/85' : 'hover:bg-[#FAF7F2]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-[#241208] border-[#241208] text-[#DDA96D]'
                              : 'border-[#2E1609]/25 bg-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </span>
                        <div className="min-w-0">
                          <span className="font-semibold text-[#241208] text-xs block truncate">
                            {ing.name}
                          </span>
                          <span className="text-[10.5px] text-[#7A6353] block tabular-nums">
                            {formatUnitCost(ing.costPerUnit, ing.unit)} · Estoque:{' '}
                            {ing.currentStock.toLocaleString('pt-BR')} {ing.unit}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10.5px] font-semibold text-[#8A5A2B] shrink-0">
                        {isSelected ? 'Adicionado' : '+ Selecionar'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-3 py-2 bg-[#FAF7F2] border-t border-[#2E1609]/[0.07] flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#7A6353]">
                {rows.length} item(ns) selecionado(s)
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpenPickerTarget(null);
                  setPickerSearch('');
                }}
                className="px-3 py-1 rounded-full bg-[#241208] text-white font-semibold cursor-pointer"
              >
                Concluir seleção
              </button>
            </div>
          </div>
        </AnimatedCollapse>

        {rows.length === 0 ? (
          <div className="p-3.5 rounded-xl border border-dashed border-[#D5BFA8] bg-[#FAF7F3]/70 text-center text-xs text-[#7A5A43]">
            {emptyHint}
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((row, idx) => {
              const ing = ingredientsMap.get(row.ingredientId);
              const lineCost = ing ? (Number(row.quantity) || 0) * ing.costPerUnit : 0;
              const rowOptionsPool =
                ing && !targetPool.some((x) => x.id === ing.id)
                  ? [ing, ...targetPool]
                  : targetPool;
              return (
                <div
                  key={`${target}-${row.ingredientId || idx}`}
                  className={`p-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center gap-2 text-xs ${
                    ing ? 'border-stone-200 bg-stone-50/70' : 'border-amber-300 bg-amber-50'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <AppleSelect
                      value={ing ? row.ingredientId : ''}
                      onChange={(val) => handleUpdateRow(target, idx, 'ingredientId', val)}
                      size="xs"
                      searchable
                      placeholder={
                        row.ingredientId && !ing
                          ? 'Item removido — selecione outro'
                          : target === 'packaging'
                          ? 'Selecione uma embalagem / forminha...'
                          : 'Selecione um insumo...'
                      }
                      options={rowOptionsPool.map((i) => ({
                        value: i.id,
                        label: i.name,
                        hint: formatUnitCost(i.costPerUnit, i.unit),
                      }))}
                    />
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-stone-500">Qtd:</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={row.quantity === 0 ? '' : row.quantity}
                        onChange={(e) =>
                          handleUpdateRow(target, idx, 'quantity', parseFloat(e.target.value) || 0)
                        }
                        className="w-20 sm:w-24 px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white font-bold text-stone-900 text-right focus:outline-hidden focus:border-[#2E1609] tabular-nums"
                      />
                      <span className="text-[11px] font-semibold text-stone-600 w-7">
                        {ing?.unit || 'g'}
                      </span>
                    </div>

                    <div className="w-20 text-right font-bold text-stone-900 tabular-nums">
                      {formatCurrency(lineCost)}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveRow(target, idx)}
                      className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Remover"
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
    );
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div className="apple-toast fixed bottom-24 md:bottom-6 right-4 sm:right-6 z-50 max-w-[calc(100vw-2rem)] px-4 py-3 rounded-2xl text-[#FAF7F2] text-xs font-medium flex items-center gap-2.5">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-white/60 hover:text-white cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header + Navegação Principal */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Receitas & Custos
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            {managementOverview.savedCount} de {managementOverview.totalCatalog} fichas cadastradas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SlidingTabs
            idPrefix="ficha-main-view"
            variant="light"
            size="sm"
            value={activeView}
            onChange={(next) => {
              setActiveView(next);
              setIsEditing(false);
            }}
            options={[
              { id: 'recipes', label: 'Receitas', icon: BookOpen },
              { id: 'compare', label: 'Ranking', icon: TrendingUp },
              { id: 'partner', label: 'Parceiro', icon: Package },
              { id: 'simulator', label: 'Produção', icon: Calculator },
            ]}
          />

          <button
            type="button"
            onClick={() => setIsNewRecipeModalOpen(true)}
            className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>Nova Receita</span>
          </button>
        </div>
      </div>

      {/* Painel Executivo de Gestão */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-[20px] apple-card">
          <span className="text-[11px] text-stone-500 block">Margem Média / CMV</span>
          {managementOverview.avgMargin !== null ? (
            <>
              <span className="text-lg font-bold text-[#2E1609] tabular-nums mt-0.5 block">
                <RollingNumber value={managementOverview.avgMargin} decimals={1} suffix="%" />
              </span>
              <span className="text-[10px] text-stone-400">
                CMV médio: {managementOverview.avgCmv?.toFixed(1)}%
                {managementOverview.lowMarginAlerts > 0 && (
                  <span className="text-amber-700 font-semibold">
                    {' '}· {managementOverview.lowMarginAlerts} em alerta
                  </span>
                )}
              </span>
            </>
          ) : (
            <span className="text-xs text-stone-400 mt-1 block">Cadastre receitas</span>
          )}
        </div>

        <div className="p-4 rounded-[20px] apple-card">
          <span className="text-[11px] text-[#7A6353] block">Custo Médio do Cento</span>
          {managementOverview.avgTradCento !== null || managementOverview.avgGourmetCento !== null ? (
            <div className="mt-1 space-y-0.5">
              <div className="text-xs font-semibold text-[#241208] tabular-nums">
                Trad.: {managementOverview.avgTradCento !== null ? formatCurrency(managementOverview.avgTradCento) : '—'}
              </div>
              <div className="text-xs font-semibold text-[#8A5A2B] tabular-nums">
                Gourmet: {managementOverview.avgGourmetCento !== null ? formatCurrency(managementOverview.avgGourmetCento) : '—'}
              </div>
            </div>
          ) : (
            <span className="text-xs text-[#9A8472] mt-1 block">Sem doces salvos</span>
          )}
        </div>

        <div className="p-4 rounded-[20px] apple-card">
          <span className="text-[11px] text-[#7A6353] block">Maior Margem</span>
          {managementOverview.bestMargin ? (
            <>
              <span className="text-sm font-semibold text-emerald-700 truncate mt-1 block">
                {managementOverview.bestMargin.recipe.name}
              </span>
              <span className="text-[10px] text-emerald-700 font-semibold tabular-nums">
                {managementOverview.bestMargin.metrics.marginPercent.toFixed(1)}% ·{' '}
                {isSweetCategory(managementOverview.bestMargin.recipe.category)
                  ? `${formatCurrency(managementOverview.bestMargin.metrics.profit100)}/cento`
                  : `${formatCurrency(managementOverview.bestMargin.metrics.unitProfit)}/un`}
              </span>
            </>
          ) : (
            <span className="text-xs text-[#9A8472] mt-1 block">—</span>
          )}
        </div>

        <div className="p-4 rounded-[20px] apple-card">
          <span className="text-[11px] text-[#7A6353] block">Menor Margem (Atenção)</span>
          {managementOverview.lowestMargin ? (
            <>
              <span className="text-sm font-bold text-amber-800 truncate mt-0.5 block">
                {managementOverview.lowestMargin.recipe.name}
              </span>
              <span className="text-[10px] text-amber-700 font-semibold tabular-nums">
                {managementOverview.lowestMargin.metrics.marginPercent.toFixed(1)}% ·{' '}
                {isSweetCategory(managementOverview.lowestMargin.recipe.category)
                  ? `${formatCurrency(managementOverview.lowestMargin.metrics.cost100)} custo/cento`
                  : `${formatCurrency(managementOverview.lowestMargin.metrics.unitCost)} custo`}
              </span>
            </>
          ) : (
            <span className="text-xs text-stone-400 mt-1 block">Cadastre 2+ receitas</span>
          )}
        </div>
      </div>

      {/* ======================= VIEW 1: RECEITAS (VISUALIZAR vs EDITAR) ======================= */}
      {activeView === 'recipes' && (
        <div className="apple-panel-enter space-y-4">
          {/* Filtro de Categoria */}
          <div className="overflow-x-auto scrollbar-none pb-1">
            <SlidingTabs
              idPrefix="ficha-category"
              variant="espresso"
              size="sm"
              value={activeCategory}
              onChange={(next) => {
                setActiveCategory(next);
                setIsEditing(false);
                const firstInCat = catalogEntries.find((e) => e.category === next);
                if (firstInCat) setSelectedEntryId(firstInCat.id);
              }}
              options={CATEGORY_TABS.map((tab) => {
                const st = categoryStats[tab.id];
                return {
                  id: tab.id,
                  label: `${tab.label} (${st.saved}/${st.total})`,
                };
              })}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Lista de Sabores à esquerda */}
            <div className="lg:col-span-4 bg-white rounded-2xl border border-[#D5BFA8] overflow-hidden">
              <div className="p-3 border-b border-[#EFE4D8]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Buscar sabor..."
                    value={searchFlavor}
                    onChange={(e) => setSearchFlavor(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-stone-200 text-xs focus:outline-hidden focus:border-[#2E1609]"
                  />
                </div>
              </div>

              <div className="max-h-60 lg:max-h-[640px] overflow-y-auto divide-y divide-stone-100">
                {entriesInCategory.length === 0 ? (
                  <div className="p-6 text-center text-xs text-stone-400">
                    Nenhuma receita nesta categoria.
                  </div>
                ) : (
                  entriesInCategory.map((entry) => {
                    const saved = savedRecipesMap.get(entry.id);
                    const isSelected = selectedEntry?.id === entry.id;
                    const metrics = saved ? calculateRecipeMetrics(saved, ingredientsMap) : null;

                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => selectEntry(entry.id)}
                        className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#FAF7F3] border-l-4 border-l-[#2E1609]' : 'hover:bg-stone-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#2E1609] truncate">
                            {saved?.name || entry.name}
                          </div>
                          {metrics ? (
                            <div className="text-[10px] text-stone-500 mt-0.5 tabular-nums">
                              {entry.isSweet
                                ? `Cento: ${formatCurrency(metrics.cost100)} · Lucro: ${formatCurrency(metrics.profit100)}`
                                : `Custo: ${formatCurrency(metrics.unitCost)} · Lucro: ${formatCurrency(metrics.unitProfit)}`}
                            </div>
                          ) : (
                            <div className="text-[10px] text-stone-400 mt-0.5">Sem receita</div>
                          )}
                        </div>

                        {metrics ? (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 tabular-nums ${
                              metrics.marginPercent >= 50
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : metrics.marginPercent >= 35
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {metrics.marginPercent.toFixed(0)}%
                          </span>
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-stone-200 shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Painel Direito: Modo VISUALIZAR ou Modo EDITAR */}
            <div className="lg:col-span-8">
              {!selectedEntry ? (
                <div className="bg-white rounded-2xl border border-[#D5BFA8] p-8 text-center text-xs text-stone-500">
                  Selecione um sabor à esquerda ou clique em <strong>Nova Receita</strong>.
                </div>
              ) : isEditing ? (
                /* ===================== MODO EDIÇÃO (SEPARADO) ===================== */
                <form
                  onSubmit={handleSaveCurrentRecipe}
                  className="bg-white rounded-2xl border-2 border-[#2E1609]/25 p-4 sm:p-6 space-y-5"
                >
                  {/* Barra de Edição */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFE4D8] pb-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setIsEditing(false)}
                        className="p-2 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-600 cursor-pointer shrink-0"
                        title="Voltar para visualização"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                          Editando Ficha Técnica
                        </span>
                        <h2 className="font-serif text-lg font-bold text-[#2E1609] truncate">
                          {draftName || selectedEntry.name}
                        </h2>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {recipes.filter((r) => r.id !== selectedEntry.id).length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <Copy className="w-3.5 h-3.5 text-[#7A5A43] shrink-0" />
                          <AppleSelect
                            value=""
                            onChange={(val) => {
                              if (val) handleCopyInsideEditor(val);
                            }}
                            size="xs"
                            searchable
                            placeholder="Copiar base de..."
                            className="min-w-[175px]"
                            options={recipes
                              .filter((r) => r.id !== selectedEntry.id)
                              .map((r) => ({
                                value: r.id,
                                label: r.name,
                                hint: `${r.yieldQuantity} ${r.yieldUnit}`,
                              }))}
                          />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setIsEditing(false)}
                        className="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancelar
                      </button>

                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Salvar Receita</span>
                      </button>
                    </div>
                  </div>

                  {/* Preview Ao Vivo Compacto durante Edição */}
                  <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] text-xs">
                    <div>
                      <span className="text-[10px] text-stone-500 block">
                        Panela ({draftYield} {draftYieldUnit})
                      </span>
                      <span className="font-bold text-stone-900 tabular-nums">
                        {formatCurrency(draftMetrics.totalBatchCost)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-stone-500 block">
                        {selectedEntry.isSweet ? 'Custo do Cento' : `Custo / ${draftYieldUnit}`}
                      </span>
                      <span className="font-bold text-[#2E1609] tabular-nums">
                        {selectedEntry.isSweet
                          ? formatCurrency(draftMetrics.cost100)
                          : formatCurrency(draftMetrics.unitCost)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-stone-500 block">Margem</span>
                      <span
                        className={`font-bold tabular-nums ${
                          draftMetrics.marginPercent >= 50
                            ? 'text-emerald-700'
                            : draftMetrics.marginPercent >= 35
                            ? 'text-amber-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {draftMetrics.marginPercent.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  {/* Rendimento & Preço de Venda */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5A3821] mb-1">
                        Rendimento de 1 receita / panela
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          step="any"
                          value={draftYield}
                          onChange={(e) => setDraftYield(Math.max(1, parseFloat(e.target.value) || 1))}
                          className="w-24 px-3 py-2 rounded-xl border border-[#D5BFA8] bg-white text-sm font-bold text-[#2E1609] focus:outline-hidden focus:border-[#2E1609]"
                        />
                        <AppleSelect
                          value={draftYieldUnit}
                          onChange={(val) => setDraftYieldUnit(val as 'un' | 'kg' | 'porção')}
                          size="xs"
                          className="w-32"
                          options={[
                            { value: 'un', label: 'unidades' },
                            { value: 'kg', label: 'kg' },
                            { value: 'porção', label: 'porções' },
                          ]}
                        />
                      </div>
                      {selectedEntry.isSweet && (
                        <div className="flex items-center gap-1 mt-1.5">
                          {[25, 30, 50, 100].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                setDraftYield(preset);
                                setDraftYieldUnit('un');
                              }}
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold cursor-pointer ${
                                draftYield === preset
                                  ? 'bg-[#2E1609] text-white border-[#2E1609]'
                                  : 'bg-white text-[#6E4F38] border-[#D5BFA8]'
                              }`}
                            >
                              {preset} un
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#5A3821] mb-1">
                        Preço de venda (por 1 {draftYieldUnit})
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#7A5A43]">R$</span>
                        <input
                          type="text"
                          value={draftSellingPrice}
                          onChange={(e) => setDraftSellingPrice(e.target.value)}
                          className="w-28 px-3 py-2 rounded-xl border border-[#D5BFA8] bg-white text-sm font-bold text-[#2E1609] focus:outline-hidden focus:border-[#2E1609]"
                        />
                        {selectedEntry.isSweet && (
                          <span className="text-[11px] font-semibold text-[#7A5A43]">
                            ({formatCurrency(parsedDraftSellingPrice * 100)} / cento)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Ingredientes */}
                  {renderEditIngredientRows(
                    `Ingredientes (para ${draftYield} ${draftYieldUnit})`,
                    'ingredients',
                    draftIngredients,
                    'Clique em "Adicionar Insumo" ou use "Copiar base de..." acima.'
                  )}

                  {/* Embalagens */}
                  <div className="pt-2 border-t border-stone-100">
                    {renderEditIngredientRows(
                      'Embalagens & Forminhas (opcional)',
                      'packaging',
                      draftPackaging,
                      'Adicione forminhas, tapetinhos ou caixas usadas nesse rendimento.'
                    )}
                  </div>

                  {/* Anotações */}
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      Observações de preparo (opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 18g por bolinha · ponto de enrolar"
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-xs focus:outline-hidden focus:border-[#2E1609]"
                    />
                  </div>
                </form>
              ) : !selectedSavedRecipe || !viewMetrics ? (
                /* ===================== ESTADO VAZIO (SEM RECEITA AINDA) ===================== */
                <div className="bg-white rounded-2xl border border-[#D5BFA8] p-6 sm:p-10 text-center space-y-4">
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-[#FAF7F3] border border-[#E8D5C4] text-[#6E4F38]">
                      {getCategoryLabel(selectedEntry.category)}
                    </span>
                    <h2 className="font-serif text-xl font-bold text-[#2E1609] pt-1">
                      {selectedEntry.name}
                    </h2>
                    <p className="text-xs text-stone-500">
                      Este sabor ainda não tem receita cadastrada.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => openEditorForEntry(selectedEntry)}
                      className="px-4 py-2.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Cadastrar Receita</span>
                    </button>

                    {recipes.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <Copy className="w-3.5 h-3.5 text-[#7A5A43] shrink-0" />
                        <AppleSelect
                          value=""
                          onChange={(val) => {
                            if (val) openEditorForEntry(selectedEntry, val);
                          }}
                          size="sm"
                          searchable
                          placeholder="Começar copiando de..."
                          className="min-w-[210px]"
                          options={recipes.map((r) => ({
                            value: r.id,
                            label: r.name,
                            hint: `${r.yieldQuantity} ${r.yieldUnit}`,
                          }))}
                        />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* ===================== MODO VISUALIZAÇÃO & GESTÃO (SOMENTE LEITURA) ===================== */
                <div className="bg-white rounded-2xl border border-[#D5BFA8] p-4 sm:p-6 space-y-5">
                  {/* Cabeçalho da Ficha */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFE4D8] pb-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#FAF7F3] border border-[#E8D5C4] text-[#6E4F38]">
                          {getCategoryLabel(selectedSavedRecipe.category)}
                        </span>
                        <span className="text-[11px] text-stone-500">
                          Rendimento base: <strong>{selectedSavedRecipe.yieldQuantity} {selectedSavedRecipe.yieldUnit}</strong>
                        </span>
                      </div>
                      <h2 className="font-serif text-xl font-bold text-[#2E1609] mt-1 truncate">
                        {selectedSavedRecipe.name}
                      </h2>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditorForEntry(selectedEntry)}
                        className="px-3.5 py-2 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar Receita</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteCurrentRecipe}
                        className="p-2 rounded-xl border border-stone-200 text-stone-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 cursor-pointer"
                        title="Excluir receita"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Alerta se margem estiver baixa */}
                  {viewMetrics.sellingPrice > 0 && viewMetrics.marginPercent < 40 && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 text-amber-900">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          Margem abaixo de 40% (CMV em <strong>{viewMetrics.cmvPercent.toFixed(0)}%</strong>).
                          Para manter 60% de margem, o preço sugerido seria{' '}
                          <strong>
                            {selectedEntry.isSweet
                              ? `${formatCurrency(viewMetrics.suggestedUnitPrice60 * 100)}/cento (${formatCurrency(viewMetrics.suggestedUnitPrice60)}/un)`
                              : formatCurrency(viewMetrics.suggestedUnitPrice60)}
                          </strong>
                          .
                        </span>
                      </div>
                    </div>
                  )}

                  {/* 4 KPIs de Gestão */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/50">
                      <span className="text-[11px] text-stone-500 block">
                        Custo da Panela ({selectedSavedRecipe.yieldQuantity} {selectedSavedRecipe.yieldUnit})
                      </span>
                      <span className="text-lg font-bold text-stone-900 tabular-nums mt-0.5 block">
                        {formatCurrency(viewMetrics.totalBatchCost)}
                      </span>
                      <span className="text-[10px] text-stone-400 tabular-nums">
                        Insumos {formatCurrency(viewMetrics.ingredientsCost)}
                        {viewMetrics.packagingCost > 0 ? ` + Emb. ${formatCurrency(viewMetrics.packagingCost)}` : ''}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/50">
                      <span className="text-[11px] text-stone-500 block">
                        {selectedEntry.isSweet ? 'Custo por Unidade / Cento' : `Custo por ${selectedSavedRecipe.yieldUnit}`}
                      </span>
                      <span className="text-lg font-bold text-[#2E1609] tabular-nums mt-0.5 block">
                        {formatCurrency(viewMetrics.unitCost)}
                      </span>
                      <span className="text-[10px] text-stone-500 tabular-nums">
                        {selectedEntry.isSweet
                          ? `Cento: ${formatCurrency(viewMetrics.cost100)}`
                          : `Venda: ${formatCurrency(viewMetrics.sellingPrice)}`}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/50">
                      <span className="text-[11px] text-stone-500 block">CMV / Markup</span>
                      <span className="text-lg font-bold text-stone-900 tabular-nums mt-0.5 block">
                        {viewMetrics.cmvPercent.toFixed(1)}%
                      </span>
                      <span className="text-[10px] text-stone-500 tabular-nums">
                        Markup: {viewMetrics.markup.toFixed(2)}x
                      </span>
                    </div>

                    <div
                      className={`p-3.5 rounded-xl border ${
                        viewMetrics.marginPercent >= 50
                          ? 'border-emerald-200 bg-emerald-50/70'
                          : viewMetrics.marginPercent >= 35
                          ? 'border-amber-200 bg-amber-50/70'
                          : 'border-rose-200 bg-rose-50'
                      }`}
                    >
                      <span className="text-[11px] font-semibold text-stone-600 block">
                        {selectedEntry.isSweet ? 'Lucro no Cento' : `Lucro / ${selectedSavedRecipe.yieldUnit}`}
                      </span>
                      <span
                        className={`text-lg font-bold tabular-nums mt-0.5 block ${
                          viewMetrics.marginPercent >= 50
                            ? 'text-emerald-800'
                            : viewMetrics.marginPercent >= 35
                            ? 'text-amber-900'
                            : 'text-rose-700'
                        }`}
                      >
                        {selectedEntry.isSweet
                          ? formatCurrency(viewMetrics.profit100)
                          : formatCurrency(viewMetrics.unitProfit)}
                      </span>
                      <span className="text-[10px] font-semibold text-stone-600 tabular-nums">
                        Margem: {viewMetrics.marginPercent.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  {/* Barra Visual de Composição do Preço de Venda */}
                  {viewMetrics.sellingPrice > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-stone-600">
                        <span className="font-semibold">Para onde vai cada real da venda</span>
                        <span className="tabular-nums text-stone-500">
                          Venda: {selectedEntry.isSweet ? `${formatCurrency(viewMetrics.sellingPrice100)}/cento` : formatCurrency(viewMetrics.sellingPrice)}
                        </span>
                      </div>
                      <div className="h-3 w-full rounded-full overflow-hidden bg-stone-100 flex">
                        <div
                          style={{
                            width: `${Math.min(100, (viewMetrics.unitIngredientsCost / viewMetrics.sellingPrice) * 100)}%`,
                          }}
                          className="bg-[#7A5A43]"
                          title="Ingredientes"
                        />
                        {viewMetrics.unitPackagingCost > 0 && (
                          <div
                            style={{
                              width: `${Math.min(100, (viewMetrics.unitPackagingCost / viewMetrics.sellingPrice) * 100)}%`,
                            }}
                            className="bg-amber-400"
                            title="Embalagens"
                          />
                        )}
                        {viewMetrics.unitProfit > 0 && (
                          <div
                            style={{
                              width: `${Math.max(0, (viewMetrics.unitProfit / viewMetrics.sellingPrice) * 100)}%`,
                            }}
                            className="bg-emerald-500"
                            title="Lucro Bruto"
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-[10px] text-stone-600">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-[#7A5A43]" />
                          Ingredientes ({((viewMetrics.unitIngredientsCost / viewMetrics.sellingPrice) * 100).toFixed(1)}%)
                        </span>
                        {viewMetrics.unitPackagingCost > 0 && (
                          <span className="flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" />
                            Embalagens ({((viewMetrics.unitPackagingCost / viewMetrics.sellingPrice) * 100).toFixed(1)}%)
                          </span>
                        )}
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                          Lucro ({Math.max(0, viewMetrics.marginPercent).toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Escala de Venda (25 / 50 / 100 / Parceiro 120) — só para doces */}
                  {selectedEntry.isSweet && (
                    <div className="space-y-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E4F38] block">
                        Rentabilidade por Tamanho de Pedido
                      </span>
                      <div className="overflow-x-auto rounded-xl border border-stone-200">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-[#FAF7F3] border-b border-stone-200 text-[#6E4F38] font-semibold">
                              <th className="p-2.5">Pacote</th>
                              <th className="p-2.5 text-right">Custo</th>
                              <th className="p-2.5 text-right">Venda</th>
                              <th className="p-2.5 text-right">Lucro</th>
                              <th className="p-2.5 text-right">Margem</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 tabular-nums">
                            <tr>
                              <td className="p-2.5 font-medium text-stone-800">25 un (Caixa)</td>
                              <td className="p-2.5 text-right text-stone-600">{formatCurrency(viewMetrics.cost25)}</td>
                              <td className="p-2.5 text-right text-stone-800">{formatCurrency(viewMetrics.sellingPrice25)}</td>
                              <td className="p-2.5 text-right font-semibold text-emerald-700">{formatCurrency(viewMetrics.profit25)}</td>
                              <td className="p-2.5 text-right text-stone-600">{viewMetrics.marginPercent.toFixed(0)}%</td>
                            </tr>
                            <tr>
                              <td className="p-2.5 font-medium text-stone-800">50 un (Meio Cento)</td>
                              <td className="p-2.5 text-right text-stone-600">{formatCurrency(viewMetrics.cost50)}</td>
                              <td className="p-2.5 text-right text-stone-800">{formatCurrency(viewMetrics.sellingPrice50)}</td>
                              <td className="p-2.5 text-right font-semibold text-emerald-700">{formatCurrency(viewMetrics.profit50)}</td>
                              <td className="p-2.5 text-right text-stone-600">{viewMetrics.marginPercent.toFixed(0)}%</td>
                            </tr>
                            <tr className="bg-stone-50/60">
                              <td className="p-2.5 font-semibold text-[#2E1609]">100 un (Cento Direto)</td>
                              <td className="p-2.5 text-right font-semibold text-stone-800">{formatCurrency(viewMetrics.cost100)}</td>
                              <td className="p-2.5 text-right font-semibold text-[#2E1609]">{formatCurrency(viewMetrics.sellingPrice100)}</td>
                              <td className="p-2.5 text-right font-bold text-emerald-700">{formatCurrency(viewMetrics.profit100)}</td>
                              <td className="p-2.5 text-right font-semibold text-stone-700">{viewMetrics.marginPercent.toFixed(0)}%</td>
                            </tr>
                            <tr className="bg-amber-50/40">
                              <td className="p-2.5 font-semibold text-amber-950">120 un (Tabela Parceiro)</td>
                              <td className="p-2.5 text-right text-stone-700">{formatCurrency(viewMetrics.cost120)}</td>
                              <td className="p-2.5 text-right text-stone-800">{formatCurrency(PARTNER_120_PRICE)}</td>
                              <td
                                className={`p-2.5 text-right font-bold ${
                                  viewMetrics.partnerProfit120 >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {formatCurrency(viewMetrics.partnerProfit120)}
                              </td>
                              <td
                                className={`p-2.5 text-right font-semibold ${
                                  viewMetrics.partnerMargin120 >= 40
                                    ? 'text-emerald-700'
                                    : viewMetrics.partnerMargin120 >= 25
                                    ? 'text-amber-800'
                                    : 'text-rose-700'
                                }`}
                              >
                                {viewMetrics.partnerMargin120.toFixed(0)}%
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Composição de Insumos (Curva ABC — o que mais pesa no custo) */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E4F38] block">
                      Composição dos Insumos (do maior ao menor peso no custo)
                    </span>
                    <div className="overflow-x-auto rounded-xl border border-stone-200">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#FAF7F3] border-b border-stone-200 text-[#6E4F38] font-semibold">
                            <th className="p-2.5">Insumo</th>
                            <th className="p-2.5 text-right">
                              Na Panela ({selectedSavedRecipe.yieldQuantity} {selectedSavedRecipe.yieldUnit})
                            </th>
                            {selectedEntry.isSweet && <th className="p-2.5 text-right">P/ 100 un</th>}
                            <th className="p-2.5 text-right">Custo</th>
                            <th className="p-2.5 text-right">Peso</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {viewCostBreakdown.map((item, idx) => {
                            const unit = item.ingredient?.unit || 'g';
                            return (
                              <tr key={`${item.ingredientId}-${idx}`}>
                                <td className="p-2.5">
                                  <div className="font-semibold text-stone-900 flex items-center gap-1.5">
                                    <span>{item.ingredient?.name || 'Insumo removido'}</span>
                                    {item.kind === 'Embalagem' && (
                                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-stone-100 text-stone-600 font-semibold">
                                        Emb.
                                      </span>
                                    )}
                                  </div>
                                  {item.ingredient && (
                                    <span className="text-[10px] text-stone-400">
                                      {formatUnitCost(item.ingredient.costPerUnit, unit)}
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5 text-right tabular-nums text-stone-700 font-medium">
                                  {formatQuantity(item.quantity, unit)}
                                </td>
                                {selectedEntry.isSweet && (
                                  <td className="p-2.5 text-right tabular-nums text-stone-500">
                                    {formatQuantity(item.qtyPer100, unit)}
                                  </td>
                                )}
                                <td className="p-2.5 text-right tabular-nums font-bold text-stone-900">
                                  {formatCurrency(item.batchCost)}
                                </td>
                                <td className="p-2.5 text-right w-24">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <div className="w-10 h-1.5 rounded-full bg-stone-100 overflow-hidden hidden sm:block">
                                      <div
                                        style={{ width: `${Math.min(100, item.sharePercent)}%` }}
                                        className="h-full bg-[#7A5A43]"
                                      />
                                    </div>
                                    <span className="text-[11px] font-semibold text-stone-600 tabular-nums">
                                      {item.sharePercent.toFixed(0)}%
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Observações (só aparece se preenchido) */}
                  {selectedSavedRecipe.notes && (
                    <div className="p-3 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] text-xs text-[#5A3821]">
                      <strong className="text-[#2E1609]">Anotações: </strong>
                      {selectedSavedRecipe.notes}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ======================= VIEW 2: RANKING / COMPARATIVO ======================= */}
      {activeView === 'compare' && (
        <div className="bg-white rounded-2xl border border-[#D5BFA8] overflow-hidden">
          <div className="p-3.5 border-b border-[#EFE4D8] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#2E1609]">
              Ranking de Rentabilidade ({recipes.length} receita(s))
            </span>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-stone-500">Ordenar:</span>
              <AppleSelect
                value={compareSort}
                onChange={(val) => setCompareSort(val as any)}
                size="xs"
                className="w-48"
                options={[
                  { value: 'margin_desc', label: 'Maior margem' },
                  { value: 'margin_asc', label: 'Menor margem (alerta)' },
                  { value: 'cost_asc', label: 'Menor custo' },
                  { value: 'name', label: 'Nome (A-Z)' },
                ]}
              />
            </div>
          </div>

          {sortedCompareRows.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#2E1609]">Nenhuma receita cadastrada ainda</p>
              <p className="text-xs text-stone-500">
                Cadastre os insumos na aba <strong>Receitas</strong> para comparar custos, CMV e margens.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF7F3] border-b border-[#E8D5C4] text-[#6E4F38] font-semibold">
                    <th className="p-3.5">Sabor / Receita</th>
                    <th className="p-3.5">Linha</th>
                    <th className="p-3.5 text-right">Custo 1 un</th>
                    <th className="p-3.5 text-right">Custo Cento</th>
                    <th className="p-3.5 text-right">CMV</th>
                    <th className="p-3.5 text-right">Lucro Direto</th>
                    <th className="p-3.5 text-right">Parceiro (120 un)</th>
                    <th className="p-3.5 text-right">Margem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {sortedCompareRows.map(({ recipe: rec, metrics: m }) => {
                    const sweet = isSweetCategory(rec.category);
                    return (
                      <tr
                        key={rec.id}
                        onClick={() => {
                          setActiveCategory(rec.category === 'ready_item' ? 'cake_base' : rec.category);
                          setSelectedEntryId(rec.id);
                          setIsEditing(false);
                          setActiveView('recipes');
                        }}
                        className="hover:bg-[#FAF7F3]/80 cursor-pointer transition-colors"
                      >
                        <td className="p-3.5 font-semibold text-[#2E1609]">{rec.name}</td>
                        <td className="p-3.5 text-stone-500">{getCategoryLabel(rec.category)}</td>
                        <td className="p-3.5 text-right tabular-nums text-stone-700">
                          {formatCurrency(m.unitCost)}
                        </td>
                        <td className="p-3.5 text-right tabular-nums font-semibold text-stone-900">
                          {sweet ? formatCurrency(m.cost100) : '—'}
                        </td>
                        <td className="p-3.5 text-right tabular-nums text-stone-600">
                          {m.cmvPercent.toFixed(0)}%
                        </td>
                        <td className="p-3.5 text-right tabular-nums font-semibold text-emerald-700">
                          {sweet ? formatCurrency(m.profit100) : formatCurrency(m.unitProfit)}
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          {sweet ? (
                            <span
                              className={
                                m.partnerProfit120 >= 0
                                  ? 'text-stone-700 font-medium'
                                  : 'text-rose-700 font-bold'
                              }
                            >
                              {formatCurrency(m.partnerProfit120)} ({m.partnerMargin120.toFixed(0)}%)
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="p-3.5 text-right">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                              m.marginPercent >= 50
                                ? 'bg-emerald-50 text-emerald-700'
                                : m.marginPercent >= 35
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {m.marginPercent.toFixed(1)}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ======================= VIEW: PARCEIRO (MARGEM & SIMULADOR DE REAJUSTE) ======================= */}
      {activeView === 'partner' && (
        <PartnerMarginSimulator
          recipes={recipes}
          ingredientsMap={ingredientsMap}
          customOptions={customOptions}
          orders={orders}
          settings={settings}
          onUpdateSettings={updateSettings}
          onShowToast={showToast}
        />
      )}

      {/* ======================= VIEW 3: SIMULADOR DE PRODUÇÃO & ESTOQUE ======================= */}
      {activeView === 'simulator' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#D5BFA8] p-4 sm:p-6 space-y-4">
            <h2 className="font-serif text-base font-bold text-[#2E1609]">
              Calcular Insumos de uma Produção
            </h2>

            {recipes.length === 0 ? (
              <p className="text-xs text-stone-500">
                Salve pelo menos uma receita na aba <strong>Receitas</strong> para calcular o consumo de insumos.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-6">
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      Receita cadastrada
                    </label>
                    <AppleSelect
                      value={simSelectedRecipeId}
                      onChange={(val) => setSimSelectedRecipeId(val)}
                      size="xs"
                      searchable
                      placeholder="Selecione uma receita..."
                      options={recipes.map((r) => ({
                        value: r.id,
                        label: r.name,
                        hint: getCategoryLabel(r.category),
                      }))}
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      Quantidade
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={simQty}
                      onChange={(e) => setSimQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] text-xs font-bold text-[#2E1609]"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      onClick={handleAddSimLine}
                      className="w-full py-2 px-3 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar</span>
                    </button>
                  </div>
                </div>

                {simLines.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {simLines.map((line) => {
                      const rec = savedRecipesMap.get(line.recipeId);
                      if (!rec) return null;
                      return (
                        <div
                          key={line.id}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] text-xs"
                        >
                          <span className="font-bold text-[#2E1609]">
                            {line.quantity} {rec.yieldUnit}
                          </span>
                          <span className="text-[#5A3821]">{rec.name}</span>
                          <button
                            type="button"
                            onClick={() => setSimLines((prev) => prev.filter((l) => l.id !== line.id))}
                            className="text-stone-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setSimLines([])}
                      className="text-[11px] font-semibold text-stone-400 hover:text-rose-600 px-2 cursor-pointer"
                    >
                      Limpar
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {simLines.length > 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl bg-white border border-stone-200">
                  <span className="text-xs text-stone-500 block">Custo Total de Insumos</span>
                  <span className="text-xl font-bold text-stone-900 tabular-nums mt-1 block">
                    {formatCurrency(simulationSummary.totalCost)}
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-stone-200">
                  <span className="text-xs text-stone-500 block">Venda Prevista</span>
                  <span className="text-xl font-bold text-[#2E1609] tabular-nums mt-1 block">
                    {formatCurrency(simulationSummary.totalRevenue)}
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <span className="text-xs font-semibold text-emerald-800 block">Lucro Estimado</span>
                  <span className="text-xl font-bold text-emerald-900 tabular-nums mt-1 block">
                    {formatCurrency(simulationSummary.totalProfit)}
                  </span>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#D5BFA8] overflow-hidden">
                <div className="p-4 border-b border-[#EFE4D8] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#7A5A43]" />
                    <span className="font-semibold text-sm text-[#2E1609]">
                      Insumos necessários ({simulationSummary.neededRows.length})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDeductSimulationFromStock}
                    className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Dar baixa no Estoque</span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#FAF7F3] border-b border-[#E8D5C4] text-[#6E4F38] font-semibold">
                        <th className="p-3.5">Insumo</th>
                        <th className="p-3.5 text-right">Necessário</th>
                        <th className="p-3.5 text-right">No Estoque</th>
                        <th className="p-3.5 text-right">Custo</th>
                        <th className="p-3.5 text-right">Situação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {simulationSummary.neededRows.map((row) => {
                        const unit = row.ingredient?.unit || 'g';
                        return (
                          <tr key={row.ingredientId}>
                            <td className="p-3.5 font-semibold text-stone-900">
                              {row.ingredient?.name || 'Insumo removido'}
                            </td>
                            <td className="p-3.5 text-right font-bold tabular-nums text-[#2E1609]">
                              {formatQuantity(row.neededQty, unit)}
                            </td>
                            <td className="p-3.5 text-right tabular-nums text-stone-600">
                              {formatQuantity(row.currentStock, unit)}
                            </td>
                            <td className="p-3.5 text-right tabular-nums font-semibold text-stone-800">
                              {formatCurrency(row.cost)}
                            </td>
                            <td className="p-3.5 text-right">
                              {row.missing > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                  <AlertTriangle className="w-3 h-3" />
                                  Falta {formatQuantity(row.missing, unit)}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                                  <Check className="w-3 h-3" />
                                  OK
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ======================= MODAL: NOVA RECEITA LIVRE / BASE ======================= */}
      {isNewRecipeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1108]/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 space-y-4 border border-[#D5BFA8] text-xs">
            <div className="flex items-center justify-between border-b border-[#EFE4D8] pb-3">
              <h3 className="font-serif text-lg font-bold text-[#2E1609]">Nova Receita</h3>
              <button
                type="button"
                onClick={() => setIsNewRecipeModalOpen(false)}
                className="w-7 h-7 rounded-full hover:bg-[#EFE4D8] flex items-center justify-center text-[#7A5A43] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomRecipe} className="space-y-3.5">
              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">Nome da Receita *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Massa Branca Base, Recheio Ninho, Brigadeiro de Pistache"
                  value={newRecipeName}
                  onChange={(e) => setNewRecipeName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">Categoria</label>
                <AppleSelect
                  value={newRecipeCategory}
                  onChange={(val) => setNewRecipeCategory(val as RecipeCategory)}
                  size="sm"
                  options={[
                    { value: 'custom', label: 'Base / Receita Livre' },
                    { value: 'sweet_traditional', label: 'Doce Tradicional' },
                    { value: 'sweet_gourmet', label: 'Doce Gourmet' },
                    { value: 'sweet_fine', label: 'Doce Fino' },
                    { value: 'cake_base', label: 'Bolo / Pronta Entrega' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Rendimento</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={newRecipeYield}
                    onChange={(e) => setNewRecipeYield(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Unidade</label>
                  <AppleSelect
                    value={newRecipeYieldUnit}
                    onChange={(val) => setNewRecipeYieldUnit(val as 'un' | 'kg' | 'porção')}
                    size="sm"
                    options={[
                      { value: 'un', label: 'un' },
                      { value: 'kg', label: 'kg' },
                      { value: 'porção', label: 'porção' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Venda (1 un)</label>
                  <input
                    type="text"
                    value={newRecipePrice}
                    onChange={(e) => setNewRecipePrice(e.target.value)}
                    placeholder="0,00"
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-[#EFE4D8] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsNewRecipeModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold cursor-pointer"
                >
                  Criar Receita
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDialog)}
        variant={confirmDialog?.variant || 'danger'}
        title={confirmDialog?.title || ''}
        description={confirmDialog?.description}
        confirmLabel={confirmDialog?.confirmLabel || 'Confirmar'}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />
    </div>
  );
}
