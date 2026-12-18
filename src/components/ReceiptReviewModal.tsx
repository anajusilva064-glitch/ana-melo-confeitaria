'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Ingredient, TransactionPaymentMethod, TransactionStockItem } from '@/types';
import { ReceiptScanResult, normalizeReceiptAliasKey } from '@/lib/receipt-scanner';
import { APPLE_SPRING } from '@/components/ui/MotionPrimitives';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  Check,
  ChevronDown,
  Plus,
  Search,
  Store,
  X,
} from 'lucide-react';

const UNIT_OPTIONS: { value: Ingredient['unit']; label: string }[] = [
  { value: 'g', label: 'g' },
  { value: 'kg', label: 'kg' },
  { value: 'ml', label: 'ml' },
  { value: 'l', label: 'L' },
  { value: 'un', label: 'un' },
];

const PAYMENT_LABELS: Record<TransactionPaymentMethod, string> = {
  pix: 'Pix',
  debit: 'Débito',
  credit: 'Crédito',
  cash: 'Dinheiro',
  boleto: 'Boleto',
  transfer: 'Transferência',
};

const round2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

function parseNumBr(raw: string): number {
  const cleaned = String(raw || '').replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const norm =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    return round2(parseFloat(norm) || 0);
  }
  if (cleaned.includes(',')) return round2(parseFloat(cleaned.replace(',', '.')) || 0);
  return round2(parseFloat(cleaned) || 0);
}

type ReviewRow = {
  key: string;
  include: boolean;
  rawName: string;
  decodedName: string;
  /** '' = não selecionado ainda | '__NEW__' = cadastrar novo insumo | '<ingredientId>' = existente */
  targetSelection: string;
  matchedByAlias: boolean;
  confidence: 'high' | 'medium' | 'low';
  isLikelyIngredient: boolean;
  newName: string;
  unit: Ingredient['unit'];
  packagesCount: string;
  packageQuantity: string;
  packageCost: string;
  minStockAlert: string;
};

export type ReceiptReviewConfirmPayload = {
  stockItems: TransactionStockItem[];
  learnedAliases: Record<string, string>;
  supplier: string | null;
  date: string | null;
  paymentMethod: TransactionPaymentMethod | null;
  totalAmount: number;
};

type ReceiptReviewModalProps = {
  open: boolean;
  scanResult: ReceiptScanResult | null;
  ingredients: Ingredient[];
  onCancel: () => void;
  onConfirm: (payload: ReceiptReviewConfirmPayload) => void;
};

/** Seletor pesquisável Cupertino para vincular um item da notinha ao Estoque */
function IngredientPickerControl({
  value,
  ingredients,
  ingMap,
  isUnresolved,
  onChange,
}: {
  value: string;
  ingredients: Ingredient[];
  ingMap: Map<string, Ingredient>;
  isUnresolved: boolean;
  onChange: (nextVal: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    if (!q) return ingredients;
    return ingredients.filter((ing) =>
      ing.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .includes(q)
    );
  }, [ingredients, query]);

  const selectedIng = value && value !== '__NEW__' ? ingMap.get(value) : undefined;
  const isNew = value === '__NEW__';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
        }}
        className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition-all cursor-pointer ${
          open
            ? 'bg-white border-[#C69255] ring-2 ring-[#C69255]/15'
            : isUnresolved
            ? 'bg-amber-50/70 border-amber-300 text-amber-950 hover:border-amber-400'
            : 'bg-[#FAF7F2] border-[#2E1609]/[0.11] text-[#241208] hover:border-[#C69255]/60'
        }`}
      >
        <span className="truncate font-medium">
          {selectedIng ? (
            <>
              <span className="text-[#241208]">{selectedIng.name}</span>
              <span className="text-[#8E7765] font-normal ml-1.5">
                ({selectedIng.packageQuantity}
                {selectedIng.unit})
              </span>
            </>
          ) : isNew ? (
            <span className="text-[#241208]">Cadastrar como novo insumo</span>
          ) : (
            <span className="text-amber-800">Selecionar insumo do estoque...</span>
          )}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#8E7765] shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#9B6B36]' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={APPLE_SPRING}
            className="origin-top bg-[#FFFDFA]/96 backdrop-blur-2xl border border-[#2E1609]/[0.1] shadow-[0_20px_44px_-14px_rgba(36,18,8,0.22)] absolute left-0 right-0 mt-1.5 rounded-2xl overflow-hidden z-30"
          >
          <div className="p-2 border-b border-[#2E1609]/[0.07] bg-[#FAF7F2]/80">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8E7765] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                placeholder="Filtrar insumos..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-white border border-[#2E1609]/[0.1] text-xs text-[#241208] focus:outline-none focus:border-[#C69255]"
              />
            </div>
          </div>

          <div className="p-1.5 border-b border-[#2E1609]/[0.06]">
            <button
              type="button"
              onClick={() => {
                onChange('__NEW__');
                setOpen(false);
              }}
              className={`w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                isNew
                  ? 'bg-[#241208] text-white'
                  : 'text-[#241208] hover:bg-[#FAF2E6]'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Plus className={`w-3.5 h-3.5 ${isNew ? 'text-[#DDA96D]' : 'text-[#9B6B36]'}`} />
                <span>Cadastrar como novo insumo</span>
              </span>
              {isNew && <Check className="w-3.5 h-3.5 text-[#DDA96D]" />}
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto p-1.5 space-y-0.5">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-[#8E7765]">
                Nenhum insumo encontrado.
              </div>
            ) : (
              filtered.map((ing) => {
                const active = value === ing.id;
                return (
                  <button
                    key={ing.id}
                    type="button"
                    onClick={() => {
                      onChange(ing.id);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#FAF2E6] text-[#241208] font-semibold'
                        : 'text-[#4A3527] hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <span className="truncate">
                      {ing.name}{' '}
                      <span className="text-[10.5px] text-[#8E7765] font-normal">
                        ({ing.packageQuantity}
                        {ing.unit})
                      </span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-[#9B6B36] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function ReceiptReviewModal({
  open,
  scanResult,
  ingredients,
  onCancel,
  onConfirm,
}: ReceiptReviewModalProps) {
  const sortedIngredients = useMemo(
    () => [...ingredients].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [ingredients]
  );
  const ingMap = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients]
  );

  const [rows, setRows] = useState<ReviewRow[]>(() => buildInitialRows(scanResult, ingMap));

  const scanSignature = scanResult
    ? `${scanResult.modelUsed}-${scanResult.totalAmount}-${scanResult.items.length}-${scanResult.supplier || ''}`
    : '';
  const [lastSignature, setLastSignature] = useState(scanSignature);
  if (scanSignature !== lastSignature) {
    setLastSignature(scanSignature);
    setRows(buildInitialRows(scanResult, ingMap));
  }

  if (!open || !scanResult) return null;

  const updateRow = (idx: number, patch: Partial<ReviewRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleSelectTarget = (idx: number, nextSelection: string) => {
    const existing = nextSelection && nextSelection !== '__NEW__' ? ingMap.get(nextSelection) : undefined;
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        if (existing) {
          return {
            ...r,
            include: true,
            targetSelection: existing.id,
            unit: existing.unit,
            packageQuantity: String(existing.packageQuantity).replace('.', ','),
          };
        }
        return {
          ...r,
          include: nextSelection === '__NEW__' ? true : r.include,
          targetSelection: nextSelection,
        };
      })
    );
  };

  const includedRows = rows.filter((r) => r.include);
  const unresolvedIncludedCount = includedRows.filter((r) => !r.targetSelection).length;
  const recognizedCount = rows.filter(
    (r) => r.targetSelection && r.targetSelection !== '__NEW__'
  ).length;
  const needsReviewCount = rows.filter(
    (r) => r.include && (!r.targetSelection || r.confidence !== 'high')
  ).length;

  const selectedTotalCost = round2(
    includedRows.reduce((sum, r) => {
      const cnt = Math.max(0.01, parseNumBr(r.packagesCount) || 1);
      const unitCost = Math.max(0, parseNumBr(r.packageCost));
      return sum + cnt * unitCost;
    }, 0)
  );

  const handleConvertUnresolvedToNew = () => {
    setRows((prev) =>
      prev.map((r) =>
        r.include && !r.targetSelection ? { ...r, targetSelection: '__NEW__' } : r
      )
    );
  };

  const handleApply = () => {
    const stockItems: TransactionStockItem[] = [];
    const learnedAliases: Record<string, string> = {};

    for (const r of rows) {
      if (!r.include || !r.targetSelection) continue;

      const packagesCount = Math.max(0.01, parseNumBr(r.packagesCount) || 1);
      const packageQuantity = Math.max(0.01, parseNumBr(r.packageQuantity) || 1);
      const packageCost = Math.max(0, parseNumBr(r.packageCost));
      const totalQuantity = round2(packagesCount * packageQuantity);
      const totalCost = round2(packagesCount * packageCost);

      if (r.targetSelection === '__NEW__') {
        const cleanName = (r.newName || r.decodedName || r.rawName).trim();
        if (!cleanName) continue;
        stockItems.push({
          ingredientId: undefined,
          name: cleanName,
          unit: r.unit,
          packagesCount,
          packageQuantity,
          totalQuantity,
          packageCost,
          totalCost,
          minStockAlert: Math.max(0, parseNumBr(r.minStockAlert)),
          createdNewIngredient: true,
        });
      } else {
        const existing = ingMap.get(r.targetSelection);
        if (!existing) continue;
        stockItems.push({
          ingredientId: existing.id,
          name: existing.name,
          unit: existing.unit,
          packagesCount,
          packageQuantity,
          totalQuantity,
          packageCost,
          totalCost,
          minStockAlert: existing.minStockAlert,
          createdNewIngredient: false,
        });

        const normKey = normalizeReceiptAliasKey(r.rawName);
        if (normKey) {
          learnedAliases[normKey] = existing.id;
        }
      }
    }

    onConfirm({
      stockItems,
      learnedAliases,
      supplier: scanResult.supplier,
      date: scanResult.date,
      paymentMethod: scanResult.paymentMethod,
      totalAmount: scanResult.totalAmount > 0 ? scanResult.totalAmount : selectedTotalCost,
    });
  };

  return (
    <div
      className="apple-modal-backdrop fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/55 backdrop-blur-md"
      onClick={onCancel}
    >
      <div
        className="apple-modal-panel w-full max-w-2xl bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[28px] shadow-[0_28px_72px_rgba(20,10,5,0.4)] border border-[#2E1609]/[0.1] overflow-hidden max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho Espresso limpo */}
        <div className="px-5 py-4 bg-[#241208] text-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <span className="text-[10.5px] uppercase tracking-[0.12em] text-[#DDA96D] font-semibold block">
              Revisão da Notinha
            </span>
            <h3 className="text-base font-semibold leading-snug">
              Itens encontrados no cupom
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/75 tabular-nums">
              {scanResult.supplier && (
                <span className="inline-flex items-center gap-1">
                  <Store className="w-3 h-3 text-[#DDA96D]" />
                  {scanResult.supplier}
                </span>
              )}
              {scanResult.date && <span>{formatDate(scanResult.date)}</span>}
              {scanResult.paymentMethod && (
                <span>{PAYMENT_LABELS[scanResult.paymentMethod]}</span>
              )}
              <span>
                Total: <strong className="text-[#DDA96D]">{formatCurrency(scanResult.totalAmount)}</strong>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Fechar revisão"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Barra de resumo enxuta */}
        <div className="px-5 py-2.5 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-100/90 text-emerald-800 font-semibold">
              {recognizedCount} reconhecido(s)
            </span>
            {needsReviewCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                {needsReviewCount} p/ revisar
              </span>
            )}
            <span className="text-[#7A6353]">
              {includedRows.length}/{rows.length} marcados
            </span>
          </div>

          {unresolvedIncludedCount > 0 && (
            <button
              type="button"
              onClick={handleConvertUnresolvedToNew}
              className="text-[11px] font-semibold text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Marcar pendentes como novos</span>
            </button>
          )}
        </div>

        {/* Lista de itens */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5 text-xs flex-1">
          {rows.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#FAF7F2] border border-dashed border-[#2E1609]/[0.12] text-center space-y-1">
              <p className="font-semibold text-[#241208]">
                Nenhum item legível encontrado nesta foto.
              </p>
              <p className="text-[11px] text-[#7A6353]">
                Tente aproximar a câmera em local iluminado ou preencha manualmente.
              </p>
            </div>
          ) : (
            rows.map((row, idx) => {
              const cnt = Math.max(0.01, parseNumBr(row.packagesCount) || 1);
              const unitCost = Math.max(0, parseNumBr(row.packageCost));
              const lineTotal = round2(cnt * unitCost);
              const isNew = row.targetSelection === '__NEW__';
              const isLinkedExisting = Boolean(row.targetSelection && !isNew);
              const isUnresolved = row.include && !row.targetSelection;

              return (
                <div
                  key={row.key}
                  className={`p-3.5 rounded-2xl border transition-all duration-200 space-y-2.5 ${
                    !row.include
                      ? 'bg-[#FAF7F2]/60 border-[#2E1609]/[0.06] opacity-60'
                      : isUnresolved
                      ? 'bg-amber-50/50 border-amber-300/80'
                      : 'bg-white border-[#2E1609]/[0.09]'
                  }`}
                >
                  {/* Cabeçalho do item */}
                  <div className="flex items-start justify-between gap-2.5">
                    <label className="flex items-start gap-2.5 min-w-0 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={row.include}
                        onChange={(e) => updateRow(idx, { include: e.target.checked })}
                        className="mt-0.5 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-[#241208] leading-snug">
                            {row.decodedName}
                          </span>
                          {row.include && isLinkedExisting && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100/90 text-emerald-800 text-[10px] font-semibold">
                              {row.matchedByAlias ? 'Vínculo salvo' : 'Reconhecido'}
                            </span>
                          )}
                          {row.include && isNew && (
                            <span className="px-2 py-0.5 rounded-full bg-[#241208] text-[#DDA96D] text-[10px] font-semibold">
                              Novo insumo
                            </span>
                          )}
                          {isUnresolved && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold">
                              Vincular
                            </span>
                          )}
                          {!row.isLikelyIngredient && !row.include && (
                            <span className="px-2 py-0.5 rounded-full bg-[#EFE8DF] text-[#7A6353] text-[10px] font-medium">
                              Desmarcado
                            </span>
                          )}
                        </div>
                        <span className="text-[10.5px] text-[#8E7765] block truncate font-mono">
                          {row.rawName}
                        </span>
                      </div>
                    </label>

                    <span className="font-semibold text-[#241208] tabular-nums shrink-0 text-xs">
                      {formatCurrency(lineTotal)}
                    </span>
                  </div>

                  {/* Controles de vínculo & edição */}
                  {row.include && (
                    <div className="pl-6 space-y-2.5 apple-expand">
                      <IngredientPickerControl
                        value={row.targetSelection}
                        ingredients={sortedIngredients}
                        ingMap={ingMap}
                        isUnresolved={isUnresolved}
                        onChange={(nextVal) => handleSelectTarget(idx, nextVal)}
                      />

                      {isNew && (
                        <div className="apple-expand grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-xl bg-[#FAF7F2] border border-[#E5D5C3]">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-semibold text-[#6A5545] mb-0.5">
                              Nome no estoque
                            </label>
                            <input
                              type="text"
                              value={row.newName}
                              onChange={(e) => updateRow(idx, { newName: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg apple-input text-xs font-medium text-[#241208]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-[#6A5545] mb-0.5">
                              Unidade
                            </label>
                            <select
                              value={row.unit}
                              onChange={(e) =>
                                updateRow(idx, { unit: e.target.value as Ingredient['unit'] })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg apple-select text-xs font-medium text-[#241208] cursor-pointer"
                            >
                              {UNIT_OPTIONS.map((u) => (
                                <option key={u.value} value={u.value}>
                                  {u.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2 tabular-nums">
                        <div>
                          <label className="block text-[10px] font-semibold text-[#7A6353] mb-0.5">
                            Qtd emb.
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.packagesCount}
                            onChange={(e) => updateRow(idx, { packagesCount: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg apple-input text-xs font-semibold text-[#241208]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#7A6353] mb-0.5">
                            Conteúdo ({row.unit})
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.packageQuantity}
                            onChange={(e) => updateRow(idx, { packageQuantity: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg apple-input text-xs font-semibold text-[#241208]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#7A6353] mb-0.5">
                            Preço un. (R$)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.packageCost}
                            onChange={(e) => updateRow(idx, { packageCost: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg apple-input text-xs font-semibold text-[#241208]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#2E1609]/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs tabular-nums">
            <span className="text-[#7A6353] block text-[11px]">
              {unresolvedIncludedCount > 0
                ? `${unresolvedIncludedCount} item(ns) sem vínculo`
                : `${includedRows.length} item(ns) selecionados`}
            </span>
            <strong className="text-sm text-[#241208]">
              {formatCurrency(selectedTotalCost)}
              {scanResult.totalAmount > 0 && Math.abs(scanResult.totalAmount - selectedTotalCost) > 0.05 && (
                <span className="text-[11px] font-normal text-[#7A6353] ml-1.5">
                  · Cupom {formatCurrency(scanResult.totalAmount)}
                </span>
              )}
            </strong>
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onCancel}
              className="apple-pill-btn px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={unresolvedIncludedCount > 0}
              onClick={handleApply}
              className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Check className="w-3.5 h-3.5 text-[#DDA96D]" />
              <span>Aplicar itens</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function buildInitialRows(
  scanResult: ReceiptScanResult | null,
  ingMap: Map<string, Ingredient>
): ReviewRow[] {
  if (!scanResult) return [];
  return scanResult.items.map((it, idx) => {
    const matched = it.matchedIngredientId ? ingMap.get(it.matchedIngredientId) : undefined;
    const defaultMinAlert = it.unit === 'g' || it.unit === 'ml' ? '500' : '2';
    return {
      key: `scan-row-${idx}-${it.rawName}`,
      include: it.isLikelyIngredient,
      rawName: it.rawName,
      decodedName: it.decodedName,
      targetSelection: matched ? matched.id : '',
      matchedByAlias: it.matchedByAlias,
      confidence: it.confidence,
      isLikelyIngredient: it.isLikelyIngredient,
      newName: it.decodedName,
      unit: matched ? matched.unit : it.unit,
      packagesCount: String(it.packagesCount).replace('.', ','),
      packageQuantity: String(matched ? matched.packageQuantity : it.packageQuantity).replace('.', ','),
      packageCost: it.packageCost.toFixed(2).replace('.', ','),
      minStockAlert: matched ? String(matched.minStockAlert) : defaultMinAlert,
    };
  });
}
