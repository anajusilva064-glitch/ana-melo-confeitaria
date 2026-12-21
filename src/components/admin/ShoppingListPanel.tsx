'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Ingredient, ShoppingListCategory, ShoppingListItem } from '@/types';
import {
  SHOPPING_CATEGORY_LABELS,
  inferShoppingCategory,
} from '@/lib/starter-ingredients';
import AppleSelect from '@/components/ui/AppleSelect';
import {
  Check,
  Copy,
  Plus,
  ShoppingCart,
  Trash2,
  AlertTriangle,
  ArrowUpRight,
  CircleDollarSign,
} from 'lucide-react';

interface ShoppingListPanelProps {
  shoppingList: ShoppingListItem[];
  ingredients: Ingredient[];
  onAddItem: (
    item: Omit<ShoppingListItem, 'id' | 'checked' | 'createdAt' | 'checkedAt'>
  ) => void;
  onAddBatch: (
    items: Array<Omit<ShoppingListItem, 'id' | 'checked' | 'createdAt' | 'checkedAt'>>
  ) => number;
  onToggleItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onClearChecked: () => number;
  onShowToast: (msg: string) => void;
  compact?: boolean;
}

export default function ShoppingListPanel({
  shoppingList,
  ingredients,
  onAddItem,
  onAddBatch,
  onToggleItem,
  onDeleteItem,
  onClearChecked,
  onShowToast,
  compact = false,
}: ShoppingListPanelProps) {
  const [selectedIngredientId, setSelectedIngredientId] = useState('');
  const [itemName, setItemName] = useState('');
  const [quantityLabel, setQuantityLabel] = useState('');
  const [category, setCategory] = useState<ShoppingListCategory>('ingredient');
  const [notes, setNotes] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ShoppingListCategory>('all');
  const [copiedList, setCopiedList] = useState(false);

  const ingredientsById = useMemo(() => {
    const map = new Map<string, Ingredient>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const lowStockIngredients = useMemo(
    () =>
      ingredients.filter(
        (i) =>
          (i.minStockAlert > 0 && i.currentStock <= i.minStockAlert) ||
          (i.currentStock === 0 && i.packageCost > 0)
      ),
    [ingredients]
  );

  const openPriceIngredients = useMemo(
    () => ingredients.filter((i) => (Number(i.packageCost) || 0) <= 0),
    [ingredients]
  );

  const filteredItems = useMemo(() => {
    if (categoryFilter === 'all') return shoppingList;
    return shoppingList.filter((i) => i.category === categoryFilter);
  }, [shoppingList, categoryFilter]);

  const pendingItems = useMemo(
    () => filteredItems.filter((i) => !i.checked),
    [filteredItems]
  );
  const checkedItems = useMemo(
    () => filteredItems.filter((i) => i.checked),
    [filteredItems]
  );

  const totalPending = useMemo(
    () => shoppingList.filter((i) => !i.checked).length,
    [shoppingList]
  );
  const totalChecked = useMemo(
    () => shoppingList.filter((i) => i.checked).length,
    [shoppingList]
  );
  const progressPercent =
    shoppingList.length > 0 ? Math.round((totalChecked / shoppingList.length) * 100) : 0;

  const handleSelectIngredient = (ingId: string) => {
    setSelectedIngredientId(ingId);
    if (!ingId) return;
    const ing = ingredientsById.get(ingId);
    if (!ing) return;
    setItemName(ing.name);
    setCategory(inferShoppingCategory(ing.name));
    if (!quantityLabel.trim()) {
      setQuantityLabel(`1 pct (${ing.packageQuantity} ${ing.unit})`);
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = itemName.trim();
    if (!cleanName) return;

    onAddItem({
      name: cleanName,
      ingredientId: selectedIngredientId || undefined,
      quantityLabel: quantityLabel.trim() || undefined,
      category,
      notes: notes.trim() || undefined,
    });

    setSelectedIngredientId('');
    setItemName('');
    setQuantityLabel('');
    setNotes('');
    onShowToast(`"${cleanName}" adicionado à lista de compras.`);
  };

  const handlePullLowStock = () => {
    if (lowStockIngredients.length === 0) {
      onShowToast('Nenhum item com estoque baixo no momento.');
      return;
    }
    const added = onAddBatch(
      lowStockIngredients.map((ing) => ({
        name: ing.name,
        ingredientId: ing.id,
        quantityLabel:
          ing.minStockAlert > ing.currentStock
            ? `${Math.ceil((ing.minStockAlert - ing.currentStock) / Math.max(1, ing.packageQuantity))} pct`
            : `1 pct (${ing.packageQuantity} ${ing.unit})`,
        category: inferShoppingCategory(ing.name),
        notes: `Saldo atual: ${ing.currentStock.toLocaleString('pt-BR')} ${ing.unit}`,
      }))
    );
    if (added > 0) {
      onShowToast(`${added} item(ns) com estoque baixo adicionado(s) ao checklist.`);
    } else {
      onShowToast('Todos os itens com estoque baixo já estão na sua lista.');
    }
  };

  const handlePullOpenPrice = () => {
    if (openPriceIngredients.length === 0) {
      onShowToast('Todos os insumos já possuem preço cadastrado.');
      return;
    }
    const added = onAddBatch(
      openPriceIngredients.map((ing) => ({
        name: ing.name,
        ingredientId: ing.id,
        quantityLabel: `1 pct (${ing.packageQuantity} ${ing.unit})`,
        category: inferShoppingCategory(ing.name),
        notes: 'Anotar preço na compra',
      }))
    );
    if (added > 0) {
      onShowToast(`${added} item(ns) com preço em aberto adicionado(s) à lista.`);
    } else {
      onShowToast('Todos os itens com preço em aberto já estão na lista.');
    }
  };

  const handleCopyForWhatsApp = async () => {
    const uncheckedAll = shoppingList.filter((i) => !i.checked);
    if (uncheckedAll.length === 0) {
      onShowToast('Não há itens pendentes para copiar.');
      return;
    }
    const order: ShoppingListCategory[] = ['ingredient', 'packaging', 'disposables', 'other'];
    const lines: string[] = ['*Lista de Compras — Ana Melo Confeitaria*', ''];
    for (const cat of order) {
      const group = uncheckedAll.filter((i) => i.category === cat);
      if (group.length === 0) continue;
      lines.push(`*${SHOPPING_CATEGORY_LABELS[cat]}*`);
      for (const item of group) {
        const qty = item.quantityLabel ? ` — ${item.quantityLabel}` : '';
        const obs = item.notes ? ` (${item.notes})` : '';
        lines.push(`- ${item.name}${qty}${obs}`);
      }
      lines.push('');
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n').trim());
      setCopiedList(true);
      onShowToast('Lista de compras copiada para colar no WhatsApp.');
      setTimeout(() => setCopiedList(false), 2500);
    } catch {
      onShowToast('Não foi possível copiar automaticamente.');
    }
  };

  const handleClearChecked = () => {
    const removed = onClearChecked();
    if (removed > 0) {
      onShowToast(`${removed} item(ns) comprado(s) removido(s) da lista.`);
    }
  };

  return (
    <div className="apple-card rounded-[24px] overflow-hidden">
      {/* Cabeçalho */}
      <div className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <ShoppingCart className="w-4 h-4 text-[#9B6B36]" />
            <h2 className="text-sm font-semibold text-[#241208]">
              Lista de Compras (Checklist)
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-[#EFE6DA] text-[#5E4A3B] text-[10.5px] font-semibold tabular-nums">
              {totalPending} pendente(s)
            </span>
            {totalChecked > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[10.5px] font-semibold tabular-nums">
                {totalChecked} no carrinho
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#7A6353]">
            Sincronizada em tempo real entre o celular e o computador. Marque os itens enquanto faz as compras.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {lowStockIngredients.length > 0 && (
            <button
              type="button"
              onClick={handlePullLowStock}
              className="apple-pill-btn px-3 py-1.5 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              title="Adiciona automaticamente todos os insumos com estoque abaixo do mínimo"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              <span>Puxar estoque baixo ({lowStockIngredients.length})</span>
            </button>
          )}

          {openPriceIngredients.length > 0 && (
            <button
              type="button"
              onClick={handlePullOpenPrice}
              className="apple-pill-btn px-3 py-1.5 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              title="Adiciona itens cadastrados com preço ainda em aberto"
            >
              <CircleDollarSign className="w-3.5 h-3.5 text-[#9B6B36]" />
              <span>Puxar em aberto ({openPriceIngredients.length})</span>
            </button>
          )}

          {totalPending > 0 && (
            <button
              type="button"
              onClick={handleCopyForWhatsApp}
              className="apple-pill-btn px-3 py-1.5 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedList ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#7A6353]" />
              )}
              <span>{copiedList ? 'Copiada!' : 'Copiar lista'}</span>
            </button>
          )}

          <Link
            href="/admin/financeiro"
            className="px-3 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
            title="Ir para o Financeiro para registrar a notinha e atualizar estoque + preços automaticamente"
          >
            <span>Lançar notinha</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#DDA96D]" />
          </Link>
        </div>
      </div>

      {/* Barra de progresso das compras */}
      {shoppingList.length > 0 && (
        <div className="h-1 bg-[#F2EBE2] w-full overflow-hidden">
          <div
            className="h-full bg-emerald-600 transition-all duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}

      <div className="p-4 sm:p-5 space-y-4">
        {/* Formulário de adição rápida */}
        <form onSubmit={handleAddSubmit} className="space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
            <div className="md:col-span-4">
              <AppleSelect
                searchable
                size="sm"
                value={selectedIngredientId}
                onChange={handleSelectIngredient}
                placeholder="Escolher do estoque (opcional)..."
                options={[
                  { value: '', label: 'Item avulso (digitar livremente)' },
                  ...ingredients.map((i) => ({
                    value: i.id,
                    label: i.name,
                    hint:
                      i.packageCost <= 0
                        ? 'Preço em aberto'
                        : `Saldo: ${i.currentStock.toLocaleString('pt-BR')} ${i.unit}`,
                  })),
                ]}
              />
            </div>

            <div className="md:col-span-4">
              <input
                type="text"
                required
                placeholder="Nome do item (ex: Leite condensado, Luvas...)"
                value={itemName}
                onChange={(e) => {
                  setItemName(e.target.value);
                  if (!selectedIngredientId) {
                    setCategory(inferShoppingCategory(e.target.value));
                  }
                }}
                className="w-full px-3.5 py-2 rounded-xl apple-input text-xs text-[#241208] placeholder:text-[#A38E7C]"
              />
            </div>

            <div className="md:col-span-2">
              <input
                type="text"
                placeholder="Qtd (ex: 2 pct)"
                value={quantityLabel}
                onChange={(e) => setQuantityLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl apple-input text-xs text-[#241208] placeholder:text-[#A38E7C]"
              />
            </div>

            <div className="md:col-span-2">
              <AppleSelect
                size="sm"
                value={category}
                onChange={(v) => setCategory(v as ShoppingListCategory)}
                options={[
                  { value: 'ingredient', label: 'Insumos' },
                  { value: 'packaging', label: 'Embalagens' },
                  { value: 'disposables', label: 'Descartáveis' },
                  { value: 'other', label: 'Outros' },
                ]}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="Observação opcional (ex: marca preferida, Atacadão, conferir preço...)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="flex-1 px-3.5 py-2 rounded-xl apple-input text-xs text-[#241208] placeholder:text-[#A38E7C]"
            />
            <button
              type="submit"
              className="px-4.5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-all active:scale-[0.98]"
            >
              <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
              <span>Adicionar ao Checklist</span>
            </button>
          </div>
        </form>

        {/* Filtros de categoria */}
        {shoppingList.length > 0 && (
          <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-[#2E1609]/[0.06]">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: `Todos (${shoppingList.length})` },
                  { id: 'ingredient', label: 'Insumos' },
                  { id: 'packaging', label: 'Embalagens' },
                  { id: 'disposables', label: 'Descartáveis' },
                  { id: 'other', label: 'Outros' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                    categoryFilter === tab.id
                      ? 'bg-[#241208] text-white border-[#241208]'
                      : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {totalChecked > 0 && (
              <button
                type="button"
                onClick={handleClearChecked}
                className="text-[11px] font-semibold text-rose-700 hover:text-rose-800 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Limpar comprados ({totalChecked})</span>
              </button>
            )}
          </div>
        )}

        {/* Checklist */}
        {shoppingList.length === 0 ? (
          <div className="py-8 px-4 text-center space-y-2 rounded-2xl bg-[#FAF7F2]/60 border border-dashed border-[#D8C5B0]">
            <ShoppingCart className="w-7 h-7 text-[#C69255]/70 mx-auto" />
            <p className="text-xs font-semibold text-[#241208]">
              Sua lista de compras está vazia
            </p>
            <p className="text-[11px] text-[#7A6353] max-w-md mx-auto">
              Adicione itens acima, clique em <strong>Puxar estoque baixo</strong> ou use o botão de carrinho durante a conferência do Inventário.
            </p>
          </div>
        ) : (
          <div className={`space-y-3 ${compact ? 'max-h-[380px] overflow-y-auto pr-1' : ''}`}>
            {/* Itens A Comprar */}
            {pendingItems.length > 0 && (
              <div className="space-y-1.5">
                {pendingItems.map((item) => {
                  const linked = item.ingredientId ? ingredientsById.get(item.ingredientId) : null;
                  return (
                    <div
                      key={item.id}
                      className="group p-3 rounded-2xl border border-[#2E1609]/[0.08] bg-[#FFFDFA] hover:border-[#C69255]/50 transition-colors flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleItem(item.id)}
                        className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span className="mt-0.5 w-5 h-5 rounded-full border-2 border-[#C69255] bg-white group-hover:bg-[#FAF2E6] flex items-center justify-center shrink-0 transition-colors" />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs sm:text-[13px] font-semibold text-[#241208]">
                              {item.name}
                            </span>
                            {item.quantityLabel && (
                              <span className="px-2 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#8A5A2B] text-[10.5px] font-semibold">
                                {item.quantityLabel}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#2E1609]/[0.07] text-[#7A6353] text-[10px] font-medium">
                              {SHOPPING_CATEGORY_LABELS[item.category]}
                            </span>
                          </div>
                          {(item.notes || linked) && (
                            <div className="text-[11px] text-[#7A6353] flex items-center gap-2 flex-wrap">
                              {item.notes && <span>{item.notes}</span>}
                              {linked && linked.packageCost <= 0 && (
                                <span className="text-amber-700 font-medium">
                                  · Preço em aberto no estoque
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        aria-label={`Remover ${item.name} da lista`}
                        className="p-1.5 rounded-full text-[#9A8472] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Itens Comprados / No Carrinho */}
            {checkedItems.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[#2E1609]/[0.06]">
                <span className="text-[10.5px] uppercase tracking-[0.06em] font-semibold text-[#8E7765] block px-1">
                  No carrinho / Comprados ({checkedItems.length})
                </span>
                {checkedItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 px-3 rounded-2xl border border-emerald-200/70 bg-emerald-50/40 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleItem(item.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3 stroke-[2.75]" />
                      </span>
                      <div className="min-w-0 flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-[#6A5545] line-through">
                          {item.name}
                        </span>
                        {item.quantityLabel && (
                          <span className="text-[10.5px] text-[#8E7765] line-through">
                            {item.quantityLabel}
                          </span>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      aria-label={`Remover ${item.name}`}
                      className="p-1.5 rounded-full text-[#9A8472] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
