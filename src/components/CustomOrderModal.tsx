'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { X, Check, ShoppingBag, Plus, Minus, ChevronDown } from 'lucide-react';
import { CustomOrderOption } from '@/types';
import { RollingCurrency } from '@/components/ui/MotionPrimitives';

const easeOut = [0.22, 1, 0.36, 1] as const;
const softSpring = { type: 'spring' as const, bounce: 0.05, visualDuration: 0.25 };
const panelTransition = { type: 'spring' as const, bounce: 0, visualDuration: 0.3 };
const fadeTransition = { duration: 0.2, ease: easeOut };
const expandTransition = { duration: 0.22, ease: easeOut };

const SWEET_QTY_OPTIONS = [25, 50, 100, 150, 200, 300] as const;
const SWEET_CATEGORY_OPTIONS = [
  { id: 'all' as const, label: 'Todos', hint: 'Todas as linhas' },
  { id: 'traditional' as const, label: 'Tradicional', hint: 'R$ 1,40 / un' },
  { id: 'gourmet' as const, label: 'Gourmet', hint: 'R$ 1,80 / un' },
  { id: 'fine' as const, label: 'Finos', hint: 'A partir de R$ 3,50 / un' },
];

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
  const [expandedFlavorId, setExpandedFlavorId] = useState<string | null>(null);
  const [sweetStep, setSweetStep] = useState<'flavors' | 'review'>('flavors');
  const [cakeStep, setCakeStep] = useState<'build' | 'review'>('build');
  // Rascunho do input: permite campo vazio na digitação (por baixo continua 0)
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [openMenu, setOpenMenu] = useState<'qty' | 'category' | 'wrapper' | null>(null);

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
        setExpandedFlavorId(null);
        setSweetStep('flavors');
        setCakeStep('build');
        setCakeMessage('');
        setSelectedExtraIds([]);
        setQtyDrafts({});
        setOpenMenu(null);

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

  useEffect(() => {
    if (!expandedFlavorId) return;
    const id = window.setTimeout(() => {
      const input = document.querySelector<HTMLInputElement>(
        `input[data-flavor-qty="${expandedFlavorId}"]`
      );
      if (!input) return;
      input.focus();
      input.select();
    }, 40);
    return () => window.clearTimeout(id);
  }, [expandedFlavorId]);

  if (!customizingProduct) return null;

  // Cálculo REAL dos doces: cada sabor é somado pelo seu preço unitário real (Tradicional 1,40 / Gourmet 1,80 / Fino 3,50+)
  const currentTotalSweetUnits = selectedSweetFlavors.reduce((sum, item) => sum + item.qty, 0);
  const sweetsSubtotal = selectedSweetFlavors.reduce(
    (sum, item) => sum + item.qty * item.unitPrice,
    0
  );

  const wrapperOption = wrappers.find((w) => w.id === selectedWrapperId);
  const wrapperExtra =
    wrapperOption && wrapperOption.extraPrice > 0 && currentTotalSweetUnits > 0
      ? Math.round((currentTotalSweetUnits / 100) * wrapperOption.extraPrice * 100) / 100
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

  const clearQtyDraft = (flavorId: string) => {
    setQtyDrafts((prev) => {
      if (prev[flavorId] === undefined) return prev;
      const next = { ...prev };
      delete next[flavorId];
      return next;
    });
  };

  const maxSweetQty = Math.max(1, targetSweetUnits);

  const setSweetQty = (flavor: CustomOrderOption, qty: number) => {
    const unitPrice = getSweetUnitPrice(flavor);
    const nextQty = Math.max(
      0,
      Math.min(maxSweetQty, Math.floor(Number.isFinite(qty) ? qty : 0))
    );

    setSelectedSweetFlavors((prev) => {
      const existing = prev.find((f) => f.id === flavor.id);
      if (nextQty <= 0) {
        return prev.filter((f) => f.id !== flavor.id);
      }
      if (!existing) {
        return [...prev, { id: flavor.id, name: flavor.name, type: flavor.type, qty: nextQty, unitPrice }];
      }
      return prev.map((f) => (f.id === flavor.id ? { ...f, qty: nextQty, unitPrice } : f));
    });
  };

  const handleUpdateSweetQty = (flavor: CustomOrderOption, delta: number) => {
    const existing = selectedSweetFlavors.find((f) => f.id === flavor.id);
    clearQtyDraft(flavor.id);
    setSweetQty(flavor, (existing?.qty || 0) + delta);
  };

  const handleRemoveSweetFlavor = (flavorId: string) => {
    clearQtyDraft(flavorId);
    setSelectedSweetFlavors(selectedSweetFlavors.filter((f) => f.id !== flavorId));
    if (expandedFlavorId === flavorId) setExpandedFlavorId(null);
  };

  const goToSweetReview = () => {
    if (currentTotalSweetUnits === 0) {
      alert('Escolha pelo menos um sabor de doce para continuar.');
      return;
    }
    if (currentTotalSweetUnits < 25) {
      const proceed = confirm(
        `Você selecionou ${currentTotalSweetUnits} doces (o mínimo sugerido é 25 unidades). Deseja continuar mesmo assim?`
      );
      if (!proceed) return;
    }
    setOpenMenu(null);
    setSweetStep('review');
  };

  const goToCakeReview = () => {
    if (!selectedSizeId || !selectedDoughId || selectedFillingIds.length === 0 || !selectedToppingId) {
      alert('Escolha tamanho, massa, recheio e decoração para continuar.');
      return;
    }
    setCakeStep('review');
  };

  const categoryLabel =
    SWEET_CATEGORY_OPTIONS.find((c) => c.id === activeSweetTab)?.label ?? 'Todos';

  const cakeOptionClass = (selected: boolean) =>
    `p-3 rounded-xl border text-left cursor-pointer transition-colors ${
      selected
        ? 'border-[#2E1609] bg-[#FAF7F3] shadow-[0_0_0_1px_#2E1609]'
        : 'border-stone-200 hover:border-[#C69255]'
    }`;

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

  const selectedFillingsNames = selectedFillingIds
    .map((id) => fillings.find((f) => f.id === id)?.name)
    .filter(Boolean) as string[];
  const selectedExtrasNames = selectedExtraIds
    .map((id) => cakeExtras.find((e) => e.id === id)?.name)
    .filter(Boolean) as string[];
  const isCakeReview = !isSweetOrder && cakeStep === 'review';
  const isReviewStep = (isSweetOrder && sweetStep === 'review') || isCakeReview;

  const handleConfirm = () => {
    if (isSweetOrder) {
      if (currentTotalSweetUnits === 0) {
        alert('Escolha pelo menos um sabor de doce para continuar.');
        return;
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

      addToCart(
        {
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
        },
        { startAt: 'cart' }
      );
      setSweetStep('flavors');
    } else {
      addToCart(
        {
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
        },
        { startAt: 'cart' }
      );
      setCakeStep('build');
    }

    setIsCustomModalOpen(false);
  };

  // Card de sabor: colapsado = só o nome; detalhes e seletor só ao expandir
  const renderSweetFlavorCard = (flavor: CustomOrderOption) => {
    const selectedItem = selectedSweetFlavors.find((f) => f.id === flavor.id);
    const qty = selectedItem?.qty || 0;
    const isSelected = qty > 0;
    const isExpanded = expandedFlavorId === flavor.id;
    const unitPrice = getSweetUnitPrice(flavor);

    return (
      <motion.div
        key={flavor.id}
        layout
        transition={{ layout: softSpring }}
        className={`self-start w-full rounded-xl border overflow-hidden ${
          isExpanded
            ? 'border-[#2E1609] bg-[#FAF7F3] shadow-[0_0_0_1px_#2E1609]'
            : isSelected
              ? 'border-[#C69255] bg-[#FFF9F2]'
              : 'border-stone-200 bg-white'
        }`}
        whileHover={!isExpanded ? { borderColor: '#D5BFA8' } : undefined}
      >
        <motion.button
          type="button"
          layout="position"
          onClick={() => setExpandedFlavorId(isExpanded ? null : flavor.id)}
          className={`w-full text-left cursor-pointer px-3.5 ${isExpanded ? 'pt-3 pb-1.5' : 'py-3'}`}
          aria-expanded={isExpanded}
          whileTap={{ scale: 0.99 }}
          transition={fadeTransition}
        >
          <div className="flex items-center justify-between gap-3 min-h-8">
            <span className="min-w-0 text-sm font-semibold text-[#2E1609] leading-snug truncate">
              {flavor.name}
            </span>

            {!isExpanded && (
              <span className="shrink-0 text-right">
                {isSelected ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 tabular-nums">
                    {qty} un
                  </span>
                ) : (
                  <span className="text-[11px] font-medium text-stone-400">escolher</span>
                )}
              </span>
            )}
          </div>
        </motion.button>

        <AnimatePresence initial={false}>
          {isExpanded && (
            <motion.div
              key={`qty-${flavor.id}`}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={expandTransition}
              style={{ overflow: 'hidden' }}
            >
              <div className="px-3.5 pb-3 space-y-2.5">
                <p className="text-[11px] text-stone-500 leading-snug">
                  {flavor.description ? `${flavor.description} · ` : ''}
                  <span className="font-medium text-[#8A5A2B] tabular-nums">
                    {formatCurrency(unitPrice)}/un
                  </span>
                </p>

                <div className="grid grid-cols-3 gap-2 items-center">
                  <div
                    className="col-span-2 grid h-11 grid-cols-3 items-center rounded-full border border-stone-200 bg-white shadow-[0_4px_14px_rgba(46,22,9,0.08)]"
                    role="group"
                    aria-label={`Quantidade de ${flavor.name}`}
                  >
                    <motion.button
                      type="button"
                      onClick={() => handleUpdateSweetQty(flavor, -5)}
                      disabled={qty <= 0}
                      whileTap={{ scale: 0.96 }}
                      transition={fadeTransition}
                      className="flex h-full w-full items-center justify-center text-[#2E1609] disabled:opacity-40 cursor-pointer"
                      aria-label="Diminuir 5"
                    >
                      <Minus className="w-4 h-4" strokeWidth={2} />
                    </motion.button>

                    <label className="relative block h-full w-full cursor-text">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        data-flavor-qty={flavor.id}
                        value={qtyDrafts[flavor.id] !== undefined ? qtyDrafts[flavor.id] : String(qty)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '');
                          if (digits === '') {
                            setQtyDrafts((prev) => ({ ...prev, [flavor.id]: '' }));
                            setSweetQty(flavor, 0);
                            return;
                          }
                          const next = Math.min(maxSweetQty, parseInt(digits, 10) || 0);
                          setQtyDrafts((prev) => ({ ...prev, [flavor.id]: String(next) }));
                          setSweetQty(flavor, next);
                        }}
                        onFocus={(e) => e.target.select()}
                        onBlur={() => clearQtyDraft(flavor.id)}
                        className="absolute inset-0 z-10 h-full w-full cursor-text border-0 bg-transparent px-1 pb-3 text-center text-[15px] font-bold leading-none text-[#2E1609] tabular-nums focus:outline-hidden focus:bg-[#FAF7F3]/80"
                        aria-label={`Quantidade de ${flavor.name} (máx. ${maxSweetQty})`}
                      />
                      <span className="pointer-events-none absolute bottom-1 left-0 right-0 z-0 text-center text-[10px] font-medium leading-none text-stone-400">
                        un
                      </span>
                    </label>

                    <motion.button
                      type="button"
                      onClick={() => handleUpdateSweetQty(flavor, +5)}
                      disabled={qty >= maxSweetQty}
                      whileTap={{ scale: 0.96 }}
                      transition={fadeTransition}
                      className="flex h-full w-full items-center justify-center text-[#2E1609] disabled:opacity-40 cursor-pointer"
                      aria-label="Aumentar 5"
                    >
                      <Plus className="w-4 h-4" strokeWidth={2} />
                    </motion.button>
                  </div>

                  <div className="col-span-1 flex min-w-0 flex-col items-end justify-center gap-0.5 text-right leading-tight">
                    {qty > 0 ? (
                      <>
                        <span className="text-sm font-bold text-[#2E1609] tabular-nums">
                          {formatCurrency(qty * unitPrice)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            handleRemoveSweetFlavor(flavor.id);
                            setExpandedFlavorId(null);
                          }}
                          className="text-[11px] font-semibold text-rose-700 hover:text-rose-800 cursor-pointer"
                        >
                          Remover
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] font-medium text-stone-400 leading-snug">
                        Defina a qtd
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    );
  };

  const progressPercent =
    targetSweetUnits > 0
      ? Math.min(100, (currentTotalSweetUnits / targetSweetUnits) * 100)
      : currentTotalSweetUnits > 0
        ? 100
        : 0;
  const progressComplete = targetSweetUnits > 0 && currentTotalSweetUnits >= targetSweetUnits;

  return (
    <AnimatePresence>
      {isCustomModalOpen && (
    <motion.div
      key="custom-overlay"
      className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end bg-black/60 backdrop-blur-[2px]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={fadeTransition}
      onClick={() => {
        setSweetStep('flavors');
        setCakeStep('build');
        setIsCustomModalOpen(false);
      }}
    >
      <motion.div
        key="custom-panel"
        role="dialog"
        aria-modal="true"
        className="relative w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-none sm:rounded-l-2xl shadow-2xl overflow-hidden h-[94dvh] sm:h-full max-h-[94dvh] sm:max-h-none flex flex-col"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={panelTransition}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header fixo */}
        <div className="bg-[#2E1609] text-white shrink-0">
          <div className="px-4 sm:px-6 pt-4 pb-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-serif text-lg sm:text-xl font-bold truncate">
                {isReviewStep
                  ? 'Revisar montagem'
                  : isSweetOrder
                    ? 'Montar doces'
                    : 'Montar bolo'}
              </h2>
              <p className="text-[11px] text-[#D8C4B2]">
                {isSweetOrder
                  ? sweetStep === 'review'
                    ? `${currentTotalSweetUnits} un · confira antes de ir à sacola`
                    : 'Tradicional R$ 1,40 · Gourmet R$ 1,80 · Finos a partir de R$ 3,50'
                  : cakeStep === 'review'
                    ? `${customizingProduct.name} · confira antes de ir à sacola`
                    : 'Tamanho, massa, recheios e decoração'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSweetStep('flavors');
                setCakeStep('build');
                setIsCustomModalOpen(false);
              }}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Meta + chips ainda no header, logo acima da costura */}
          <AnimatePresence initial={false}>
            {isSweetOrder && sweetStep === 'flavors' && (
              <motion.div
                key="sweet-progress-meta"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={expandTransition}
                style={{ overflow: 'hidden' }}
                className="px-4 sm:px-6"
              >
                <div className="flex items-baseline justify-between gap-2 pb-2">
                  <span className="text-xs font-semibold tabular-nums">
                    {currentTotalSweetUnits} / {targetSweetUnits} un
                  </span>
                  <span className="text-[11px] text-white/65">
                    {progressComplete
                      ? 'meta atingida'
                      : targetSweetUnits > currentTotalSweetUnits
                        ? `faltam ${targetSweetUnits - currentTotalSweetUnits} un`
                        : 'meta opcional'}
                  </span>
                </div>
                <LayoutGroup>
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-3">
                    <AnimatePresence initial={false} mode="popLayout">
                      {selectedSweetFlavors.map((item) => (
                        <motion.span
                          key={item.id}
                          layout
                          initial={{ opacity: 0, scale: 0.96 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          transition={fadeTransition}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/12 border border-white/18 text-[11px] font-medium text-white whitespace-nowrap shrink-0"
                        >
                          <strong>{item.qty}x</strong> {item.name}
                          <button
                            type="button"
                            onClick={() => handleRemoveSweetFlavor(item.id)}
                            className="text-white/70 hover:text-white cursor-pointer"
                            aria-label={`Remover ${item.name}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </motion.span>
                      ))}
                    </AnimatePresence>
                  </div>
                </LayoutGroup>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Barrinha na costura: une header e conteúdo */}
        {isSweetOrder && sweetStep === 'flavors' && (
          <div
            className="relative h-[5px] w-full shrink-0 bg-[#EFE4D8]"
            role="progressbar"
            aria-valuenow={Math.round(progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso da quantidade de doces"
          >
            <motion.div
              className={`absolute inset-y-0 left-0 ${
                progressComplete ? 'bg-emerald-500' : 'bg-emerald-600'
              }`}
              initial={false}
              animate={{ width: `${progressPercent}%` }}
              transition={softSpring}
              style={{
                boxShadow:
                  progressPercent > 0
                    ? '0 0 12px rgba(5, 150, 105, 0.45)'
                    : 'none',
              }}
            />
          </div>
        )}

        {/* Corpo: doces = chrome fixo + só lista rola; bolo = scroll normal */}
        <div className="flex-1 min-h-0 relative flex flex-col">
          {isSweetOrder ? (
            <AnimatePresence mode="wait" initial={false}>
            {sweetStep === 'review' ? (
              <motion.div
                key="review"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={panelTransition}
                className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4"
              >
                <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#2E1609]">
                        Doces montados ({currentTotalSweetUnits} un)
                      </h3>
                      <p className="text-sm font-semibold text-[#8A5A2B] tabular-nums">
                        {formatCurrency(sweetTotalPrice)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSweetFlavors([]);
                        setExpandedFlavorId(null);
                        setOpenMenu(null);
                        setSweetStep('flavors');
                      }}
                      className="text-stone-400 hover:text-rose-600 cursor-pointer"
                      aria-label="Limpar seleção"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="rounded-lg bg-[#FAF7F3] px-3 py-2.5 text-xs text-stone-700 space-y-1 leading-relaxed">
                    <div>
                      <strong className="text-[#2E1609]">Pacote:</strong> {currentTotalSweetUnits} unidades
                    </div>
                    <div>
                      <strong className="text-[#2E1609]">Sabores:</strong>
                      <ul className="mt-1 space-y-0.5">
                        {selectedSweetFlavors.map((f) => (
                          <li key={f.id}>
                            {f.qty}x {f.name} ({formatCurrency(f.unitPrice)}/un)
                          </li>
                        ))}
                      </ul>
                    </div>
                    {wrapperOption && (
                      <div>
                        <strong className="text-[#2E1609]">Forminhas:</strong>{' '}
                        {wrapperOption.name}
                        {wrapperOption.extraPrice > 0
                          ? ` (+${formatCurrency(wrapperOption.extraPrice)}/cento)`
                          : ' (Inclusa)'}
                      </div>
                    )}
                    {sweetNotes.trim() && (
                      <div>
                        <strong className="text-[#2E1609]">Obs:</strong> {sweetNotes.trim()}
                      </div>
                    )}
                  </div>
                </div>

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
              </motion.div>
            ) : (
              <motion.div
                key="flavors"
                initial={{ opacity: 0, x: -14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={panelTransition}
                className="flex flex-1 min-h-0 flex-col"
              >
                {/* Dropdowns ancorados no campo pai */}
                <div className={`shrink-0 px-4 sm:px-6 pt-2.5 pb-2 space-y-2 ${openMenu ? 'relative z-50' : 'relative z-10'}`}>
                  {openMenu && (
                    <button
                      type="button"
                      aria-label="Fechar menu"
                      className="fixed inset-0 z-40 cursor-default"
                      onClick={() => setOpenMenu(null)}
                    />
                  )}

                  <div className="grid grid-cols-2 gap-2 items-start">
                    <div className={`relative ${openMenu === 'qty' ? 'z-50' : 'z-0'}`}>
                      <span className="block text-[11px] font-semibold text-stone-500 mb-1">
                        Quantidade
                      </span>
                      <button
                        type="button"
                        onClick={() => setOpenMenu(openMenu === 'qty' ? null : 'qty')}
                        aria-haspopup="listbox"
                        aria-expanded={openMenu === 'qty'}
                        className={`w-full min-h-10 px-3 rounded-xl border bg-white flex items-center justify-between gap-2 text-left cursor-pointer ${
                          openMenu === 'qty'
                            ? 'border-[#2E1609] ring-1 ring-[#2E1609]/70'
                            : 'border-stone-200 hover:border-[#C69255]'
                        }`}
                      >
                        <span className="text-sm font-semibold text-[#2E1609] tabular-nums">
                          {targetSweetUnits} un
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${
                            openMenu === 'qty' ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      <AnimatePresence>
                        {openMenu === 'qty' && (
                          <motion.div
                            key="menu-qty"
                            role="listbox"
                            initial={{ opacity: 0, y: -2 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -2 }}
                            transition={fadeTransition}
                            className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 rounded-xl border border-stone-200 bg-white shadow-lg max-h-44 overflow-y-auto"
                          >
                            {SWEET_QTY_OPTIONS.map((qty) => {
                              const active = targetSweetUnits === qty;
                              return (
                                <button
                                  key={qty}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  onClick={() => {
                                    setTargetSweetUnits(qty);
                                    setOpenMenu(null);
                                  }}
                                  className={`w-full min-h-10 px-3 flex items-center justify-between text-left cursor-pointer ${
                                    active
                                      ? 'bg-[#FAF7F3] text-[#2E1609] font-semibold'
                                      : 'text-stone-700 hover:bg-stone-50'
                                  }`}
                                >
                                  <span className="text-sm tabular-nums">{qty} un</span>
                                  {active && <Check className="w-4 h-4" />}
                                </button>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div className={`relative ${openMenu === 'category' ? 'z-50' : 'z-0'}`}>
                      <span className="block text-[11px] font-semibold text-stone-500 mb-1">
                        Categoria
                      </span>
                      <button
                        type="button"
                        onClick={() => setOpenMenu(openMenu === 'category' ? null : 'category')}
                        aria-haspopup="listbox"
                        aria-expanded={openMenu === 'category'}
                        className={`w-full min-h-10 px-3 rounded-xl border bg-white flex items-center justify-between gap-2 text-left cursor-pointer ${
                          openMenu === 'category'
                            ? 'border-[#2E1609] ring-1 ring-[#2E1609]/70'
                            : 'border-stone-200 hover:border-[#C69255]'
                        }`}
                      >
                        <span className="text-sm font-semibold text-[#2E1609] truncate">
                          {categoryLabel}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${
                            openMenu === 'category' ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      <AnimatePresence>
                        {openMenu === 'category' && (
                          <motion.div
                            key="menu-category"
                            role="listbox"
                            initial={{ opacity: 0, y: -2 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -2 }}
                            transition={fadeTransition}
                            className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 rounded-xl border border-stone-200 bg-white shadow-lg max-h-44 overflow-y-auto"
                          >
                            {SWEET_CATEGORY_OPTIONS.map((opt) => {
                              const active = activeSweetTab === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  onClick={() => {
                                    setActiveSweetTab(opt.id);
                                    setExpandedFlavorId(null);
                                    setOpenMenu(null);
                                  }}
                                  className={`w-full min-h-10 px-3 flex items-center justify-between gap-2 text-left cursor-pointer ${
                                    active
                                      ? 'bg-[#FAF7F3] text-[#2E1609]'
                                      : 'text-stone-700 hover:bg-stone-50'
                                  }`}
                                >
                                  <span className="min-w-0">
                                    <span className={`block text-sm truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                                      {opt.label}
                                    </span>
                                    <span className="block text-[11px] text-stone-500 truncate">{opt.hint}</span>
                                  </span>
                                  {active && <Check className="w-4 h-4 shrink-0" />}
                                </button>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  {wrappers.length > 0 && (
                    <div className={`relative ${openMenu === 'wrapper' ? 'z-50' : 'z-0'}`}>
                      <span className="block text-[11px] font-semibold text-stone-500 mb-1">
                        Forminha
                      </span>
                      <button
                        type="button"
                        onClick={() => setOpenMenu(openMenu === 'wrapper' ? null : 'wrapper')}
                        aria-haspopup="listbox"
                        aria-expanded={openMenu === 'wrapper'}
                        className={`w-full min-h-10 px-3 rounded-xl border bg-white flex items-center justify-between gap-2 text-left cursor-pointer ${
                          openMenu === 'wrapper'
                            ? 'border-[#2E1609] ring-1 ring-[#2E1609]/70'
                            : 'border-stone-200 hover:border-[#C69255]'
                        }`}
                      >
                        <span className="text-sm font-semibold text-[#2E1609] truncate">
                          {wrapperOption?.name ?? 'Escolher forminha'}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${
                            openMenu === 'wrapper' ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      <AnimatePresence>
                        {openMenu === 'wrapper' && (
                          <motion.div
                            key="menu-wrapper"
                            role="listbox"
                            initial={{ opacity: 0, y: -2 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -2 }}
                            transition={fadeTransition}
                            className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 rounded-xl border border-stone-200 bg-white shadow-lg max-h-44 overflow-y-auto"
                          >
                            {wrappers.map((wrap) => {
                              const active = selectedWrapperId === wrap.id;
                              return (
                                <button
                                  key={wrap.id}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  onClick={() => {
                                    setSelectedWrapperId(wrap.id);
                                    setOpenMenu(null);
                                  }}
                                  className={`w-full min-h-10 px-3 flex items-center justify-between gap-2 text-left cursor-pointer ${
                                    active
                                      ? 'bg-[#FAF7F3] text-[#2E1609]'
                                      : 'text-stone-700 hover:bg-stone-50'
                                  }`}
                                >
                                  <span className="min-w-0">
                                    <span className={`block text-sm truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                                      {wrap.name}
                                    </span>
                                    {wrap.extraPrice > 0 && (
                                      <span className="block text-[11px] text-[#8A5A2B]">
                                        Cliente fornece as forminhas · +{formatCurrency(wrap.extraPrice)}/cento
                                      </span>
                                    )}
                                  </span>
                                  {active && <Check className="w-4 h-4 shrink-0" />}
                                </button>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>

                <div className="shrink-0 px-4 sm:px-6 pb-1.5 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-stone-600">Sabores</span>
                  <span className="text-[11px] text-stone-400">toque pra abrir</span>
                </div>

                {/* Só a lista de sabores rola */}
                <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 sm:px-6 pt-1.5 pb-3">
                  <LayoutGroup>
                    <div className="space-y-2.5">
                      {(activeSweetTab === 'all' || activeSweetTab === 'traditional') && traditionalSweets.length > 0 && (
                        <div className="space-y-2">
                          {activeSweetTab === 'all' && (
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-stone-800">Tradicionais</span>
                              <span className="text-xs font-semibold text-[#8A5A2B]">R$ 1,40 / un</span>
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                            {traditionalSweets.map((flavor) => renderSweetFlavorCard(flavor))}
                          </div>
                        </div>
                      )}

                      {(activeSweetTab === 'all' || activeSweetTab === 'gourmet') && gourmetSweets.length > 0 && (
                        <div className="space-y-2">
                          {activeSweetTab === 'all' && (
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-stone-800">Gourmet</span>
                              <span className="text-xs font-semibold text-[#8A5A2B]">R$ 1,80 / un</span>
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                            {gourmetSweets.map((flavor) => renderSweetFlavorCard(flavor))}
                          </div>
                        </div>
                      )}

                      {(activeSweetTab === 'all' || activeSweetTab === 'fine') && fineSweets.length > 0 && (
                        <div className="space-y-2">
                          {activeSweetTab === 'all' && (
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-stone-800">Doces Finos</span>
                              <span className="text-xs font-semibold text-[#8A5A2B]">A partir de R$ 3,50 / un</span>
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                            {fineSweets.map((flavor) => renderSweetFlavorCard(flavor))}
                          </div>
                        </div>
                      )}
                    </div>
                  </LayoutGroup>
                </div>
              </motion.div>
            )}
            </AnimatePresence>
          ) : (
            /* MONTADOR DE BOLO */
            <div className="relative flex-1 min-h-0">
            <AnimatePresence mode="wait" initial={false}>
              {cakeStep === 'review' ? (
                <motion.div
                  key="cake-review"
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={panelTransition}
                  className="absolute inset-0 overflow-y-auto p-4 sm:p-6 space-y-4"
                >
                  <div className="rounded-xl border border-stone-200 bg-white p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#2E1609]">
                          {customizingProduct.name}
                        </h3>
                        <p className="text-sm font-semibold text-[#8A5A2B] tabular-nums">
                          {formatCurrency(cakeTotalPrice)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCakeStep('build')}
                        className="text-stone-400 hover:text-[#2E1609] cursor-pointer"
                        aria-label="Editar montagem"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="rounded-lg bg-[#FAF7F3] px-3 py-2.5 text-xs text-stone-700 space-y-1 leading-relaxed">
                      {sizeOption && (
                        <div>
                          <strong className="text-[#2E1609]">Tamanho:</strong> {sizeOption.name}
                        </div>
                      )}
                      {doughOption && (
                        <div>
                          <strong className="text-[#2E1609]">Massa:</strong> {doughOption.name}
                        </div>
                      )}
                      {selectedFillingsNames.length > 0 && (
                        <div>
                          <strong className="text-[#2E1609]">Recheios:</strong>{' '}
                          {selectedFillingsNames.join(' + ')}
                        </div>
                      )}
                      {toppingOption && (
                        <div>
                          <strong className="text-[#2E1609]">Decoração:</strong> {toppingOption.name}
                        </div>
                      )}
                      {selectedExtrasNames.length > 0 && (
                        <div>
                          <strong className="text-[#2E1609]">Adicionais:</strong>{' '}
                          {selectedExtrasNames.join(', ')}
                        </div>
                      )}
                      {cakeMessage.trim() && (
                        <div>
                          <strong className="text-[#2E1609]">Frase:</strong> &ldquo;{cakeMessage.trim()}&rdquo;
                        </div>
                      )}
                    </div>
                  </div>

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
                </motion.div>
              ) : (
                <motion.div
                  key="cake-build"
                  initial={{ opacity: 0, x: -14 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  transition={panelTransition}
                  className="absolute inset-0 overflow-y-auto p-4 sm:p-6 space-y-5"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide">
                        Tamanho
                      </span>
                      <span className="text-[11px] text-stone-400">Obrigatório</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {cakeSizes.map((size) => {
                        const isSelected = selectedSizeId === size.id;
                        return (
                          <button
                            key={size.id}
                            type="button"
                            onClick={() => setSelectedSizeId(size.id)}
                            className={cakeOptionClass(isSelected)}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-xs text-[#2E1609]">{size.name}</div>
                                {size.description && (
                                  <div className="text-[11px] text-stone-500 mt-0.5">{size.description}</div>
                                )}
                              </div>
                              <span
                                className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                                  isSelected ? 'border-[#2E1609] bg-[#2E1609] text-white' : 'border-stone-300'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3" />}
                              </span>
                            </div>
                            {size.extraPrice > 0 && (
                              <div className="text-xs font-bold text-[#8A5A2B] mt-1.5 tabular-nums">
                                + {formatCurrency(size.extraPrice)}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide block">
                      Massa
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {doughs.map((dough) => {
                        const isSelected = selectedDoughId === dough.id;
                        return (
                          <button
                            key={dough.id}
                            type="button"
                            onClick={() => setSelectedDoughId(dough.id)}
                            className={`${cakeOptionClass(isSelected)} flex items-center justify-between`}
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

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide">
                        Recheios
                      </span>
                      <span className="text-[11px] font-semibold text-stone-500 tabular-nums">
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
                            className={`${cakeOptionClass(isSelected)} flex items-center justify-between`}
                          >
                            <div className="min-w-0 pr-2">
                              <div className="text-xs font-medium text-[#2E1609]">{fill.name}</div>
                              {fill.extraPrice > 0 && (
                                <span className="text-[10px] text-[#8A5A2B] font-semibold tabular-nums">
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

                  <div className="space-y-2">
                    <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide block">
                      Decoração
                    </span>
                    <div className="space-y-2">
                      {toppings.map((top) => {
                        const isSelected = selectedToppingId === top.id;
                        return (
                          <button
                            key={top.id}
                            type="button"
                            onClick={() => setSelectedToppingId(top.id)}
                            className={`${cakeOptionClass(isSelected)} w-full flex items-center justify-between`}
                          >
                            <div className="min-w-0 pr-2">
                              <div className="text-xs font-medium text-[#2E1609]">{top.name}</div>
                              {top.description && (
                                <div className="text-[11px] text-stone-500">{top.description}</div>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {top.extraPrice > 0 && (
                                <span className="text-xs font-semibold text-[#8A5A2B] tabular-nums">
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

                  {cakeExtras.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wide block">
                        Adicionais
                      </span>
                      <div className="space-y-2">
                        {cakeExtras.map((extra) => {
                          const isSelected = selectedExtraIds.includes(extra.id);
                          return (
                            <button
                              key={extra.id}
                              type="button"
                              onClick={() => toggleCakeExtra(extra.id)}
                              className={`${cakeOptionClass(isSelected)} w-full flex items-center justify-between`}
                            >
                              <span className="text-xs font-medium text-[#2E1609]">{extra.name}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                {extra.extraPrice > 0 && (
                                  <span className="text-xs font-semibold text-[#8A5A2B] tabular-nums">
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
                </motion.div>
              )}
            </AnimatePresence>
            </div>
          )}
        </div>

        {/* Rodapé fixo */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-white border-t border-stone-200 shrink-0">
          {isReviewStep ? (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-stone-500">Subtotal</span>
                <span className="text-xl font-bold text-[#2E1609] tabular-nums">
                  <RollingCurrency value={finalPrice} />
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    if (isSweetOrder) setSweetStep('flavors');
                    else setCakeStep('build');
                  }}
                  className="px-4 py-3 rounded-xl border border-stone-200 text-[#2E1609] font-semibold text-xs sm:text-sm hover:bg-[#FAF7F3] cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={isSweetOrder && currentTotalSweetUnits === 0}
                  className="flex-1 px-5 py-3 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] disabled:opacity-40 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>Ir para a Sacola</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="text-[11px] text-stone-500 block">
                  {isSweetOrder
                    ? currentTotalSweetUnits > 0
                      ? `${currentTotalSweetUnits} doces selecionados`
                      : 'Escolha os sabores'
                    : sizeOption?.name || 'Monte seu bolo'}
                </span>
                <span className="text-lg sm:text-xl font-bold text-[#2E1609] tabular-nums">
                  <RollingCurrency value={finalPrice} />
                </span>
              </div>

              <button
                type="button"
                onClick={isSweetOrder ? goToSweetReview : goToCakeReview}
                disabled={isSweetOrder && currentTotalSweetUnits === 0}
                className="px-5 sm:px-6 py-3 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] disabled:opacity-40 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 active:scale-98 transition-all cursor-pointer"
              >
                <span>Ir pra sacola</span>
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
      )}
    </AnimatePresence>
  );
}
