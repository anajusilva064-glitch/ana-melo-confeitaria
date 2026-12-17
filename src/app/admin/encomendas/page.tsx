'use client';

import React, { useState } from 'react';
import { useStore } from '@/context/StoreContext';
import { CustomOrderOption, CustomOptionType } from '@/types';
import { formatCurrency } from '@/lib/utils';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Plus, Pencil, Trash2, Check, X } from 'lucide-react';

const tabs: { type: CustomOptionType; label: string }[] = [
  { type: 'sweet_gourmet', label: 'Doces Gourmet (R$ 180/cento)' },
  { type: 'sweet_traditional', label: 'Doces Tradicionais (R$ 140/cento)' },
  { type: 'sweet_fine', label: 'Doces Finos' },
  { type: 'filling', label: 'Recheios de Bolo' },
  { type: 'topping', label: 'Decorações de Bolo' },
  { type: 'dough', label: 'Massas de Bolo' },
  { type: 'size', label: 'Tamanhos de Bolo' },
  { type: 'wrapper', label: 'Forminhas Especiais' },
  { type: 'extra', label: 'Adicionais & Topos' },
];

export default function AdminEncomendasPage() {
  const { customOptions, addCustomOption, updateCustomOption, deleteCustomOption } = useStore();

  const [activeTab, setActiveTab] = useState<CustomOptionType>('sweet_gourmet');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingOption, setEditingOption] = useState<CustomOrderOption | null>(null);
  const [pendingDeleteOption, setPendingDeleteOption] = useState<CustomOrderOption | null>(null);

  // Form
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [extraPrice, setExtraPrice] = useState('0');

  const filteredOptions = customOptions.filter((o) => o.type === activeTab);

  const openNewModal = () => {
    setEditingOption(null);
    setName('');
    setDescription('');
    setExtraPrice('0');
    setIsModalOpen(true);
  };

  const openEditModal = (opt: CustomOrderOption) => {
    setEditingOption(opt);
    setName(opt.name);
    setDescription(opt.description || '');
    setExtraPrice(opt.extraPrice.toString());
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const price = parseFloat(extraPrice.replace(',', '.')) || 0;

    if (editingOption) {
      updateCustomOption(editingOption.id, {
        name: name.trim(),
        description: description.trim() || undefined,
        extraPrice: price,
      });
    } else {
      addCustomOption({
        type: activeTab,
        name: name.trim(),
        description: description.trim() || undefined,
        extraPrice: price,
        isAvailable: true,
      });
    }

    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Sabores & Opções
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Sabores de doces tradicionais, gourmet, finos, massas e recheios disponíveis no montador.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewModal}
          className="px-4.5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] self-start sm:self-auto cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
          <span>Novo Sabor / Opção</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.type;
          const count = customOptions.filter((o) => o.type === tab.type).length;

          return (
            <button
              key={tab.type}
              type="button"
              onClick={() => setActiveTab(tab.type)}
              className={`px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#241208] text-white shadow-[0_4px_12px_rgba(36,18,8,0.18)]'
                  : 'bg-white hover:bg-[#FAF7F2] text-[#665141] border border-[#2E1609]/[0.08]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                  isActive ? 'bg-white/20 text-white' : 'bg-[#FAF7F2] text-[#8E7765]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Options Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredOptions.map((opt) => (
          <div
            key={opt.id}
            className="p-5 rounded-[22px] apple-card apple-card-hover flex flex-col justify-between space-y-4"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-serif text-[15px] sm:text-base font-semibold text-[#241208]">
                  {opt.name}
                </h3>
                <span className="text-xs font-semibold text-[#9B6B36] tabular-nums shrink-0">
                  {opt.extraPrice > 0 ? `+ ${formatCurrency(opt.extraPrice)}` : 'Incluso'}
                </span>
              </div>
              {opt.description && (
                <p className="text-xs text-[#7A6353] mt-1.5 leading-relaxed">
                  {opt.description}
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-[#2E1609]/[0.06] flex items-center justify-between">
              <button
                type="button"
                onClick={() => updateCustomOption(opt.id, { isAvailable: !opt.isAvailable })}
                className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer ${
                  opt.isAvailable ? 'text-emerald-700' : 'text-[#9A8472]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    opt.isAvailable ? 'bg-emerald-500' : 'bg-stone-300'
                  }`}
                />
                <span>{opt.isAvailable ? 'Disponível' : 'Pausado'}</span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditModal(opt)}
                  className="p-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#241208] border border-[#2E1609]/[0.07] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDeleteOption(opt)}
                  className="p-1.5 rounded-full bg-[#FAF7F2] hover:bg-rose-50 text-[#8E7765] hover:text-rose-600 border border-[#2E1609]/[0.07] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Modal Nova / Editar Opção */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1108]/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden p-6 space-y-4 border border-[#E8D5C4]">
            <div className="flex items-center justify-between border-b border-[#E8D5C4] pb-3">
              <h3 className="font-serif text-base font-bold text-[#3D1F0D]">
                {editingOption ? 'Editar Opção / Sabor' : `Novo Item em ${tabs.find((t) => t.type === activeTab)?.label}`}
              </h3>
              <button onClick={() => setIsModalOpen(false)}>
                <X className="w-4 h-4 text-[#7A5A43]" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#3D1F0D] mb-1">Nome do Sabor ou Opção *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Brigadeiro de Pistache com Crocante"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#3D1F0D]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#3D1F0D] mb-1">Descrição</label>
                <input
                  type="text"
                  placeholder="Ex: Feito com pasta pura italiana de pistache"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#3D1F0D]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#3D1F0D] mb-1">
                  Acréscimo no Valor (R$)
                </label>
                <input
                  type="text"
                  placeholder="0.00"
                  value={extraPrice}
                  onChange={(e) => setExtraPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#3D1F0D]"
                />
                <span className="text-[10px] text-[#A68F7B] mt-1 block">
                  Coloque 0 se este sabor já fizer parte do valor padrão do pacote.
                </span>
              </div>

              <div className="pt-3 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-[#3D1F0D] hover:bg-[#2C1407] text-[#FAF7F3] font-semibold text-xs sm:text-sm shadow-xs"
                >
                  {editingOption ? 'Salvar Alteração' : 'Criar Opção'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#FAF7F3] text-[#5A3821] font-semibold text-xs"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteOption)}
        variant="danger"
        title={pendingDeleteOption ? `Excluir "${pendingDeleteOption.name}"?` : ''}
        description="Esta opção será removida do catálogo de personalização de encomendas."
        confirmLabel="Excluir opção"
        onConfirm={() => {
          if (!pendingDeleteOption) return;
          deleteCustomOption(pendingDeleteOption.id);
          setPendingDeleteOption(null);
        }}
        onCancel={() => setPendingDeleteOption(null)}
      />
    </div>
  );
}
