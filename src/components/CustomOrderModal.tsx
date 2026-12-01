'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { X, Check, ShoppingBag, Plus, Minus } from 'lucide-react';
import { CustomOrderOption } from '@/types';

type SelectedSweetItem = {
  id: string;
  name: string;
  type: CustomOrderOption['type'];
  qty: number;
  unitPrice: number;
};

/**
 * Retorna o preço unitário real de cada sabor conforme a sua linha:
 * - Tradicional: R$ 1,40/un
 * - Gourmet: R$ 1,80/un
 * - Doce Fino: preço individual da opção (mínimo/padrão R$ 3,50/un)
 */
function getSweetUnitPrice(flavor: CustomOrderOption): number {
  if (flavor.type === 'sweet_traditional') {
    return 1.4 + (flavor.extraPrice > 0 ? flavor.extraPrice : 0);
  }
  if (flavor.type === 'sweet_gourmet') {
    return 1.8 + (flavor.extraPrice > 0 ? flavor.extraPrice : 0);
  }
  if (flavor.type === 'sweet_fine') {
    return flavor.extraPrice > 0 ? flavor.extraPrice : 3.5;
  }
  return flavor.extraPrice > 0 ? flavor.extraPrice : 1.8;
}

export default function CustomOrderModal() {
  const {
    isCustomModalOpen,
    setIsCustomModalOpen,
    customizingProduct,
    customOptions,
    addToCart,
  } = useStore();

  const isSweetOrder =
    customizingProduct?.productType === 'sweets' ||
    customizingProduct?.name.toLowerCase().includes('doce') ||
    customizingProduct?.name.toLowerCase().includes('cento');

  // Estado para Bolos
  const [selectedSizeId, setSelectedSizeId] = useState<string>('');
  const [selectedDoughId, setSelectedDoughId] = useState<string>('');
  const [selectedFillingIds, setSelectedFillingIds] = useState<string[]>([]);
  const [selectedToppingId, setSelectedToppingId] = useState<string>('');
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>([]);
  const [cakeMessage, setCakeMessage] = useState<string>('');

  // Estado para Doces de Festa
  const [targetSweetUnits, setTargetSweetUnits] = useState<number>(100);
  const [selectedSweetFlavors, setSelectedSweetFlavors] = useState<SelectedSweetItem[]>([]);
  const [selectedWrapperId, setSelectedWrapperId] = useState<string>('');
  const [sweetNotes, setSweetNotes] = useState<string>('');
  const [activeSweetTab, setActiveSweetTab] = useState<'all' | 'traditional' | 'gourmet' | 'fine'>('all');

  // Opções de Bolo
  const cakeSizes = useMemo(() => customOptions.filter((o) => o.type === 'size' && o.isAvailable), [customOptions]);
  const doughs = useMemo(() => customOptions.filter((o) => o.type === 'dough' && o.isAvailable), [customOptions]);
  const fillings = useMemo(() => customOptions.filter((o) => o.type === 'filling' && o.isAvailable), [customOptions]);
  const toppings = useMemo(() => customOptions.filter((o) => o.type === 'topping' && o.isAvailable), [customOptions]);
  const cakeExtras = useMemo(() => customOptions.filter((o) => o.type === 'extra' && o.isAvailable), [customOptions]);

  // Opções de Doces
  const traditionalSweets = useMemo(() => customOptions.filter((o) => o.type === 'sweet_traditional' && o.isAvailable), [customOptions]);
  const gourmetSweets = useMemo(() => customOptions.filter((o) => o.type === 'sweet_gourmet' && o.isAvailable), [customOptions]);
  const fineSweets = useMemo(() => customOptions.filter((o) => o.type === 'sweet_fine' && o.isAvailable), [customOptions]);
  const wrappers = useMemo(() => customOptions.filter((o) => o.type === 'wrapper' && o.isAvailable), [customOptions]);

  // Inicialização ao abrir modal
  useEffect(() => {
    if (isCustomModalOpen) {
      if (cakeSizes.length > 0 && !selectedSizeId) setSelectedSizeId(cakeSizes[0].id);
      if (doughs.length > 0 && !selectedDoughId) setSelectedDoughId(doughs[0].id);
      if (toppings.length > 0 && !selectedToppingId) setSelectedToppingId(toppings[0].id);
      if (fillings.length > 0 && selectedFillingIds.length === 0) setSelectedFillingIds([fillings[0].id]);
      if (wrappers.length > 0 && !selectedWrapperId) setSelectedWrapperId(wrappers[0].id);

      if (customizingProduct) {
        if (customizingProduct.name.includes('50') || customizingProduct.name.includes('Meio')) {
          setTargetSweetUnits(50);
        } else if (customizingProduct.name.includes('25')) {
          setTargetSweetUnits(25);
        } else {
          setTargetSweetUnits(100);
        }
        setSelectedSweetFlavors([]);
        setSweetNotes('');

        const lowerName = customizingProduct.name.toLowerCase();
        if (lowerName.includes('fino')) {
          setActiveSweetTab('fine');
        } else if (lowerName.includes('tradicional')) {
          setActiveSweetTab('traditional');
        } else if (lowerName.includes('gourmet')) {
          setActiveSweetTab('gourmet');
        } else {
          setActiveSweetTab('all');
        }
      }
    }
  }, [isCustomModalOpen, cakeSizes, doughs, toppings, fillings, wrappers, customizingProduct]);

  if (!isCustomModalOpen || !customizingProduct) return null;

  // Cálculo REAL dos doces: cada sabor é somado pelo seu preço unitário real (Tradicional 1,40 / Gourmet 1,80 / Fino 3,50+)
  const currentTotalSweetUnits = selectedSweetFlavors.reduce((sum, item) => sum + item.qty, 0);
  const sweetsSubtotal = selectedSweetFlavors.reduce(
    (sum, item) => sum + item.qty * item.unitPrice,
    0
  );

  const wrapperOption = wrappers.find((w) => w.id === selectedWrapperId);
  const wrapperExtra =
    wrapperOption && wrapperOption.extraPrice > 0 && currentTotalSweetUnits > 0
      ? wrapperOption.extraPrice * Math.max(1, Math.round(currentTotalSweetUnits / 100))
      : 0;

  const sweetTotalPrice = Math.round((sweetsSubtotal + wrapperExtra) * 100) / 100;

  // Preço para Bolos
  const basePrice = customizingProduct.price;
  const sizeOption = cakeSizes.find((s) => s.id === selectedSizeId);
  const doughOption = doughs.find((d) => d.id === selectedDoughId);
  const toppingOption = toppings.find((t) => t.id === selectedToppingId);
  const cakeFillingsExtra = selectedFillingIds.reduce((sum, id) => {
    const f = fillings.find((item) => item.id === id);
    return sum + (f?.extraPrice || 0);
  }, 0);
  const cakeExtrasPrice = selectedExtraIds.reduce((sum, id) => {
    const e = cakeExtras.find((item) => item.id === id);
    return sum + (e?.extraPrice || 0);
  }, 0);

  const cakeTotalPrice =
    basePrice +
    (sizeOption?.extraPrice || 0) +
    (doughOption?.extraPrice || 0) +
    (toppingOption?.extraPrice || 0) +
    cakeFillingsExtra +
    cakeExtrasPrice;

  const finalPrice = isSweetOrder ? sweetTotalPrice : cakeTotalPrice;

  // Atualizar quantidade de cada sabor (de 5 em 5 ou +25)
  const handleUpdateSweetQty = (flavor: CustomOrderOption, delta: number) => {
    const unitPrice = getSweetUnitPrice(flavor);
    const existing = selectedSweetFlavors.find((f) => f.id === flavor.id);

    if (!existing && delta > 0) {
      setSelectedSweetFlavors([
        ...selectedSweetFlavors,
        { id: flavor.id, name: flavor.name, type: flavor.type, qty: delta, unitPrice },
      ]);
      return;
    }

    if (existing) {
      const newQty = existing.qty + delta;
      if (newQty <= 0) {
        setSelectedSweetFlavors(selectedSweetFlavors.filter((f) => f.id !== flavor.id));
      } else {
        setSelectedSweetFlavors(
          selectedSweetFlavors.map((f) =>
            f.id === flavor.id ? { ...f, qty: newQty, unitPrice } : f
          )
        );
      }
    }
  };

  const handleRemoveSweetFlavor = (flavorId: string) => {
    setSelectedSweetFlavors(selectedSweetFlavors.filter((f) => f.id !== flavorId));
  };

  // Ações de Bolo
  const toggleFilling = (id: string) => {
    if (selectedFillingIds.includes(id)) {
      if (selectedFillingIds.length > 1) setSelectedFillingIds(selectedFillingIds.filter((i) => i !== id));
    } else {
      if (selectedFillingIds.length < 2) setSelectedFillingIds([...selectedFillingIds, id]);
      else setSelectedFillingIds([selectedFillingIds[0], id]);
    }
  };

  const toggleCakeExtra = (id: string) => {
    if (selectedExtraIds.includes(id)) setSelectedExtraIds(selectedExtraIds.filter((i) => i !== id));
    else setSelectedExtraIds([...selectedExtraIds, id]);
  };

  const handleConfirm = () => {
    if (isSweetOrder) {
      if (currentTotalSweetUnits === 0) {
        alert('Escolha pelo menos um sabor de doce para continuar.');
        return;
      }

      if (currentTotalSweetUnits < 25) {
        const proceed = confirm(
          `Você selecionou ${currentTotalSweetUnits} doces (o mínimo sugerido é 25 unidades). Deseja adicionar mesmo assim por ${formatCurrency(sweetTotalPrice)}?`
        );
        if (!proceed) return;
      }

      // Nome resumido baseado nas linhas escolhidas
      const typesUsed = new Set(selectedSweetFlavors.map((f) => f.type));
      let packageTitle = 'Encomenda de Doces';
      if (typesUsed.size === 1) {
        if (typesUsed.has('sweet_traditional')) packageTitle = 'Doces Tradicionais';
        else if (typesUsed.has('sweet_gourmet')) packageTitle = 'Doces Gourmet';
        else if (typesUsed.has('sweet_fine')) packageTitle = 'Doces Finos';
      } else {
        packageTitle = 'Doces Sortidos';
      }

      addToCart({
        productId: customizingProduct.id,
        productName: `${packageTitle} (${currentTotalSweetUnits} un)`,
        quantity: 1,
        unitPrice: sweetTotalPrice,
        totalPrice: sweetTotalPrice,
        customDetails: {
          sweetPackageSize: `${currentTotalSweetUnits} unidades`,
          selectedFlavors: selectedSweetFlavors.map(
            (f) => `${f.qty}x ${f.name} (${formatCurrency(f.unitPrice)}/un)`
          ),
          wrapperType: wrapperOption?.name,
          extras: sweetNotes.trim() ? [sweetNotes.trim()] : undefined,
        },
      });
    } else {
      const selectedFillingsNames = selectedFillingIds
        .map((id) => fillings.find((f) => f.id === id)?.name)
        .filter(Boolean) as string[];

      const selectedExtrasNames = selectedExtraIds
        .map((id) => cakeExtras.find((e) => e.id === id)?.name)
        .filter(Boolean) as string[];

      addToCart({
        productId: customizingProduct.id,
        productName: customizingProduct.name,
        quantity: 1,
        unitPrice: cakeTotalPrice,
        totalPrice: cakeTotalPrice,
        customDetails: {
          size: sizeOption?.name,
          dough: doughOption?.name,
          fillings: selectedFillingsNames,
          topping: toppingOption?.name,
          extras: selectedExtrasNames,
          cakeMessage: cakeMessage.trim() || undefined,
        },
      });
    }

    setIsCustomModalOpen(false);
  };

  // Card de Sabor otimizado para toque no celular
  const renderSweetFlavorCard = (flavor: CustomOrderOption) => {
    const selectedItem = selectedSweetFlavors.find((f) => f.id === flavor.id);
    const qty = selectedItem?.qty || 0;
    const isSelected = qty > 0;
    const unitPrice = getSweetUnitPrice(flavor);

    return (
      <div
        key={flavor.id}
        className={`p-3 rounded-xl border transition-all flex flex-col justify-between gap-2.5 ${
          isSelected
            ? 'border-[#2E1609] bg-[#FAF7F3] ring-1 ring-[#2E1609]/80'
            : 'border-stone-200 bg-white hover:border-[#D5BFA8]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs sm:text-sm font-semibold text-[#2E1609] leading-snug">
              {flavor.name}
            </div>
            {flavor.description && (
              <p className="text-[11px] text-stone-500 line-clamp-2 leading-snug">
                {flavor.description}
              </p>
            )}
          </div>

          <div className="text-right shrink-0">
            <span className="text-xs font-bold text-[#8A5A2B] tabular-nums block">
              {formatCurrency(unitPrice)}
            </span>
            <span className="text-[10px] text-stone-400 block">/un</span>
          </div>
        </div>

        {/* Controles grandes e fáceis de clicar no celular */}
        <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
          {isSelected ? (
            <>
              <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-stone-200">
                <button
                  type="button"
                  onClick={() => handleUpdateSweetQty(flavor, -5)}
                  className="w-8 h-8 rounded-md bg-stone-50 hover:bg-stone-100 active:scale-95 text-stone-800 flex items-center justify-center cursor-pointer"
                  aria-label="Diminuir 5"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-12 text-center font-bold text-xs text-[#2E1609] tabular-nums select-none">
                  {qty} un
                </span>
                <button
                  type="button"
                  onClick={() => handleUpdateSweetQty(flavor, +5)}
                  className="w-8 h-8 rounded-md bg-[#2E1609] hover:bg-[#4A2810] active:scale-95 text-white flex items-center justify-center cursor-pointer"
                  aria-label="Adicionar 5"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-[#2E1609] tabular-nums">
                  {formatCurrency(qty * unitPrice)}
                </span>
                <button
                  type="button"
                  onClick={() => handleUpdateSweetQty(flavor, +25)}
                  className="px-2 py-1.5 rounded-md bg-white hover:bg-stone-100 border border-stone-200 text-[11px] font-semibold text-stone-700 cursor-pointer"
                >
                  +25
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1.5 w-full">
              <button
                type="button"
                onClick={() => handleUpdateSweetQty(flavor, +5)}
                className="flex-1 h-9 rounded-lg bg-[#FAF7F3] hover:bg-[#2E1609] hover:text-white border border-[#D5BFA8] text-xs font-semibold text-[#2E1609] transition-colors flex items-center justify-center gap-1 cursor-pointer active:scale-98"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>5 un</span>
              </button>
              <button
                type="button"
                onClick={() => handleUpdateSweetQty(flavor, +25)}
                className="h-9 px-3 rounded-lg bg-white hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 transition-colors cursor-pointer active:scale-98"
              >
                +25 un
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/60 backdrop-blur-[2px]">
      <div className="relative w-full sm:max-w-3xl bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[94dvh] sm:max-h-[90vh] flex flex-col">
        {/* Header fixo */}
        <div className="px-4 sm:px-6 py-4 bg-[#2E1609] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-serif text-lg sm:text-xl font-bold truncate">
              {isSweetOrder ? 'Montar doces' : customizingProduct.name}
            </h2>
            <p className="text-[11px] text-[#D8C4B2]">
              {isSweetOrder
                ? 'Tradicional R$ 1,40 · Gourmet R$ 1,80 · Finos a partir de R$ 3,50'
                : 'Escolha tamanho, massa, recheios e cobertura'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsCustomModalOpen(false)}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de resumo dos sabores escolhidos (sempre visível para doces quando há seleção) */}
        {isSweetOrder && selectedSweetFlavors.length > 0 && (
          <div className="px-4 sm:px-6 py-2.5 bg-[#FAF7F3] border-b border-stone-200 shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              {selectedSweetFlavors.map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-stone-200 text-[11px] font-medium text-stone-800 whitespace-nowrap shrink-0"
                >
                  <strong>{item.qty}x</strong> {item.name}
                  <button
                    type="button"
                    onClick={() => handleRemoveSweetFlavor(item.id)}
                    className="text-stone-400 hover:text-rose-600 cursor-pointer"
                    aria-label={`Remover ${item.name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Corpo com rolagem */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1">
          {isSweetOrder ? (
            <>
              {/* Meta sugerida + progresso */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-stone-700">
                    Quantidade desejada (opcional)
                  </span>
                  <span className="text-xs font-semibold text-[#2E1609] tabular-nums">
                    {currentTotalSweetUnits} / {targetSweetUnits} un
                  </span>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                  {[25, 50, 100, 150, 200, 300].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setTargetSweetUnits(qty)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                        targetSweetUnits === qty
                          ? 'bg-[#2E1609] text-white border-[#2E1609]'
                          : 'bg-white text-stone-700 border-stone-200 hover:border-[#C69255]'
                      }`}
                    >
                      {qty} un
                    </button>
                  ))}
                </div>

                <div className="w-full h-1.5 bg-stone-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      currentTotalSweetUnits >= targetSweetUnits ? 'bg-emerald-600' : 'bg-[#C69255]'
                    }`}
                    style={{
                      width: `${Math.min(100, (currentTotalSweetUnits / targetSweetUnits) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              {/* Abas de linha de doces com preço claro */}
              <div className="space-y-4">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {[
                    { id: 'all', label: 'Todos' },
                    { id: 'traditional', label: 'Tradicional · R$ 1,40' },
                    { id: 'gourmet', label: 'Gourmet · R$ 1,80' },
                    { id: 'fine', label: 'Finos · R$ 3,50+' },
                  ].map((tab) => {
                    const isActive = activeSweetTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveSweetTab(tab.id as any)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#2E1609] text-white'
                            : 'bg-stone-100 hover:bg-stone-200/70 text-stone-700'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Tradicionais */}
                {(activeSweetTab === 'all' || activeSweetTab === 'traditional') && traditionalSweets.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-stone-800">Tradicionais</span>
                      <span className="text-xs font-semibold text-[#8A5A2B]">R$ 1,40 / un</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {traditionalSweets.map((flavor) => renderSweetFlavorCard(flavor))}
                    </div>
                  </div>
                )}

                {/* Gourmet */}
                {(activeSweetTab === 'all' || activeSweetTab === 'gourmet') && gourmetSweets.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-stone-800">Gourmet</span>
                      <span className="text-xs font-semibold text-[#8A5A2B]">R$ 1,80 / un</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {gourmetSweets.map((flavor) => renderSweetFlavorCard(flavor))}
                    </div>
                  </div>
                )}

                {/* Doces Finos */}
                {(activeSweetTab === 'all' || activeSweetTab === 'fine') && fineSweets.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-stone-800">Doces Finos</span>
                      <span className="text-xs font-semibold text-[#8A5A2B]">A partir de R$ 3,50 / un</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {fineSweets.map((flavor) => renderSweetFlavorCard(flavor))}
                    </div>
                  </div>
                )}
              </div>

              {/* Forminhas */}
              {wrappers.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-stone-800 block">Forminhas</span>
                  <div className="space-y-1.5">
                    {wrappers.map((wrap) => {
                      const isSelected = selectedWrapperId === wrap.id;
                      return (
                        <button
                          key={wrap.id}
                          type="button"
                          onClick={() => setSelectedWrapperId(wrap.id)}
                          className={`w-full p-3 rounded-xl border flex items-center justify-between text-left cursor-pointer transition-colors ${
                            isSelected
                              ? 'border-[#2E1609] bg-[#FAF7F3] font-semibold'
                              : 'border-stone-200 hover:border-[#C69255]'
                          }`}
                        >
                          <span className="text-xs text-[#2E1609]">{wrap.name}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {wrap.extraPrice > 0 && (
                              <span className="text-xs font-semibold text-[#8A5A2B]">
                                +{formatCurrency(wrap.extraPrice)}/cento
                              </span>
                            )}
                            <span
                              className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                isSelected ? 'border-[#2E1609] bg-[#2E1609] text-white' : 'border-stone-300'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Observações */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Observações (opcional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Cor das forminhas, tema da festa..."
                  value={sweetNotes}
                  onChange={(e) => setSweetNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs focus:outline-hidden focus:border-[#2E1609]"
                />
              </div>
            </>
          ) : (
            /* MONTADOR DE BOLO */
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-800">1. Tamanho</span>
                  <span className="text-[11px] text-stone-400">Obrigatório</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {cakeSizes.map((size) => {
                    const isSelected = selectedSizeId === size.id;
                    return (
                      <button
                        key={size.id}
                        type="button"
                        onClick={() => setSelectedSizeId(size.id)}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-[#2E1609] bg-[#FAF7F3] ring-1 ring-[#2E1609]/80'
                            : 'border-stone-200 hover:border-[#C69255]'
                        }`}
                      >
                        <div className="font-semibold text-xs text-[#2E1609]">{size.name}</div>
                        {size.description && (
                          <div className="text-[11px] text-stone-500 mt-0.5">{size.description}</div>
                        )}
                        {size.extraPrice > 0 && (
                          <div className="text-xs font-bold text-[#8A5A2B] mt-1">
                            + {formatCurrency(size.extraPrice)}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="text-xs font-bold text-stone-800 block">2. Massa</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {doughs.map((dough) => {
                    const isSelected = selectedDoughId === dough.id;
                    return (
                      <button
                        key={dough.id}
                        type="button"
                        onClick={() => setSelectedDoughId(dough.id)}
                        className={`p-3 rounded-xl border flex items-center justify-between text-left cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-[#2E1609] bg-[#FAF7F3]'
                            : 'border-stone-200 hover:border-[#C69255]'
                        }`}
                      >
                        <span className="text-xs font-medium text-[#2E1609]">{dough.name}</span>
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            isSelected ? 'border-[#2E1609] bg-[#2E1609] text-white' : 'border-stone-300'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-800">3. Recheios (até 2)</span>
                  <span className="text-[11px] font-semibold text-stone-500">
                    {selectedFillingIds.length}/2
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {fillings.map((fill) => {
                    const isSelected = selectedFillingIds.includes(fill.id);
                    return (
                      <button
                        key={fill.id}
                        type="button"
                        onClick={() => toggleFilling(fill.id)}
                        className={`p-3 rounded-xl border flex items-center justify-between text-left cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-[#2E1609] bg-[#FAF7F3]'
                            : 'border-stone-200 hover:border-[#C69255]'
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-medium text-[#2E1609]">{fill.name}</div>
                          {fill.extraPrice > 0 && (
                            <span className="text-[10px] text-[#8A5A2B] font-semibold">
                              + {formatCurrency(fill.extraPrice)}
                            </span>
                          )}
                        </div>
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            isSelected ? 'border-[#2E1609] bg-[#2E1609] text-white' : 'border-stone-300'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="text-xs font-bold text-stone-800 block">4. Decoração</span>
                <div className="space-y-1.5">
                  {toppings.map((top) => {
                    const isSelected = selectedToppingId === top.id;
                    return (
                      <button
                        key={top.id}
                        type="button"
                        onClick={() => setSelectedToppingId(top.id)}
                        className={`w-full p-3 rounded-xl border flex items-center justify-between text-left cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-[#2E1609] bg-[#FAF7F3]'
                            : 'border-stone-200 hover:border-[#C69255]'
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-medium text-[#2E1609]">{top.name}</div>
                          {top.description && (
                            <div className="text-[11px] text-stone-500">{top.description}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {top.extraPrice > 0 && (
                            <span className="text-xs font-semibold text-[#8A5A2B]">
                              + {formatCurrency(top.extraPrice)}
                            </span>
                          )}
                          <span
                            className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                              isSelected ? 'border-[#2E1609] bg-[#2E1609] text-white' : 'border-stone-300'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3" />}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                {cakeExtras.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold text-stone-800 block">Adicionais</span>
                    {cakeExtras.map((extra) => {
                      const isSelected = selectedExtraIds.includes(extra.id);
                      return (
                        <button
                          key={extra.id}
                          type="button"
                          onClick={() => toggleCakeExtra(extra.id)}
                          className={`w-full p-3 rounded-xl border flex items-center justify-between text-left cursor-pointer transition-colors ${
                            isSelected
                              ? 'border-[#2E1609] bg-[#FAF7F3]'
                              : 'border-stone-200 hover:border-[#C69255]'
                          }`}
                        >
                          <span className="text-xs font-medium text-[#2E1609]">{extra.name}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {extra.extraPrice > 0 && (
                              <span className="text-xs font-semibold text-[#8A5A2B]">
                                + {formatCurrency(extra.extraPrice)}
                              </span>
                            )}
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                                isSelected ? 'border-[#2E1609] bg-[#2E1609] text-white' : 'border-stone-300'
                              }`}
                            >
                              {isSelected && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Frase / nome no bolo (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Parabéns Helena"
                    value={cakeMessage}
                    onChange={(e) => setCakeMessage(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609]"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Rodapé fixo otimizado para o polegar no celular */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-white border-t border-stone-200 flex items-center justify-between gap-3 shrink-0">
          <div>
            <span className="text-[11px] text-stone-500 block">
              {isSweetOrder
                ? currentTotalSweetUnits > 0
                  ? `${currentTotalSweetUnits} doces selecionados`
                  : 'Escolha os sabores'
                : 'Total'}
            </span>
            <span className="text-lg sm:text-xl font-bold text-[#2E1609] tabular-nums">
              {formatCurrency(finalPrice)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSweetOrder && currentTotalSweetUnits === 0}
            className="px-5 sm:px-6 py-3 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] disabled:opacity-40 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-98 transition-all cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Adicionar</span>
          </button>
        </div>
      </div>
    </div>
  );
}
