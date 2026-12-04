'use client';

import React, { useState } from 'react';
import { useStore } from '@/context/StoreContext';
import { Ingredient } from '@/types';
import { formatCurrency } from '@/lib/utils';
import { Plus, Minus, Pencil, Trash2, AlertTriangle, X, Search } from 'lucide-react';

export default function AdminEstoquePage() {
  const { ingredients, addIngredient, updateIngredient, deleteIngredient, adjustStock } = useStore();

  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);

  const [name, setName] = useState('');
  const [unit, setUnit] = useState<'g' | 'kg' | 'ml' | 'l' | 'un'>('g');
  const [packageQuantity, setPackageQuantity] = useState('1000');
  const [packageCost, setPackageCost] = useState('10.00');
  const [currentStock, setCurrentStock] = useState('2000');
  const [minStockAlert, setMinStockAlert] = useState('1000');

  const [adjustingItem, setAdjustingItem] = useState<{ item: Ingredient; isAdding: boolean } | null>(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const openNewModal = () => {
    setEditingIngredient(null);
    setName('');
    setUnit('g');
    setPackageQuantity('1000');
    setPackageCost('10.00');
    setCurrentStock('2000');
    setMinStockAlert('1000');
    setIsModalOpen(true);
  };

  const openEditModal = (ing: Ingredient) => {
    setEditingIngredient(ing);
    setName(ing.name);
    setUnit(ing.unit);
    setPackageQuantity(ing.packageQuantity.toString());
    setPackageCost(ing.packageCost.toString());
    setCurrentStock(ing.currentStock.toString());
    setMinStockAlert(ing.minStockAlert.toString());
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
        packageQuantity: pkgQty,
        packageCost: pkgCost,
        currentStock: currStock,
        minStockAlert: minAlert,
      });
    } else {
      addIngredient({
        name: name.trim(),
        unit,
        packageQuantity: pkgQty,
        packageCost: pkgCost,
        currentStock: currStock,
        minStockAlert: minAlert,
      });
    }

    setIsModalOpen(false);
  };

  const handleQuickAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingItem || !adjustQty) return;

    const qty = parseFloat(adjustQty) || 0;
    const delta = adjustingItem.isAdding ? qty : -qty;

    adjustStock(
      adjustingItem.item.id,
      delta,
      adjustReason || (adjustingItem.isAdding ? 'Compra de Reposição' : 'Consumo / Quebra')
    );

    setAdjustingItem(null);
    setAdjustQty('');
    setAdjustReason('');
  };

  const filtered = ingredients.filter((i) =>
    i.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Estoque & Insumos
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Controle de matéria-prima, custo unitário e alertas de reposição.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewModal}
          className="px-4.5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] self-start sm:self-auto cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
          <span>Novo Insumo</span>
        </button>
      </div>

      {/* Search */}
      <div className="relative w-full max-w-md">
        <Search className="w-4 h-4 text-[#9A8472] absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Buscar ingrediente ou embalagem..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 rounded-full apple-input text-xs sm:text-sm text-[#241208] placeholder:text-[#A38E7C]"
        />
      </div>

      {/* Table */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left border-collapse text-xs">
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
                const isLow = item.currentStock <= item.minStockAlert;

                return (
                  <tr key={item.id} className="hover:bg-[#FAF7F2]/60 transition-colors">
                    <td className="px-5 py-4 font-semibold text-[#241208]">
                      <div className="text-[13px]">{item.name}</div>
                      <span className="text-[11px] text-[#9A8472] font-normal tabular-nums">
                        Mínimo: {item.minStockAlert} {item.unit}
                      </span>
                    </td>
                    <td className="px-5 py-4 tabular-nums">
                      <div className="font-medium text-[#241208]">{formatCurrency(item.packageCost)}</div>
                      <span className="text-[11px] text-[#9A8472]">
                        Pct {item.packageQuantity} {item.unit}
                      </span>
                    </td>
                    <td className="px-5 py-4 font-mono font-medium text-[#241208] tabular-nums">
                      {formatCurrency(item.costPerUnit)} / {item.unit}
                    </td>
                    <td className="px-5 py-4 tabular-nums">
                      <span className="text-sm font-semibold text-[#241208]">
                        {item.currentStock.toLocaleString('pt-BR')}
                      </span>{' '}
                      <span className="text-xs text-[#8E7765]">{item.unit}</span>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      {isLow ? (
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
                          title="Dar baixa / Quebra"
                          className="px-2.5 py-1.5 rounded-full bg-[#FAF2E6] hover:bg-[#EFE1CE] text-[#8A5A2B] font-medium text-[11px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <Minus className="w-3 h-3 shrink-0" />
                          <span>Baixa</span>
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
                          onClick={() => {
                            if (confirm(`Excluir insumo "${item.name}"?`)) deleteIngredient(item.id);
                          }}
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

      {/* Modal Insumo */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-[26px] shadow-[0_24px_64px_rgba(22,11,5,0.3)] border border-[#2E1609]/[0.08] overflow-hidden p-6 space-y-4">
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
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs sm:text-sm text-[#241208]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">Unidade</label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as 'g' | 'kg' | 'ml' | 'l' | 'un')}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  >
                    <option value="g">Gramas (g)</option>
                    <option value="kg">Quilos (kg)</option>
                    <option value="ml">Mililitros (ml)</option>
                    <option value="l">Litros (l)</option>
                    <option value="un">Unidades (un)</option>
                  </select>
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
                    required
                    placeholder="Ex: 7.50"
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
                    required
                    placeholder="Ex: 3950"
                    value={currentStock}
                    onChange={(e) => setCurrentStock(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208] tabular-nums"
                  />
                </div>
              </div>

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

      {/* Modal Ajuste Rápido */}
      {adjustingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-[26px] shadow-[0_24px_64px_rgba(22,11,5,0.3)] border border-[#2E1609]/[0.08] p-6 space-y-4">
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
    </div>
  );
}
