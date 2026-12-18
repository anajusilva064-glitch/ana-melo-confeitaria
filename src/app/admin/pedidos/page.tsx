'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import { Order, OrderStatus, Product, WasteReason } from '@/types';
import { formatCurrency, formatDateTime, isImmediateOrder } from '@/lib/utils';
import {
  WASTE_REASON_LABELS,
  calculateIngredientsForSingleRecipe,
  findRecipeForProduct,
} from '@/lib/stock-engine';
import { AnimatedCollapse } from '@/components/ui/MotionPrimitives';
import {
  Printer,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  X,
  Send,
  Check,
  CheckCircle2,
  ArrowRight,
  Bike,
  Store,
  Ban,
  Trash2,
  RotateCcw,
  PackagePlus,
  Flame,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import { sendAutomaticWhatsAppNotification } from '@/lib/whatsapp';
import ConfirmDialog, { ConfirmDialogVariant } from '@/components/ConfirmDialog';

const columns: { id: OrderStatus; title: string; color: string; badgeColor: string }[] = [
  { id: 'received', title: 'Novos', color: 'border-stone-200 bg-white', badgeColor: 'bg-[#C69255] text-white' },
  { id: 'preparing', title: 'Em preparo', color: 'border-stone-200 bg-white', badgeColor: 'bg-[#7A5A43] text-white' },
  { id: 'ready', title: 'Prontos', color: 'border-stone-200 bg-white', badgeColor: 'bg-[#3D1F0D] text-white' },
  { id: 'finished', title: 'Concluídos', color: 'border-stone-200 bg-white', badgeColor: 'bg-emerald-700 text-white' },
];

export default function AdminPedidosKanbanPage() {
  const {
    orders,
    products,
    recipes,
    customOptions,
    ingredients,
    updateOrderStatus,
    deleteOrder,
    registerReadyProductionBatch,
    registerStockWaste,
    settings,
  } = useStore();
  const [selectedOrderForPrint, setSelectedOrderForPrint] = useState<Order | null>(null);
  const [notificationSuccess, setNotificationSuccess] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    variant: ConfirmDialogVariant;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Mini-Estoque de Pronta Entrega (Produção do Dia -> abate insumos da Ficha Técnica e sobe na vitrine!)
  const [isMiniStockExpanded, setIsMiniStockExpanded] = useState(true);
  const [batchModalProduct, setBatchModalProduct] = useState<Product | null>(null);
  const [batchQty, setBatchQty] = useState('20');
  const [batchRecipeId, setBatchRecipeId] = useState<string>('');
  const [batchDeductIngredients, setBatchDeductIngredients] = useState(true);
  const [batchNotes, setBatchNotes] = useState('');

  // Registro rápido de Perda / Desperdício da Vitrine de Pronta Entrega
  const [wasteModalProduct, setWasteModalProduct] = useState<Product | null>(null);
  const [wasteQty, setWasteQty] = useState('1');
  const [wasteReason, setWasteReason] = useState<WasteReason>('expired');
  const [wasteNotes, setWasteNotes] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4200);
  };

  const readyProducts = useMemo(
    () => products.filter((p) => !p.isCustomOrder),
    [products]
  );

  const totalReadyUnits = useMemo(
    () => readyProducts.reduce((sum, p) => sum + (Number(p.stock) || 0), 0),
    [readyProducts]
  );

  const openBatchModal = (product: Product) => {
    const autoRecipe = findRecipeForProduct(product, recipes, customOptions);
    setBatchModalProduct(product);
    setBatchQty('20');
    setBatchRecipeId(autoRecipe?.id || '');
    setBatchDeductIngredients(Boolean(autoRecipe));
    setBatchNotes('');
  };

  const openWasteModal = (product: Product) => {
    setWasteModalProduct(product);
    setWasteQty('1');
    setWasteReason('expired');
    setWasteNotes('');
  };

  const batchPreview = useMemo(() => {
    if (!batchModalProduct || !batchDeductIngredients || !batchRecipeId) {
      return { deductions: [], totalEstimatedCost: 0 };
    }
    const recipe = recipes.find((r) => r.id === batchRecipeId);
    const qtyNum = Math.max(0, Math.round(Number(batchQty) || 0));
    if (!recipe || qtyNum <= 0) return { deductions: [], totalEstimatedCost: 0 };
    return calculateIngredientsForSingleRecipe(recipe, qtyNum, ingredients);
  }, [batchModalProduct, batchDeductIngredients, batchRecipeId, batchQty, recipes, ingredients]);

  const handleConfirmBatchProduction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchModalProduct) return;
    const qtyNum = Math.max(1, Math.round(Number(batchQty) || 0));
    const res = registerReadyProductionBatch(batchModalProduct.id, qtyNum, {
      recipeId: batchRecipeId || undefined,
      deductIngredients: batchDeductIngredients && Boolean(batchRecipeId),
      notes: batchNotes.trim() || undefined,
    });
    const prodName = batchModalProduct.name;
    setBatchModalProduct(null);
    if (res.deductedItems.length > 0) {
      showToast(
        `+${qtyNum} ${prodName} na vitrine (total: ${res.newProductStock}) e baixa em ${res.deductedItems.length} insumo(s) (${formatCurrency(
          res.totalEstimatedCost
        )}).`
      );
    } else {
      showToast(`+${qtyNum} ${prodName} adicionados à vitrine (total: ${res.newProductStock}).`);
    }
  };

  const handleConfirmShowcaseWaste = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wasteModalProduct) return;
    const qtyNum = Math.max(1, Math.round(Number(wasteQty) || 0));
    const res = registerStockWaste({
      mode: 'ready_product',
      productId: wasteModalProduct.id,
      quantity: qtyNum,
      wasteReason,
      notes: wasteNotes.trim() || undefined,
      alsoDeductReadyStock: true,
    });
    const prodName = wasteModalProduct.name;
    setWasteModalProduct(null);
    showToast(
      `Perda registrada: -${qtyNum}x ${prodName} (${formatCurrency(res.totalEstimatedCost)}).`
    );
  };

  // Filtro Estrito: Apenas Pedidos de Pronta Entrega
  const immediateOrders = orders.filter(isImmediateOrder);
  const cancelledOrders = immediateOrders.filter((o) => o.orderStatus === 'cancelled');

  const handleCancelOrder = (order: Order) => {
    setConfirmDialog({
      title: `Cancelar pedido ${order.orderNumber}?`,
      description: `O pedido de ${order.customerName} será movido para Cancelados.`,
      variant: 'warning',
      confirmLabel: 'Cancelar pedido',
      onConfirm: () => {
        updateOrderStatus(order.id, 'cancelled');
        setConfirmDialog(null);
      },
    });
  };

  const handleDeleteOrder = (order: Order) => {
    setConfirmDialog({
      title: `Excluir pedido ${order.orderNumber}?`,
      description: `O pedido de ${order.customerName} será removido definitivamente do sistema.`,
      variant: 'danger',
      confirmLabel: 'Excluir definitivamente',
      onConfirm: () => {
        deleteOrder(order.id);
        setConfirmDialog(null);
      },
    });
  };

  const handleNotifyCustomer = async (order: Order) => {
    const result = await sendAutomaticWhatsAppNotification(
      order,
      order.orderStatus,
      settings.storeName,
      settings.address,
      settings.instagram
    );

    if (result.success) {
      setNotificationSuccess(order.id);
      setTimeout(() => setNotificationSuccess(null), 2500);
    }
  };

  const nextStatusMap: Record<OrderStatus, OrderStatus | null> = {
    received: 'preparing',
    preparing: 'ready',
    ready: 'finished',
    finished: null,
    cancelled: null,
  };

  const prevStatusMap: Record<OrderStatus, OrderStatus | null> = {
    received: null,
    preparing: 'received',
    ready: 'preparing',
    finished: 'ready',
    cancelled: null,
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Pronta Entrega
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Mini-estoque de produção do dia (vitrine) + fila de pedidos imediatos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {readyProducts.length > 0 && (
            <button
              type="button"
              onClick={() => openBatchModal(readyProducts[0])}
              className="px-4 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_6px_16px_-4px_rgba(36,18,8,0.3)] cursor-pointer"
            >
              <PackagePlus className="w-3.5 h-3.5 text-[#DDA96D]" />
              <span>Registrar Lote Produzido</span>
            </button>
          )}
          <Link
            href="/admin/encomendas-agenda"
            className="apple-pill-btn px-4 py-2.5 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <span>Encomendas</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#9B6B36]" />
          </Link>
        </div>
      </div>

      {/* ======================= MINI-ESTOQUE DE PRONTA ENTREGA (VITRINE DO DIA) ======================= */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setIsMiniStockExpanded((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsMiniStockExpanded((v) => !v);
            }
          }}
          className="px-5 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-[#241208] text-[#DDA96D] flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-[#241208]">
                  Mini-Estoque de Pronta Entrega
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#8C5A2B] text-[10.5px] font-semibold tabular-nums">
                  {totalReadyUnits} un disponíveis na vitrine
                </span>
              </div>
              <p className="text-[11px] text-[#7A6353] mt-0.5">
                Registre o que foi produzido hoje — dá baixa automática nos insumos pela Ficha Técnica e abastece a loja.
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6A5545]">
            <span>{isMiniStockExpanded ? 'Recolher' : 'Expandir'}</span>
            {isMiniStockExpanded ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </div>

        <AnimatedCollapse open={isMiniStockExpanded}>
          <div className="p-4 sm:p-5">
            {readyProducts.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#FAF7F2] border border-dashed border-[#2E1609]/[0.12] text-center space-y-2 text-xs text-[#7A6353]">
                <p>Nenhum produto de pronta entrega cadastrado no Cardápio ainda.</p>
                <Link
                  href="/admin/cardapio"
                  className="inline-flex items-center gap-1 font-semibold text-[#9B6B36] hover:underline"
                >
                  <span>Cadastrar itens de Pronta Entrega no Cardápio</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {readyProducts.map((prod) => {
                  const stockCount = Number(prod.stock) || 0;
                  const linkedRecipe = findRecipeForProduct(prod, recipes, customOptions);
                  return (
                    <div
                      key={prod.id}
                      className="p-3.5 rounded-2xl bg-[#FFFDFA] border border-[#2E1609]/[0.08] flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-xs font-semibold text-[#241208] truncate">
                            {prod.name}
                          </h3>
                          <span className="text-[11px] text-[#7A6353] tabular-nums">
                            {formatCurrency(prod.price)}
                          </span>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shrink-0 ${
                            stockCount === 0
                              ? 'bg-rose-50 text-rose-700 border border-rose-200/80'
                              : stockCount <= 5
                              ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          }`}
                        >
                          {stockCount} un
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
                        {linkedRecipe ? (
                          <span className="text-emerald-700 truncate">
                            Receita: {linkedRecipe.name}
                          </span>
                        ) : (
                          <Link
                            href="/admin/ficha-tecnica"
                            className="text-amber-700 hover:underline inline-flex items-center gap-1 truncate"
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Sem receita vinculada</span>
                          </Link>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 pt-2 border-t border-[#2E1609]/[0.06]">
                        <button
                          type="button"
                          onClick={() => openBatchModal(prod)}
                          className="flex-1 py-1.5 px-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3 h-3 text-[#DDA96D]" />
                          <span>Produzir lote</span>
                        </button>
                        {stockCount > 0 && (
                          <button
                            type="button"
                            onClick={() => openWasteModal(prod)}
                            title="Registrar perda / sobra da vitrine"
                            className="py-1.5 px-2.5 rounded-full bg-[#FAF2E6] hover:bg-rose-50 text-[#8A5A2B] hover:text-rose-700 border border-[#EED9BD] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Flame className="w-3 h-3" />
                            <span>Perda</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </AnimatedCollapse>
      </div>

      {/* Kanban Board */}
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4 items-start">
        {columns.map((col) => {
          const colOrders = immediateOrders.filter((o) => o.orderStatus === col.id);

          return (
            <div
              key={col.id}
              className="rounded-[22px] bg-[#F4EFE7]/75 border border-[#2E1609]/[0.06] p-3.5 space-y-3 min-h-[360px] flex flex-col min-w-0"
            >
              {/* Column Header */}
              <div className="flex items-center justify-between px-1">
                <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[#241208]">
                  {col.title}
                </h3>
                <span className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-semibold inline-flex items-center justify-center tabular-nums ${col.badgeColor}`}>
                  {colOrders.length}
                </span>
              </div>

              {/* Cards */}
              <div className="space-y-3 flex-1">
                {colOrders.length === 0 ? (
                  <div className="h-32 flex items-center justify-center text-xs text-[#9A8472]">
                    Nenhum pedido aqui
                  </div>
                ) : (
                  colOrders.map((order) => {
                    const nextStatus = nextStatusMap[order.orderStatus];
                    const prevStatus = prevStatusMap[order.orderStatus];
                    const justNotified = notificationSuccess === order.id;

                    return (
                      <div
                        key={order.id}
                        className="p-4 rounded-[18px] apple-card space-y-3 min-w-0"
                      >
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0">
                            <span className="font-mono text-xs font-bold text-[#3D1F0D] block">
                              {order.orderNumber}
                            </span>
                            <h4 className="font-serif text-sm font-bold text-[#3D1F0D] truncate">
                              {order.customerName}
                            </h4>
                          </div>
                          <span className="text-xs font-bold text-[#9B6B36] font-sans tabular-nums shrink-0 whitespace-nowrap">
                            {formatCurrency(order.totalAmount)}
                          </span>
                        </div>

                        {/* Tipo de Entrega: Delivery vs Retirada Balcão */}
                        <div className="flex items-center gap-1.5 text-[11px]">
                          {order.deliveryType === 'delivery' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-medium">
                              <Bike className="w-3 h-3 text-blue-600" />
                              <span>Delivery {order.deliveryNeighborhood ? `• ${order.deliveryNeighborhood}` : ''}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF7F3] text-[#7A5A43] border border-[#D5BFA8] font-medium">
                              <Store className="w-3 h-3 text-[#A67540]" />
                              <span>Retirada Balcão</span>
                            </span>
                          )}
                        </div>

                        {/* Items */}
                        <div className="space-y-1 text-xs">
                          {order.items.map((item, idx) => (
                            <div key={idx} className="font-medium text-[#5A3821]">
                              {item.quantity}x {item.productName}
                            </div>
                          ))}
                        </div>

                        {order.notes && (
                          <p className="text-[11px] text-[#7A5A43] italic bg-[#FAF7F3] p-1.5 rounded-lg border border-[#F2E8DF]">
                            &ldquo;{order.notes}&rdquo;
                          </p>
                        )}

                        {/* Actions */}
                        <div className="pt-2.5 border-t border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderForPrint(order)}
                              title="Imprimir"
                              className="p-1.5 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-600 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleNotifyCustomer(order)}
                              title="WhatsApp"
                              className={`p-1.5 rounded-lg flex items-center gap-1 cursor-pointer ${
                                justNotified ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-50 hover:bg-stone-100 text-stone-600'
                              }`}
                            >
                              {justNotified ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelOrder(order)}
                              title="Cancelar pedido"
                              className="p-1.5 rounded-lg bg-stone-50 hover:bg-rose-50 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteOrder(order)}
                              title="Excluir pedido"
                              className="p-1.5 rounded-lg bg-stone-50 hover:bg-rose-50 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            {prevStatus && (
                              <button
                                type="button"
                                onClick={() => updateOrderStatus(order.id, prevStatus)}
                                title="Voltar etapa"
                                className="p-1.5 rounded-lg bg-stone-50 text-stone-600 hover:bg-stone-100 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {nextStatus && (
                              <button
                                type="button"
                                onClick={() => updateOrderStatus(order.id, nextStatus)}
                                className="px-2.5 py-1 rounded-lg bg-[#2E1609] hover:bg-[#4A2810] text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                              >
                                <span>Avançar</span>
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pedidos Cancelados (se houver) */}
      {cancelledOrders.length > 0 && (
        <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCancelled((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
          >
            <span>Cancelados ({cancelledOrders.length})</span>
            <span className="text-[11px] text-stone-400">
              {showCancelled ? 'Ocultar' : 'Mostrar'}
            </span>
          </button>

          {showCancelled && (
            <div className="divide-y divide-stone-100 border-t border-stone-100">
              {cancelledOrders.map((order) => (
                <div
                  key={order.id}
                  className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-stone-500 line-through">
                      {order.orderNumber} · {order.customerName}
                    </span>
                    <span className="block text-[11px] text-stone-400 truncate">
                      {order.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-stone-400 line-through tabular-nums">
                      {formatCurrency(order.totalAmount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(order.id, 'received')}
                      title="Reativar pedido"
                      className="px-2 py-1 rounded-md border border-stone-200 hover:bg-stone-50 text-stone-600 flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reativar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteOrder(order)}
                      title="Excluir"
                      className="p-1.5 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Comanda Modal */}
      {selectedOrderForPrint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1108]/60 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6 space-y-4 font-mono text-xs border border-[#D5BFA8]">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <span className="font-bold text-[#3D1F0D]">COMANDA DE BALCÃO</span>
              <button onClick={() => setSelectedOrderForPrint(null)}>
                <X className="w-4 h-4 text-stone-400" />
              </button>
            </div>

            <div className="text-center space-y-1">
              <div className="font-bold text-base">{settings.storeName.toUpperCase()}</div>
              <div>PEDIDO {selectedOrderForPrint.orderNumber}</div>
              <div>{formatDateTime(selectedOrderForPrint.createdAt)}</div>
            </div>

            <div className="border-t border-dashed border-stone-300 pt-2 space-y-1">
              <div><strong>CLIENTE:</strong> {selectedOrderForPrint.customerName}</div>
              <div><strong>CONTATO:</strong> {selectedOrderForPrint.customerPhone}</div>
            </div>

            <div className="border-t border-dashed border-stone-300 pt-2 space-y-1">
              {selectedOrderForPrint.items.map((i, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>{i.quantity}x {i.productName}</span>
                  <span>{formatCurrency(i.totalPrice)}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-dashed border-stone-300 pt-2 flex justify-between font-bold text-sm">
              <span>TOTAL:</span>
              <span>{formatCurrency(selectedOrderForPrint.totalAmount)}</span>
            </div>

            <div className="pt-3 flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2 rounded-xl bg-[#3D1F0D] text-white font-sans text-xs font-semibold"
              >
                Imprimir
              </button>
              <button
                onClick={() => setSelectedOrderForPrint(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 font-sans text-xs font-semibold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Registrar Lote Produzido (Mini-Estoque Pronta Entrega) */}
      {batchModalProduct && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setBatchModalProduct(null)}
        >
          <div
            className="apple-modal-panel w-full max-w-md bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">Registrar Lote Produzido</h3>
                <p className="text-[11px] text-[#7A6353]">
                  Abastece a vitrine de pronta entrega e baixa os insumos do Estoque.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalProduct(null)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmBatchProduction} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-[#241208] mb-1">Produto de Pronta Entrega</label>
                <select
                  value={batchModalProduct.id}
                  onChange={(e) => {
                    const nextProd = readyProducts.find((p) => p.id === e.target.value);
                    if (nextProd) openBatchModal(nextProd);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                >
                  {readyProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (vitrine atual: {p.stock || 0} un)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    Quantidade produzida *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={batchQty}
                    onChange={(e) => setBatchQty(e.target.value)}
                    placeholder="Ex: 50"
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-sm font-semibold text-[#241208] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">
                    Receita (Ficha Técnica)
                  </label>
                  <select
                    value={batchRecipeId}
                    onChange={(e) => {
                      setBatchRecipeId(e.target.value);
                      setBatchDeductIngredients(Boolean(e.target.value));
                    }}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  >
                    <option value="">Sem receita (só vitrine)</option>
                    {recipes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} (rende {r.yieldQuantity} {r.yieldUnit})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {batchRecipeId && (
                <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#FAF2E6]/85 border border-[#E8D4BA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchDeductIngredients}
                    onChange={(e) => setBatchDeductIngredients(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#241208] rounded cursor-pointer"
                  />
                  <div className="min-w-0">
                    <span className="font-semibold text-[#241208] block">
                      Dar baixa automática dos insumos no Estoque
                    </span>
                    <span className="text-[11px] text-[#6E5949] block">
                      {batchPreview.deductions.length > 0
                        ? `Vai descontar ${batchPreview.deductions.length} insumo(s) · custo estimado ${formatCurrency(
                            batchPreview.totalEstimatedCost
                          )}.`
                        : 'Receita selecionada sem ingredientes cadastrados.'}
                    </span>
                  </div>
                </label>
              )}

              {batchDeductIngredients && batchPreview.deductions.length > 0 && (
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] space-y-1.5 max-h-40 overflow-y-auto">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8E7765] block">
                    Prévia da baixa no Estoque
                  </span>
                  {batchPreview.deductions.map((d) => (
                    <div
                      key={d.ingredientId}
                      className="flex items-center justify-between text-[11px] text-[#5A4435] tabular-nums"
                    >
                      <span className="truncate">{d.name}</span>
                      <span className="font-semibold text-rose-700 shrink-0">
                        -{d.quantity.toLocaleString('pt-BR')} {d.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Fornada da manhã, sabor doce de leite..."
                  value={batchNotes}
                  onChange={(e) => setBatchNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                />
              </div>

              <div className="pt-2 border-t border-[#2E1609]/[0.07] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBatchModalProduct(null)}
                  className="apple-pill-btn px-4 py-2.5 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold cursor-pointer"
                >
                  Confirmar (+{Math.max(1, Math.round(Number(batchQty) || 0))} na vitrine)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Registrar Perda / Sobra da Vitrine */}
      {wasteModalProduct && (
        <div
          className="apple-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={() => setWasteModalProduct(null)}
        >
          <div
            className="apple-modal-panel w-full max-w-sm bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.34)] border border-[#2E1609]/[0.09] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#241208]">Perda da Vitrine</h3>
                <p className="text-[11px] text-[#7A6353]">{wasteModalProduct.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setWasteModalProduct(null)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmShowcaseWaste} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Quantidade perdida *</label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, Number(wasteModalProduct.stock) || 1)}
                    required
                    value={wasteQty}
                    onChange={(e) => setWasteQty(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-sm font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Motivo</label>
                  <select
                    value={wasteReason}
                    onChange={(e) => setWasteReason(e.target.value as WasteReason)}
                    className="w-full px-2.5 py-2.5 rounded-xl apple-input text-xs"
                  >
                    {(Object.keys(WASTE_REASON_LABELS) as WasteReason[]).map((k) => (
                      <option key={k} value={k}>
                        {WASTE_REASON_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">Observação (opcional)</label>
                <input
                  type="text"
                  placeholder="Ex: Sobrou do dia, venceu..."
                  value={wasteNotes}
                  onChange={(e) => setWasteNotes(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl apple-input text-xs"
                />
              </div>

              <p className="text-[11px] text-[#7A6353] bg-[#FAF7F2] rounded-xl p-2.5 border border-[#2E1609]/[0.07]">
                Remove da vitrine e registra o prejuízo na aba <strong>Desperdícios</strong> do Estoque sem descontar os insumos crus duas vezes.
              </p>

              <div className="pt-1 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setWasteModalProduct(null)}
                  className="apple-pill-btn px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-full bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Registrar perda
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

      {toastMsg && (
        <div className="apple-toast fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50 max-w-[calc(100vw-2rem)] px-4 py-3 rounded-2xl text-xs font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#DDA96D] shrink-0" />
          <span className="leading-snug">{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="ml-1 text-white/60 hover:text-white cursor-pointer shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
