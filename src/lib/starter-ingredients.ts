import { Ingredient, ShoppingListCategory } from '@/types';

export type StarterIngredientTemplate = Omit<Ingredient, 'id' | 'costPerUnit'> & {
  category: ShoppingListCategory;
  packageHint: string;
};

export const SHOPPING_CATEGORY_LABELS: Record<ShoppingListCategory, string> = {
  ingredient: 'Insumos',
  packaging: 'Embalagens',
  disposables: 'Descartáveis & Higiene',
  other: 'Outros',
};

export function normalizeItemName(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferShoppingCategory(name: string): ShoppingListCategory {
  const norm = normalizeItemName(name);
  if (
    norm.includes('forminha') ||
    norm.includes('caixa') ||
    norm.includes('tapetinho') ||
    norm.includes('embalag') ||
    norm.includes('saco') ||
    norm.includes('sacola') ||
    norm.includes('fita') ||
    norm.includes('etiqueta')
  ) {
    return 'packaging';
  }
  if (
    norm.includes('luva') ||
    norm.includes('touca') ||
    norm.includes('papel-filme') ||
    norm.includes('papel filme') ||
    norm.includes('papel-aluminio') ||
    norm.includes('papel aluminio') ||
    norm.includes('papel manteiga') ||
    norm.includes('detergente') ||
    norm.includes('esponja') ||
    norm.includes('descartav')
  ) {
    return 'disposables';
  }
  return 'ingredient';
}

/**
 * Lista inicial sugerida de insumos, embalagens e descartáveis da confeitaria
 * com preço e quantidade em aberto (0) para atualização na primeira compra.
 */
export const STARTER_CONFEITARIA_ITEMS: StarterIngredientTemplate[] = [
  {
    name: 'Coco ralado',
    unit: 'g',
    packageQuantity: 1000,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'ingredient',
    packageHint: 'Pct 1 kg (1000g)',
  },
  {
    name: 'Granulado',
    unit: 'g',
    packageQuantity: 1000,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'ingredient',
    packageHint: 'Pct 1 kg (1000g)',
  },
  {
    name: 'Paçoca de rolha',
    unit: 'un',
    packageQuantity: 50,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'ingredient',
    packageHint: 'Pote c/ 50 un',
  },
  {
    name: 'Amendoim em pedaços',
    unit: 'g',
    packageQuantity: 1000,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'ingredient',
    packageHint: 'Pct 1 kg (1000g)',
  },
  {
    name: 'Corante',
    unit: 'g',
    packageQuantity: 15,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'ingredient',
    packageHint: 'Bisnaga 15g',
  },
  {
    name: 'Açúcar',
    unit: 'g',
    packageQuantity: 1000,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'ingredient',
    packageHint: 'Pct 1 kg (1000g)',
  },
  {
    name: 'Forminhas tradicionais',
    unit: 'un',
    packageQuantity: 100,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'packaging',
    packageHint: 'Cento (100 un)',
  },
  {
    name: 'Forminhas especiais',
    unit: 'un',
    packageQuantity: 100,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'packaging',
    packageHint: 'Cento (100 un)',
  },
  {
    name: 'Caixa grande',
    unit: 'un',
    packageQuantity: 1,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'packaging',
    packageHint: 'Por unidade',
  },
  {
    name: 'Caixa pequena',
    unit: 'un',
    packageQuantity: 1,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'packaging',
    packageHint: 'Por unidade',
  },
  {
    name: 'Luvas descartáveis',
    unit: 'un',
    packageQuantity: 100,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'disposables',
    packageHint: 'Caixa c/ 100 un',
  },
  {
    name: 'Toucas descartáveis',
    unit: 'un',
    packageQuantity: 100,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'disposables',
    packageHint: 'Pct c/ 100 un',
  },
  {
    name: 'Papel-filme',
    unit: 'un',
    packageQuantity: 1,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'disposables',
    packageHint: 'Por rolo',
  },
  {
    name: 'Papel-alumínio',
    unit: 'un',
    packageQuantity: 1,
    packageCost: 0,
    currentStock: 0,
    minStockAlert: 0,
    category: 'disposables',
    packageHint: 'Por rolo',
  },
];
