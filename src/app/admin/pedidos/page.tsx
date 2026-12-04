'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import { Order, OrderStatus } from '@/types';
import { formatCurrency, formatDateTime, isImmediateOrder } from '@/lib/utils';
import {
  Printer,
  ChevronRight,
  ChevronLeft,
  X,
  Send,
  Check,
  ArrowRight,
  Bike,
  Store,
  Ban,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { sendAutomaticWhatsAppNotification } from '@/lib/whatsapp';

const columns: { id: OrderStatus; title: string; color: string; badgeColor: string }[] = [
  { id: 'received', title: 'Novos', color: 'border-stone-200 bg-white', badgeColor: 'bg-[#C69255] text-white' },
  { id: 'preparing', title: 'Em preparo', color: 'border-stone-200 bg-white', badgeColor: 'bg-[#7A5A43] text-white' },
  { id: 'ready', title: 'Prontos', color: 'border-stone-200 bg-white', badgeColor: 'bg-[#3D1F0D] text-white' },
  { id: 'finished', title: 'Concluídos', color: 'border-stone-200 bg-white', badgeColor: 'bg-emerald-700 text-white' },
];

export default function AdminPedidosKanbanPage() {
  const { orders, updateOrderStatus, deleteOrder, settings } = useStore();
  const [selectedOrderForPrint, setSelectedOrderForPrint] = useState<Order | null>(null);
  const [notificationSuccess, setNotificationSuccess] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);

  // Filtro Estrito: Apenas Pedidos de Pronta Entrega
  const immediateOrders = orders.filter(isImmediateOrder);
  const cancelledOrders = immediateOrders.filter((o) => o.orderStatus === 'cancelled');

  const handleCancelOrder = (order: Order) => {
    if (!confirm(`Cancelar o pedido ${order.orderNumber} de ${order.customerName}?`)) return;
    updateOrderStatus(order.id, 'cancelled');
  };

  const handleDeleteOrder = (order: Order) => {
    if (!confirm(`Excluir definitivamente o pedido ${order.orderNumber} de ${order.customerName}?`)) return;
    deleteOrder(order.id);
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
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Pronta Entrega
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Pedidos imediatos de cozinha e retirada no balcão.
          </p>
        </div>

        <Link
          href="/admin/encomendas-agenda"
          className="px-4 py-2 rounded-full bg-white hover:bg-[#FAF7F2] text-[#241208] border border-[#2E1609]/[0.1] text-xs font-medium flex items-center gap-1.5 transition-colors"
        >
          <span>Encomendas</span>
          <ArrowRight className="w-3.5 h-3.5 text-[#9B6B36]" />
        </Link>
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
    </div>
  );
}
