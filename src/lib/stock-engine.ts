import {
  CustomOrderOption,
  Ingredient,
  Order,
  OrderStockDeductionItem,
  PartnerPackageCompositionItem,
  Product,
  Recipe,
  StockMovementType,
  WasteReason,
} from '@/types';

/**
 * Composição oficial do pacote de 120 doces do parceiro (Ana Melo Confeitaria).
 * Se a encomenda do parceiro tiver outra quantidade (ex: 220 un ou 240 un),
 * as quantidades são escaladas proporcionalmente.
 */
export const DEFAULT_PARTNER_PACKAGE_COMPOSITION: PartnerPackageCompositionItem[] = [
  { flavorName: 'Brigadeiro', quantity: 30 },
  { flavorName: 'Ferrero Rocher', quantity: 20 },
  { flavorName: 'Ninho com Nutella', quantity: 25 },
  { flavorName: 'Oreo', quantity: 20 },
  { flavorName: 'Beijinho', quantity: 25 },
];

export const WASTE_REASON_LABELS: Record<WasteReason, string> = {
  burned: 'Queimou / Ponto errado',
  expired: 'Vencido / Estragou',
  dropped: 'Queda / Quebra',
  leftover: 'Sobra de produção',
  tasting: 'Degustação / Teste',
  other: 'Outro motivo',
};

export const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  purchase: 'Compra (Financeiro)',
  order_delivery: 'Encomenda entregue',
  order_reversal: 'Estorno',
  ready_production: 'Produção pronta entrega',
  waste: 'Desperdício / Perda',
  inventory_adjustment: 'Ajuste de inventário',
  manual_in: 'Entrada manual',
  manual_out: 'Baixa manual',
};

const round2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

export function normalizeRecipeText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bferreiro\b/g, 'ferrero')
    .replace(/\bc\/\s*/g, 'com ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type RecipeDemand = {
  label: string;
  quantity: number;
  recipe?: Recipe;
};

/**
 * Localiza a receita correspondente na Ficha Técnica a partir de productId, optionId ou nome/sabor.
 */
export function findMatchingRecipe(
  query: {
    name?: string;
    productId?: string;
    optionId?: string;
  },
  recipes: Recipe[],
  customOptions: CustomOrderOption[] = []
): Recipe | undefined {
  if (!recipes || recipes.length === 0) return undefined;

  if (query.productId) {
    const byProd = recipes.find((r) => r.linkedProductId === query.productId);
    if (byProd) return byProd;
  }

  if (query.optionId) {
    const byOpt = recipes.find((r) => r.linkedOptionId === query.optionId);
    if (byOpt) return byOpt;
  }

  const rawName = (query.name || '').trim();
  if (!rawName) return undefined;

  const normQuery = normalizeRecipeText(rawName);
  if (!normQuery) return undefined;

  // 1) Match exato pelo nome normalizado da receita
  const exact = recipes.find((r) => normalizeRecipeText(r.name) === normQuery);
  if (exact) return exact;

  // 2) Match via CustomOrderOption -> linkedOptionId
  const matchedOption = customOptions.find(
    (opt) => normalizeRecipeText(opt.name) === normQuery
  );
  if (matchedOption) {
    const byMatchedOpt = recipes.find((r) => r.linkedOptionId === matchedOption.id);
    if (byMatchedOpt) return byMatchedOpt;
  }

  // 3) Match por tokens significativos (ex: "Brigadeiro" -> "Brigadeiro Tradicional" ou "Brigadeiro Gourmet",
  // "Ferrero Rocher" -> "Ferrero", "Ninho com Nutella" -> "Leite Ninho com Nutella")
  const candidates = recipes
    .map((recipe) => {
      const normRecipe = normalizeRecipeText(recipe.name);
      if (!normRecipe) return { recipe, score: 0 };

      // Preferência máxima quando o nome da receita começa com o sabor procurado
      if (normRecipe.startsWith(`${normQuery} `) || normQuery.startsWith(`${normRecipe} `)) {
        // Bônus leve para "tradicional" quando o pedido diz só "Brigadeiro"
        const tradBonus = normRecipe.includes('tradicional') ? 5 : 0;
        return { recipe, score: 85 + tradBonus - Math.abs(normRecipe.length - normQuery.length) * 0.1 };
      }

      if (normRecipe.includes(normQuery) || normQuery.includes(normRecipe)) {
        return { recipe, score: 70 - Math.abs(normRecipe.length - normQuery.length) * 0.1 };
      }

      // Sobreposição de palavras relevantes (ignora "de", "com", "do", "da")
      const stopWords = new Set(['de', 'da', 'do', 'com', 'e', 'em', 'para', 'por', 'un', 'und']);
      const qTokens = normQuery.split(' ').filter((t) => t.length >= 3 && !stopWords.has(t));
      const rTokens = normRecipe.split(' ').filter((t) => t.length >= 3 && !stopWords.has(t));
      if (qTokens.length > 0 && rTokens.length > 0) {
        const hits = qTokens.filter((t) => rTokens.includes(t)).length;
        const coverage = hits / Math.max(qTokens.length, rTokens.length);
        if (hits === qTokens.length && qTokens.length >= 1) {
          return { recipe, score: 65 + coverage * 15 };
        }
        if (coverage >= 0.6) {
          return { recipe, score: 50 + coverage * 15 };
        }
      }

      return { recipe, score: 0 };
    })
    .filter((c) => c.score >= 55)
    .sort((a, b) => b.score - a.score);

  return candidates[0]?.recipe;
}

/**
 * Extrai a quantidade de doces de um texto como "Pacote de Doces (120 un)", "220UND", "100 unidades".
 */
export function extractUnitsCountFromText(text: string): number | null {
  if (!text) return null;
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(?:un(?:d|id(?:ades?)?)?|doces?)\b/i);
  if (match) {
    const n = parseFloat(match[1].replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return n;
  }
  const parenMatch = text.match(/\((\d+)\)/);
  if (parenMatch) {
    const n = parseInt(parenMatch[1], 10);
    if (Number.isFinite(n) && n >= 10) return n;
  }
  return null;
}

/**
 * Interpreta uma linha de sabor de encomenda, ex:
 * - "Brigadeiro (Tradicional - 50 un)" -> { flavor: "Brigadeiro", qty: 50 }
 * - "50x Beijinho" -> { flavor: "Beijinho", qty: 50 }
 * - "Ninho com Nutella - 25 un" -> { flavor: "Ninho com Nutella", qty: 25 }
 * - "Oreo" -> { flavor: "Oreo", qty: null }
 */
function parseFlavorLine(raw: string): { flavor: string; qty: number | null } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { flavor: '', qty: null };

  // Padrão "50x Brigadeiro" ou "50 un Brigadeiro"
  const prefixMatch = trimmed.match(/^(\d+)\s*(?:x|un(?:d|idades?)?)\s*[-–:]?\s*(.+)$/i);
  if (prefixMatch) {
    return {
      qty: parseInt(prefixMatch[1], 10) || null,
      flavor: prefixMatch[2].replace(/\s*\([^)]*\)\s*/g, ' ').trim(),
    };
  }

  // Padrão "Brigadeiro (Tradicional - 50 un)" ou "Brigadeiro - 50 un"
  const qty = extractUnitsCountFromText(trimmed);
  const cleanedFlavor = trimmed
    .replace(/\([^)]*\)/g, '')
    .replace(/[-–:]\s*\d+\s*(?:un(?:d|idades?)?|x)?\s*$/i, '')
    .trim();

  return { flavor: cleanedFlavor || trimmed, qty };
}

/**
 * Calcula todas as receitas necessárias para atender uma Encomenda Agendada.
 */
export function extractRecipeDemandsFromOrder(
  order: Order,
  recipes: Recipe[],
  customOptions: CustomOrderOption[] = [],
  partnerComposition?: PartnerPackageCompositionItem[]
): RecipeDemand[] {
  const demands: RecipeDemand[] = [];
  const activePartnerComp =
    partnerComposition && partnerComposition.length > 0
      ? partnerComposition
      : DEFAULT_PARTNER_PACKAGE_COMPOSITION;
  const basePartnerTotal = activePartnerComp.reduce((acc, c) => acc + (Number(c.quantity) || 0), 0) || 120;

  const isPartnerOrder =
    order.source === 'partner_excel' ||
    order.id.startsWith('ord-partner-') ||
    order.id.startsWith('partner-');

  for (const item of order.items || []) {
    const qtyMultiplier = Math.max(1, Number(item.quantity) || 1);
    const selectedFlavors = item.customDetails?.selectedFlavors?.filter((f) => f && f.trim()) || [];

    // 1) Item com lista explícita de sabores (encomendas diretas ou loja)
    if (selectedFlavors.length > 0) {
      const parsed = selectedFlavors.map(parseFlavorLine).filter((p) => p.flavor);
      const packageUnits =
        extractUnitsCountFromText(item.customDetails?.sweetPackageSize || '') ||
        extractUnitsCountFromText(item.productName || '') ||
        null;

      const explicitSum = parsed.reduce((acc, p) => acc + (p.qty || 0), 0);
      const withoutQty = parsed.filter((p) => !p.qty);
      const fallbackPerFlavor =
        withoutQty.length > 0
          ? packageUnits && packageUnits > explicitSum
            ? (packageUnits - explicitSum) / withoutQty.length
            : packageUnits
            ? packageUnits / parsed.length
            : 25
          : 0;

      for (const p of parsed) {
        const flavorUnits = round2((p.qty ?? fallbackPerFlavor) * qtyMultiplier);
        if (flavorUnits <= 0) continue;
        const recipe = findMatchingRecipe({ name: p.flavor }, recipes, customOptions);
        demands.push({
          label: `${p.flavor} (${flavorUnits} un)`,
          quantity: flavorUnits,
          recipe,
        });
      }
      continue;
    }

    // 2) Pacote do Parceiro (planilha sem sabores especificados -> usa composição oficial 120 un escalada!)
    const normProdName = normalizeRecipeText(item.productName);
    const isPartnerSweetPackage =
      isPartnerOrder ||
      normProdName.includes('pacote de doces') ||
      normProdName.includes('pacote parceiro');

    if (isPartnerSweetPackage) {
      const packageUnits =
        extractUnitsCountFromText(item.productName) ||
        extractUnitsCountFromText(order.partnerInfo?.rawText || '') ||
        extractUnitsCountFromText(order.notes || '') ||
        basePartnerTotal;
      const scale = (packageUnits * qtyMultiplier) / basePartnerTotal;

      for (const comp of activePartnerComp) {
        const compQty = round2((Number(comp.quantity) || 0) * scale);
        if (compQty <= 0) continue;
        const recipe = findMatchingRecipe({ name: comp.flavorName }, recipes, customOptions);
        demands.push({
          label: `${comp.flavorName} (${compQty} un)`,
          quantity: compQty,
          recipe,
        });
      }
      continue;
    }

    // 3) Bolo personalizado ou produto com massa/recheios
    if (item.customDetails?.dough || (item.customDetails?.fillings && item.customDetails.fillings.length > 0)) {
      const sizeText = item.customDetails.size || item.productName || '';
      const kgMatch = sizeText.match(/(\d+(?:[.,]\d+)?)\s*kg/i);
      const cakeWeightKg = kgMatch ? parseFloat(kgMatch[1].replace(',', '.')) || 1 : 1;
      const totalWeightOrQty = round2(cakeWeightKg * qtyMultiplier);

      let matchedAnyPart = false;
      const productRecipe = findMatchingRecipe(
        { productId: item.productId, name: item.productName },
        recipes,
        customOptions
      );
      if (productRecipe) {
        demands.push({
          label: `${item.productName} (${totalWeightOrQty} ${productRecipe.yieldUnit})`,
          quantity: totalWeightOrQty,
          recipe: productRecipe,
        });
        matchedAnyPart = true;
      }

      if (!matchedAnyPart) {
        if (item.customDetails.dough) {
          const doughRecipe = findMatchingRecipe({ name: item.customDetails.dough }, recipes, customOptions);
          if (doughRecipe) {
            demands.push({
              label: `Massa ${item.customDetails.dough}`,
              quantity: totalWeightOrQty,
              recipe: doughRecipe,
            });
            matchedAnyPart = true;
          }
        }
        for (const filling of item.customDetails.fillings || []) {
          const fillRecipe = findMatchingRecipe({ name: filling }, recipes, customOptions);
          if (fillRecipe) {
            demands.push({
              label: `Recheio ${filling}`,
              quantity: totalWeightOrQty,
              recipe: fillRecipe,
            });
            matchedAnyPart = true;
          }
        }
      }

      if (!matchedAnyPart) {
        demands.push({
          label: item.productName,
          quantity: qtyMultiplier,
          recipe: undefined,
        });
      }
      continue;
    }

    // 4) Produto padrão do cardápio (ou unidade avulsa)
    const directRecipe = findMatchingRecipe(
      { productId: item.productId, name: item.productName },
      recipes,
      customOptions
    );
    demands.push({
      label: item.productName,
      quantity: qtyMultiplier,
      recipe: directRecipe,
    });
  }

  return demands;
}

/**
 * Converte demandas de receitas em uma lista consolidada de insumos a descontar do Estoque.
 */
export function calculateIngredientsForRecipeDemands(
  demands: RecipeDemand[],
  ingredients: Ingredient[]
): {
  deductions: OrderStockDeductionItem[];
  missingRecipes: string[];
  totalEstimatedCost: number;
} {
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const qtyByIngredientId = new Map<string, number>();
  const missingSet = new Set<string>();

  for (const demand of demands) {
    if (!demand.recipe) {
      missingSet.add(demand.label);
      continue;
    }

    const safeYield = Math.max(0.001, Number(demand.recipe.yieldQuantity) || 1);
    const factor = (Number(demand.quantity) || 0) / safeYield;
    if (factor <= 0) continue;

    const allLines = [
      ...(demand.recipe.ingredients || []),
      ...(demand.recipe.packaging || []),
    ];

    if (allLines.length === 0) {
      missingSet.add(`${demand.label} (receita vazia)`);
      continue;
    }

    for (const line of allLines) {
      const needed = (Number(line.quantity) || 0) * factor;
      if (!line.ingredientId || needed <= 0) continue;
      qtyByIngredientId.set(
        line.ingredientId,
        (qtyByIngredientId.get(line.ingredientId) || 0) + needed
      );
    }
  }

  const deductions: OrderStockDeductionItem[] = [];
  let totalEstimatedCost = 0;

  for (const [ingredientId, rawQty] of qtyByIngredientId.entries()) {
    const ing = ingMap.get(ingredientId);
    if (!ing) continue;
    const quantity = round2(rawQty);
    if (quantity <= 0) continue;
    const estimatedCost = round2(quantity * (Number(ing.costPerUnit) || 0));
    totalEstimatedCost = round2(totalEstimatedCost + estimatedCost);
    deductions.push({
      ingredientId: ing.id,
      name: ing.name,
      unit: ing.unit,
      quantity,
      estimatedCost,
    });
  }

  deductions.sort((a, b) => b.estimatedCost - a.estimatedCost);

  return {
    deductions,
    missingRecipes: Array.from(missingSet),
    totalEstimatedCost,
  };
}

/**
 * Calcula insumos necessários para produzir uma quantidade específica de 1 receita
 * (usado no Mini-Estoque de Pronta Entrega e no Registro de Desperdício por Receita).
 */
export function calculateIngredientsForSingleRecipe(
  recipe: Recipe,
  quantity: number,
  ingredients: Ingredient[]
): {
  deductions: OrderStockDeductionItem[];
  totalEstimatedCost: number;
} {
  const res = calculateIngredientsForRecipeDemands(
    [{ label: recipe.name, quantity, recipe }],
    ingredients
  );
  return {
    deductions: res.deductions,
    totalEstimatedCost: res.totalEstimatedCost,
  };
}

/**
 * Localiza a receita vinculada a um Produto de Pronta Entrega.
 */
export function findRecipeForProduct(
  product: Product,
  recipes: Recipe[],
  customOptions: CustomOrderOption[] = []
): Recipe | undefined {
  return findMatchingRecipe(
    { productId: product.id, name: product.name },
    recipes,
    customOptions
  );
}
