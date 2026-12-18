import { Ingredient, TransactionPaymentMethod } from '@/types';

export type ReceiptScanIngredientInput = {
  id: string;
  name: string;
  unit: Ingredient['unit'];
  packageQuantity: number;
  packageCost: number;
};

export type ReceiptScanItemOutput = {
  rawName: string;
  decodedName: string;
  matchedIngredientId: string | null;
  matchedByAlias: boolean;
  confidence: 'high' | 'medium' | 'low';
  packagesCount: number;
  packageQuantity: number;
  unit: Ingredient['unit'];
  packageCost: number;
  totalCost: number;
  isLikelyIngredient: boolean;
};

export type ReceiptScanResult = {
  supplier: string | null;
  date: string | null; // YYYY-MM-DD
  paymentMethod: TransactionPaymentMethod | null;
  totalAmount: number;
  items: ReceiptScanItemOutput[];
  modelUsed: string;
};

export function normalizeReceiptAliasKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .slice(0, 80);
}
