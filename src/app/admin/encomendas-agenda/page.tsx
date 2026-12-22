'use client';

import React, { useState, useMemo } from 'react';
import { useStore } from '@/context/StoreContext';
import { Order, OrderItem, OrderSource, OrderStatus, BlockedDate, CustomerEventType } from '@/types';
import { CUSTOMER_EVENT_TYPE_LABELS } from '@/lib/loyalty';
import { SlidingTabs } from '@/components/ui/MotionPrimitives';
import AppleSelect from '@/components/ui/AppleSelect';
import {
  formatCurrency,
  formatDateTime,
  getLocalDateString,
  getOrderSourceLabel,
  isScheduledOrder,
  shouldIgnorePartnerOrdersOnBlockedDate,
} from '@/lib/utils';
import {
  Calendar as CalendarIcon,
  Clock,
  Printer,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  MapPin,
  X,
  Send,
  Cake,
  Boxes,
  Check,
  RefreshCw,
  ExternalLink,
  Plus,
  LayoutGrid,
  Columns3,
  FileSpreadsheet,
  Phone,
  AlertCircle,
  Tag,
  Ban,
  ShieldCheck,
  CreditCard,
  QrCode,
  Trash2,
  Pencil,
} from 'lucide-react';
import { sendAutomaticWhatsAppNotification } from '@/lib/whatsapp';
import ConfirmDialog, { ConfirmDialogVariant } from '@/components/ConfirmDialog';

const monthNames = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const weekDays = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

const agendaColumns: { id: OrderStatus; title: string; color: string; badgeColor: string }[] = [
  { id: 'received', title: 'Agendadas (Aguardando Data)', color: 'border-[#D5BFA8] bg-[#FAF7F3]', badgeColor: 'bg-[#C69255] text-white' },
  { id: 'preparing', title: 'Em Produção', color: 'border-[#D5BFA8] bg-[#FAF7F3]', badgeColor: 'bg-[#7A5A43] text-white' },
  { id: 'ready', title: 'Prontas para Retirada', color: 'border-[#D5BFA8] bg-[#FAF7F3]', badgeColor: 'bg-[#3D1F0D] text-white' },
  { id: 'finished', title: 'Entregues / Concluídas', color: 'border-[#D5BFA8] bg-[#FAF7F3]', badgeColor: 'bg-emerald-700 text-white' },
];

export default function AdminEncomendasAgendaPage() {
  const {
    orders,
    products,
    customOptions,
    partnerEvents,
    updateOrder,
    updateOrderStatus,
    deleteOrder,
    addOrder,
    syncPartnerSpreadsheet,
    isSyncingPartnerSpreadsheet,
    lastSpreadsheetSync,
    hiddenPartnerOrdersCount,
    restoreHiddenPartnerOrders,
    settings,
    markOrderPaymentStatus,
    markOrderDepositPaid,
    markOrderRemainingPaid,
    addBlockedDate,
    removeBlockedDate,
    updateSettings,
  } = useStore();

  // A sincronização da nuvem, site_orders e planilha do parceiro roda em ordem segura
  // pelo StoreContext (evita sobrescrever edições antes de carregar partner_overrides).

  // Estados de Visualização e Data Atual (dinâmicos no client-side para evitar data travada em mês antigo)
  const [viewMode, setViewMode] = useState<'calendar' | 'kanban'>('calendar');
  const [todayYear, setTodayYear] = useState<number>(2026);
  const [todayMonth, setTodayMonth] = useState<number>(11); // 11 = Dezembro (atualizado via useEffect)
  const [todayStr, setTodayStr] = useState<string>('2026-12-01');
  const [currentYear, setCurrentYear] = useState<number>(2026);
  const [currentMonth, setCurrentMonth] = useState<number>(11);

  // Filtros
  const [sourceFilter, setSourceFilter] = useState<'all' | 'partner_excel' | 'storefront'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedDayOrders, setSelectedDayOrders] = useState<{ dateStr: string; orders: Order[] } | null>(null);

  // Modais e Ações
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<Order | null>(null);
  const [selectedOrderForPrint, setSelectedOrderForPrint] = useState<Order | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editForm, setEditForm] = useState({
    customerName: '',
    customerPhone: '',
    scheduledDate: '',
    scheduledTime: '15:00',
    totalAmount: '',
    productName: '',
    notes: '',
    source: 'direct_whatsapp' as OrderSource,
  });

  const openEditOrderModal = (order: Order) => {
    setEditingOrder(order);
    setEditForm({
      customerName: order.customerName || '',
      customerPhone: order.customerPhone || '',
      scheduledDate: order.scheduledDate || todayStr,
      scheduledTime: order.scheduledTime || '15:00',
      totalAmount: String(order.totalAmount ?? ''),
      productName: order.items?.[0]?.productName || '',
      notes: order.notes || '',
      source: order.source || 'storefront',
    });
  };

  const handleSaveEditOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder || !editForm.customerName.trim()) return;

    const parsedTotal = parseFloat(String(editForm.totalAmount).replace(',', '.'));
    const nextTotal = !Number.isNaN(parsedTotal) && parsedTotal >= 0 ? parsedTotal : editingOrder.totalAmount;

    const updatedItems =
      editingOrder.items && editingOrder.items.length > 0
        ? editingOrder.items.map((item, idx) =>
            idx === 0
              ? {
                  ...item,
                  productName: editForm.productName.trim() || item.productName,
                  unitPrice: editingOrder.items.length === 1 ? nextTotal : item.unitPrice,
                  totalPrice: editingOrder.items.length === 1 ? nextTotal : item.totalPrice,
                }
              : item
          )
        : [
            {
              id: `it-${Date.now()}`,
              productId: 'prod-edit',
              productName: editForm.productName.trim() || 'Encomenda',
              quantity: 1,
              unitPrice: nextTotal,
              totalPrice: nextTotal,
            },
          ];

    const half = Math.round((nextTotal / 2) * 100) / 100;
    const rem = Math.max(0, Math.round((nextTotal - half) * 100) / 100);

    const updates: Partial<Omit<Order, 'id'>> = {
      customerName: editForm.customerName.trim(),
      customerPhone: editForm.customerPhone.trim() || editingOrder.customerPhone,
      scheduledDate: editForm.scheduledDate || editingOrder.scheduledDate,
      scheduledTime: editForm.scheduledTime || editingOrder.scheduledTime,
      totalAmount: nextTotal,
      source: editForm.source,
      notes: editForm.notes.trim() || undefined,
      items: updatedItems,
      ...(editingOrder.paymentScheme === 'half_deposit'
        ? { depositAmount: half, remainingAmount: rem }
        : {}),
    };

    updateOrder(editingOrder.id, updates);

    if (selectedOrderDetails?.id === editingOrder.id) {
      setSelectedOrderDetails((prev) => (prev ? { ...prev, ...updates } : null));
    }

    setEditingOrder(null);
    setSyncToast('Encomenda atualizada!');
    setTimeout(() => setSyncToast(null), 3000);
  };

  // Estados de Bloqueio de Período / Férias / Fechamento de Agenda (do Dia X ao Dia Y)
  const [isBlockModalOpen, setIsBlockModalOpen] = useState<boolean>(false);
  const [blockStartDate, setBlockStartDate] = useState<string>('');
  const [blockEndDate, setBlockEndDate] = useState<string>('');
  const [blockReason, setBlockReason] = useState<string>('Férias do Ateliê');
  const [blockIgnorePartnerOrders, setBlockIgnorePartnerOrders] = useState<boolean>(true);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    variant: ConfirmDialogVariant;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const handleSelectBlockReason = (nextReason: string) => {
    setBlockReason(nextReason);
    const normalized = nextReason
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (/\b(?:ferias|recesso|fechado|folga)\b/.test(normalized)) {
      setBlockIgnorePartnerOrders(true);
    } else if (/capacidade/.test(normalized)) {
      setBlockIgnorePartnerOrders(false);
    }
  };

  const handleBlockPeriod = (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockStartDate) {
      setSyncToast('Por favor, selecione a data inicial.');
      setTimeout(() => setSyncToast(null), 3500);
      return;
    }

    const start = new Date(blockStartDate + 'T12:00:00');
    const end = blockEndDate ? new Date(blockEndDate + 'T12:00:00') : new Date(start);

    if (start > end) {
      setSyncToast('A data inicial não pode ser posterior à data final.');
      setTimeout(() => setSyncToast(null), 3500);
      return;
    }

    const normalizedReason = blockReason.trim() || 'Capacidade Esgotada / Fechado';
    const byDate = new Map<string, BlockedDate>(
      (settings.blockedDates || []).map((b) => [b.date, b])
    );

    let addedCount = 0;
    let updatedCount = 0;
    const curr = new Date(start);

    while (curr <= end) {
      const dStr = getLocalDateString(curr);
      const existingItem = byDate.get(dStr);
      if (existingItem) {
        byDate.set(dStr, {
          ...existingItem,
          reason: normalizedReason,
          ignorePartnerOrders: blockIgnorePartnerOrders,
        });
        updatedCount += 1;
      } else {
        byDate.set(dStr, {
          id: `blk-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          date: dStr,
          reason: normalizedReason,
          ignorePartnerOrders: blockIgnorePartnerOrders,
        });
        addedCount += 1;
      }
      curr.setDate(curr.getDate() + 1);
    }

    const nextBlocked = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    updateSettings({ blockedDates: nextBlocked });

    const totalTouched = addedCount + updatedCount;
    setSyncToast(
      blockIgnorePartnerOrders
        ? `${totalTouched} dia(s) bloqueado(s) (${normalizedReason}) — encomendas da planilha ocultas nesse período!`
        : `${totalTouched} dia(s) bloqueado(s) na agenda com sucesso!`
    );
    setTimeout(() => setSyncToast(null), 4000);

    setBlockStartDate('');
    setBlockEndDate('');
    setIsBlockModalOpen(false);
  };

  const handleUnblockDate = (id: string) => {
    removeBlockedDate(id);
    setSyncToast('Data liberada na agenda com sucesso!');
    setTimeout(() => setSyncToast(null), 3000);
  };

  // Helper unificado para mudar status + informar baixa/estorno automático de estoque
  const handleOrderStatusTransition = (order: Order, nextStatus: OrderStatus) => {
    const res = updateOrderStatus(order.id, nextStatus);
    if (selectedOrderDetails?.id === order.id) {
      setSelectedOrderDetails((prev) =>
        prev
          ? {
              ...prev,
              orderStatus: nextStatus,
              ...(res.stockDeductedCount > 0 ? { stockDeducted: true } : {}),
              ...(res.stockRevertedCount > 0
                ? { stockDeducted: false, stockDeductedItems: undefined }
                : {}),
              ...(res.missingRecipes.length > 0 ? { stockMissingRecipes: res.missingRecipes } : {}),
            }
          : null
      );
    }

    if (nextStatus === 'finished') {
      if (res.stockDeductedCount > 0 && res.missingRecipes.length > 0) {
        setSyncToast(
          `Entregue! Baixa em ${res.stockDeductedCount} insumo(s) (${formatCurrency(
            res.estimatedCost
          )}). Sem receita: ${res.missingRecipes.slice(0, 2).join(', ')}.`
        );
      } else if (res.stockDeductedCount > 0) {
        setSyncToast(
          `Entregue! Baixa automática aplicada em ${res.stockDeductedCount} insumo(s) (${formatCurrency(
            res.estimatedCost
          )}).`
        );
      } else if (res.missingRecipes.length > 0) {
        setSyncToast(
          `Marcada como entregue! Cadastre receita na Ficha Técnica para: ${res.missingRecipes
            .slice(0, 2)
            .join(', ')}.`
        );
      } else {
        setSyncToast(`Encomenda de "${order.customerName}" marcada como entregue!`);
      }
      setTimeout(() => setSyncToast(null), 5000);
    } else if (res.stockRevertedCount > 0) {
      setSyncToast(
        `Status atualizado e ${res.stockRevertedCount} insumo(s) estornados de volta ao Estoque.`
      );
      setTimeout(() => setSyncToast(null), 4000);
    } else if (nextStatus === 'received') {
      setSyncToast(`Encomenda de "${order.customerName}" marcada como pendente.`);
      setTimeout(() => setSyncToast(null), 3000);
    }
  };

  // Cancelamento de Encomenda no Calendário
  const handleCancelOrder = (order: Order) => {
    const isCurrentlyCancelled = order.orderStatus === 'cancelled';
    setConfirmDialog({
      title: isCurrentlyCancelled
        ? `Reativar encomenda ${order.orderNumber}?`
        : `Cancelar encomenda ${order.orderNumber}?`,
      description: isCurrentlyCancelled
        ? `A encomenda de "${order.customerName}" voltará para "Agendadas (Aguardando Data)".`
        : `A encomenda de "${order.customerName}" continuará visível no histórico, mas liberará a capacidade de produção.`,
      variant: isCurrentlyCancelled ? 'primary' : 'warning',
      confirmLabel: isCurrentlyCancelled ? 'Reativar encomenda' : 'Sim, cancelar',
      onConfirm: () => {
        const nextStatus: OrderStatus = isCurrentlyCancelled ? 'received' : 'cancelled';
        updateOrderStatus(order.id, nextStatus);

        if (selectedOrderDetails?.id === order.id) {
          setSelectedOrderDetails((prev) => (prev ? { ...prev, orderStatus: nextStatus } : null));
        }

        setSyncToast(
          isCurrentlyCancelled
            ? `Encomenda ${order.orderNumber} reativada com sucesso!`
            : `Encomenda ${order.orderNumber} marcada como cancelada!`
        );
        setTimeout(() => setSyncToast(null), 3000);
        setConfirmDialog(null);
      },
    });
  };

  // Exclusão definitiva de Encomenda no Calendário
  const handleDeleteOrder = (order: Order) => {
    setConfirmDialog({
      title: `Excluir encomenda ${order.orderNumber}?`,
      description: `A encomenda de "${order.customerName}" será removida permanentemente do sistema. Esta ação não pode ser desfeita.`,
      variant: 'danger',
      confirmLabel: 'Excluir permanentemente',
      onConfirm: () => {
        deleteOrder(order.id);

        if (selectedOrderDetails?.id === order.id) {
          setSelectedOrderDetails(null);
        }

        setSyncToast(`Encomenda ${order.orderNumber} excluída permanentemente!`);
        setTimeout(() => setSyncToast(null), 3000);
        setConfirmDialog(null);
      },
    });
  };

  // Produtos do Cardápio de Encomendas e Sabores de Doces para seleção rápida no cadastro manual
  const customOrderMenuProducts = useMemo(
    () => products.filter((p) => p.isAvailable && p.isCustomOrder),
    [products]
  );
  const otherMenuProducts = useMemo(
    () => products.filter((p) => p.isAvailable && !p.isCustomOrder),
    [products]
  );
  const sweetFlavorOptions = useMemo(
    () =>
      customOptions.filter(
        (opt) =>
          opt.isAvailable &&
          (opt.type === 'sweet_traditional' ||
            opt.type === 'sweet_gourmet' ||
            opt.type === 'sweet_fine')
      ),
    [customOptions]
  );

  const getFlavorUnitPrice = (opt: { type: string; extraPrice: number }) => {
    if (opt.type === 'sweet_traditional') return 1.4;
    if (opt.type === 'sweet_gourmet') return 1.8;
    if (opt.type === 'sweet_fine') return opt.extraPrice > 0 ? opt.extraPrice : 3.5;
    return opt.extraPrice || 1.8;
  };

  // Formulário de Nova Encomenda (Contato Direto / Indicação / Loja Online / Parceiro)
  const [newOrderForm, setNewOrderForm] = useState({
    customerName: '',
    customerPhone: '',
    scheduledDate: '2026-12-01',
    scheduledTime: '15:00',
    totalAmount: 180.0,
    notes: '',
    source: 'direct_whatsapp' as OrderSource,
    paymentOption: 'half_paid' as 'pending' | 'half_paid' | 'full_paid',
    eventLabel: '',
    eventType: 'birthday_kids' as CustomerEventType,
  });

  // Seletor de Itens do Cardápio de Encomendas na Nova Encomenda Manual
  const [newOrderItems, setNewOrderItems] = useState<OrderItem[]>([]);
  const [itemPickerMode, setItemPickerMode] = useState<'menu' | 'flavor' | 'custom'>('menu');
  const [selectedMenuProductId, setSelectedMenuProductId] = useState<string>('');
  const [selectedMenuQty, setSelectedMenuQty] = useState<number>(1);
  const [selectedMenuDetail, setSelectedMenuDetail] = useState<string>('');
  const [selectedFlavorId, setSelectedFlavorId] = useState<string>('');
  const [selectedFlavorQty, setSelectedFlavorQty] = useState<number>(25);
  const [customItemName, setCustomItemName] = useState<string>('');
  const [customItemPrice, setCustomItemPrice] = useState<string>('');
  const [customItemQty, setCustomItemQty] = useState<number>(1);

  // Mantém um produto e sabor inicial selecionados assim que o cardápio carregar
  React.useEffect(() => {
    if (!selectedMenuProductId && customOrderMenuProducts.length > 0) {
      setSelectedMenuProductId(customOrderMenuProducts[0].id);
      if (newOrderItems.length === 0) {
        setNewOrderForm((prev) => ({ ...prev, totalAmount: customOrderMenuProducts[0].price }));
      }
    }
  }, [customOrderMenuProducts, selectedMenuProductId]);

  React.useEffect(() => {
    if (!selectedFlavorId && sweetFlavorOptions.length > 0) {
      setSelectedFlavorId(sweetFlavorOptions[0].id);
    }
  }, [sweetFlavorOptions, selectedFlavorId]);

  const buildCurrentDraftItem = (): OrderItem | null => {
    const nowId = `it-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    if (itemPickerMode === 'menu') {
      const product =
        products.find((p) => p.id === selectedMenuProductId) || customOrderMenuProducts[0];
      if (!product) return null;
      const qty = Math.max(1, Number(selectedMenuQty) || 1);
      const unitPrice = Number(product.price) || 0;
      const totalPrice = Math.round(unitPrice * qty * 100) / 100;
      const detail = selectedMenuDetail.trim();
      return {
        id: nowId,
        productId: product.id,
        productName: detail ? `${product.name} (${detail})` : product.name,
        quantity: qty,
        unitPrice,
        totalPrice,
      };
    }

    if (itemPickerMode === 'flavor') {
      const opt =
        sweetFlavorOptions.find((f) => f.id === selectedFlavorId) || sweetFlavorOptions[0];
      if (!opt) return null;
      const qty = Math.max(1, Number(selectedFlavorQty) || 25);
      const unitPrice = getFlavorUnitPrice(opt);
      const totalPrice = Math.round(unitPrice * qty * 100) / 100;
      const lineLabel =
        opt.type === 'sweet_traditional'
          ? 'Tradicional'
          : opt.type === 'sweet_fine'
          ? 'Fino'
          : 'Gourmet';
      return {
        id: nowId,
        productId: opt.id,
        productName: `${opt.name} (${lineLabel} · ${qty} un)`,
        quantity: 1,
        unitPrice: totalPrice,
        totalPrice,
      };
    }

    // Modo personalizado (digitar item)
    const name = customItemName.trim();
    if (!name) return null;
    const qty = Math.max(1, Number(customItemQty) || 1);
    const parsedPrice = parseFloat(String(customItemPrice).replace(',', '.'));
    const unitPrice = !Number.isNaN(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;
    const totalPrice = Math.round(unitPrice * qty * 100) / 100;
    return {
      id: nowId,
      productId: 'prod-custom-manual',
      productName: name,
      quantity: qty,
      unitPrice,
      totalPrice,
    };
  };

  const handleAddDraftItem = () => {
    const item = buildCurrentDraftItem();
    if (!item) return;

    const nextItems = [...newOrderItems, item];
    const nextTotal = Math.round(nextItems.reduce((acc, it) => acc + it.totalPrice, 0) * 100) / 100;
    setNewOrderItems(nextItems);
    setNewOrderForm((prev) => ({ ...prev, totalAmount: nextTotal }));
    setSelectedMenuDetail('');
    setSelectedMenuQty(1);
    setCustomItemName('');
    setCustomItemPrice('');
    setCustomItemQty(1);
  };

  const handleRemoveDraftItem = (itemId: string) => {
    const nextItems = newOrderItems.filter((it) => it.id !== itemId);
    setNewOrderItems(nextItems);
    if (nextItems.length > 0) {
      const nextTotal = Math.round(nextItems.reduce((acc, it) => acc + it.totalPrice, 0) * 100) / 100;
      setNewOrderForm((prev) => ({ ...prev, totalAmount: nextTotal }));
    } else {
      const selectedProd = products.find((p) => p.id === selectedMenuProductId) || customOrderMenuProducts[0];
      setNewOrderForm((prev) => ({ ...prev, totalAmount: selectedProd ? selectedProd.price : 0 }));
    }
  };

  // Sincroniza mês, ano e data de hoje dinamicamente com o relógio local do dispositivo
  React.useEffect(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const localToday = getLocalDateString(now);
    setTodayYear(y);
    setTodayMonth(m);
    setTodayStr(localToday);
    setCurrentYear(y);
    setCurrentMonth(m);
    setNewOrderForm((prev) => ({
      ...prev,
      scheduledDate: localToday,
    }));
  }, []);

  // Filtra encomendas com estrita separação:
  // Apenas pedidos agendados antecipadamente, bolos decorados e encomendas do parceiro
  const preOrders = useMemo(() => {
    return orders.filter((o) => {
      // Ignora completamente pedidos de pronta entrega imediata da cozinha
      if (!isScheduledOrder(o)) return false;

      const matchSource =
        sourceFilter === 'all'
          ? true
          : sourceFilter === 'partner_excel'
          ? o.source === 'partner_excel'
          : o.source !== 'partner_excel';

      const matchStatus = statusFilter === 'all' ? true : o.orderStatus === statusFilter;

      return matchSource && matchStatus;
    });
  }, [orders, sourceFilter, statusFilter]);

  // Contadores de Encomendas Agendadas
  const partnerOrdersCount = useMemo(
    () => orders.filter((o) => isScheduledOrder(o) && o.source === 'partner_excel').length,
    [orders]
  );
  const storefrontOrdersCount = useMemo(
    () => orders.filter((o) => isScheduledOrder(o) && o.source !== 'partner_excel').length,
    [orders]
  );

  // Navegação de Mês do Calendário
  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((prev) => prev - 1);
    } else {
      setCurrentMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((prev) => prev + 1);
    } else {
      setCurrentMonth((prev) => prev + 1);
    }
  };

  const handleToday = () => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth());
  };

  // Geração da Grade Mensal do Calendário
  const calendarGrid = useMemo(() => {
    const firstDayOfWeek = new Date(currentYear, currentMonth, 1).getDay(); // 0 = Domingo
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

    const cells: {
      dayNumber: number | null;
      dateStr: string | null;
      isCurrentMonth: boolean;
      orders: Order[];
    }[] = [];

    // Células vazias do início (padding)
    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({
        dayNumber: null,
        dateStr: null,
        isCurrentMonth: false,
        orders: [],
      });
    }

    // Dias do mês
    for (let day = 1; day <= daysInMonth; day++) {
      const dayPadded = String(day).padStart(2, '0');
      const monthPadded = String(currentMonth + 1).padStart(2, '0');
      const dateStr = `${currentYear}-${monthPadded}-${dayPadded}`;

      const dayOrders = preOrders.filter((o) => o.scheduledDate === dateStr);

      cells.push({
        dayNumber: day,
        dateStr,
        isCurrentMonth: true,
        orders: dayOrders,
      });
    }

    // Preenche até múltiplo de 7 se necessário
    while (cells.length % 7 !== 0) {
      cells.push({
        dayNumber: null,
        dateStr: null,
        isCurrentMonth: false,
        orders: [],
      });
    }

    return cells;
  }, [currentYear, currentMonth, preOrders]);

  // Sincronização em Tempo Real com a Planilha do Parceiro (OneDrive)
  const handleSyncPartner = async () => {
    setIsSyncing(true);
    try {
      const res = await syncPartnerSpreadsheet();
      setSyncToast(res.message);
    } catch {
      setSyncToast('Erro ao consultar o link do OneDrive.');
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncToast(null), 5000);
    }
  };

  // Criação rápida de encomenda (Contato Direto / Indicação / Loja Online / Parceiro)
  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrderForm.customerName.trim()) return;

    // Se o usuário adicionou itens na lista, usa-os; senão inclui automaticamente o item selecionado no cardápio
    let finalItems: OrderItem[] = [...newOrderItems];
    if (finalItems.length === 0) {
      const draft = buildCurrentDraftItem();
      if (draft) {
        finalItems = [draft];
      } else {
        const fallbackTotal = Number(newOrderForm.totalAmount) || 0;
        finalItems = [
          {
            id: `it-${Date.now()}`,
            productId: 'prod-custom-manual',
            productName: 'Encomenda Personalizada',
            quantity: 1,
            unitPrice: fallbackTotal,
            totalPrice: fallbackTotal,
          },
        ];
      }
    }

    const itemsSum = Math.round(finalItems.reduce((acc, it) => acc + it.totalPrice, 0) * 100) / 100;
    const formTotal = Number(newOrderForm.totalAmount);
    const total = !Number.isNaN(formTotal) && formTotal >= 0 ? formTotal : itemsSum;

    // Se só há 1 item e o usuário ajustou o Valor Total manualmente, sincroniza o preço do item
    if (finalItems.length === 1 && total !== finalItems[0].totalPrice) {
      finalItems = [
        {
          ...finalItems[0],
          unitPrice: Math.round((total / Math.max(1, finalItems[0].quantity)) * 100) / 100,
          totalPrice: total,
        },
      ];
    }

    const isPartner = newOrderForm.source === 'partner_excel';
    const half = Math.round((total / 2) * 100) / 100;
    const rem = Math.max(0, Math.round((total - half) * 100) / 100);
    const todayLocal = getLocalDateString();

    const isFullPaid = !isPartner && newOrderForm.paymentOption === 'full_paid';
    const isHalfPaid = !isPartner && newOrderForm.paymentOption === 'half_paid';

    addOrder(
      {
        customerName: newOrderForm.customerName.trim(),
        customerPhone: newOrderForm.customerPhone.trim() || 'Não informado',
        isPreOrder: true,
        scheduledDate: newOrderForm.scheduledDate,
        scheduledTime: newOrderForm.scheduledTime,
        deliveryType: 'pickup',
        deliveryFee: 0,
        totalAmount: total,
        paymentMethod: 'pix',
        paymentScheme: isPartner ? 'full' : isFullPaid ? 'full' : 'half_deposit',
        depositAmount: isPartner ? undefined : isFullPaid ? undefined : half,
        depositPaid: isPartner ? false : isFullPaid || isHalfPaid,
        remainingAmount: isPartner ? undefined : isFullPaid ? undefined : rem,
        remainingPaid: isPartner ? false : isFullPaid,
        paymentStatus: isFullPaid ? 'paid' : 'pending',
        paymentConfirmedByUser: isFullPaid || isHalfPaid,
        paidAt: isFullPaid || isHalfPaid ? todayLocal : undefined,
        orderStatus: 'received',
        source: newOrderForm.source,
        notes: newOrderForm.notes.trim() || undefined,
        items: finalItems,
      },
      !isPartner && newOrderForm.eventLabel.trim()
        ? {
            eventLabel: newOrderForm.eventLabel.trim(),
            eventType: newOrderForm.eventType,
          }
        : undefined
    );

    const firstProd = customOrderMenuProducts[0];
    setNewOrderItems([]);
    setSelectedMenuDetail('');
    setSelectedMenuQty(1);
    setCustomItemName('');
    setCustomItemPrice('');
    setCustomItemQty(1);
    setNewOrderForm((prev) => ({
      ...prev,
      customerName: '',
      customerPhone: '',
      notes: '',
      eventLabel: '',
      totalAmount: firstProd ? firstProd.price : 0,
    }));
    setIsAddModalOpen(false);
    setSyncToast('Nova encomenda adicionada na agenda e no financeiro!');
    setTimeout(() => setSyncToast(null), 3000);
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
    <div className="space-y-5">
      {/* Toast Cupertino Padronizado */}
      {syncToast && (
        <div className="apple-toast fixed inset-x-3 bottom-24 sm:inset-x-auto sm:right-6 md:bottom-6 z-50 sm:max-w-sm px-4 py-3 rounded-2xl text-[#FAF7F2] text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#DDA96D] shrink-0" />
            <span className="leading-snug">{syncToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncToast(null)}
            className="p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Cabeçalho limpo */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Encomendas
          </h1>
          <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#2E1609]/[0.08] text-xs font-medium text-[#7A6353] tabular-nums">
            {preOrders.length}
          </span>
        </div>

        {/* Controles Apple Pill */}
        <div className="flex flex-wrap items-center gap-2">
          <SlidingTabs
            idPrefix="agenda-view"
            variant="light"
            size="sm"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { id: 'calendar', label: 'Calendário', icon: LayoutGrid },
              { id: 'kanban', label: 'Kanban', icon: Columns3 },
            ]}
          />

          <button
            onClick={handleSyncPartner}
            disabled={isSyncing || isSyncingPartnerSpreadsheet}
            className="px-3.5 py-2 rounded-full bg-white hover:bg-[#FAF7F2] text-[#241208] border border-[#2E1609]/[0.1] font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[#8A6D53] ${
                isSyncing || isSyncingPartnerSpreadsheet ? 'animate-spin' : ''
              }`}
            />
            <span>Sincronizar</span>
          </button>

          {hiddenPartnerOrdersCount > 0 && (
            <button
              onClick={async () => {
                await restoreHiddenPartnerOrders();
                setSyncToast('Encomendas ocultas da planilha restauradas!');
                setTimeout(() => setSyncToast(null), 4000);
              }}
              className="px-3 py-2 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Restaurar encomendas da planilha que foram ocultadas manualmente"
            >
              <span>{hiddenPartnerOrdersCount} oculta(s) · Restaurar</span>
            </button>
          )}

          {settings.partnerSpreadsheetUrl && (
            <a
              href={settings.partnerSpreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-[#241208] font-medium text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Planilha</span>
              <ExternalLink className="w-3 h-3 text-[#8A6D53]" />
            </a>
          )}

          <button
            onClick={() => setIsBlockModalOpen(true)}
            className="px-3.5 py-2 rounded-full bg-white hover:bg-rose-50 text-[#241208] hover:text-rose-700 border border-[#2E1609]/[0.1] hover:border-rose-200 font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Ban className="w-3.5 h-3.5 text-rose-500" />
            <span>Férias / Bloquear</span>
            {(settings.blockedDates?.length || 0) > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-semibold leading-none">
                {settings.blockedDates?.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium text-xs flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>Nova encomenda</span>
          </button>
        </div>
      </div>

      {/* Filtros compactos */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="inline-flex flex-wrap items-center gap-0.5 bg-[#F3EDE4] p-0.5 rounded-2xl sm:rounded-full max-w-full">
          <button
            onClick={() => setSourceFilter('all')}
            className={`px-3.5 py-1 rounded-full font-medium transition-all cursor-pointer whitespace-nowrap ${
              sourceFilter === 'all'
                ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                : 'text-[#7A6353] hover:text-[#241208]'
            }`}
          >
            Todas ({preOrders.length})
          </button>
          <button
            onClick={() => setSourceFilter('partner_excel')}
            className={`px-3.5 py-1 rounded-full font-medium transition-all cursor-pointer whitespace-nowrap ${
              sourceFilter === 'partner_excel'
                ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                : 'text-[#7A6353] hover:text-[#241208]'
            }`}
          >
            Parceiro ({partnerOrdersCount})
          </button>
          <button
            onClick={() => setSourceFilter('storefront')}
            className={`px-3.5 py-1 rounded-full font-medium transition-all cursor-pointer whitespace-nowrap ${
              sourceFilter === 'storefront'
                ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                : 'text-[#7A6353] hover:text-[#241208]'
            }`}
          >
            Direto / Site ({storefrontOrdersCount})
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-3 text-[11px] text-[#8E7765]">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            <span>Entregue</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-600" />
            <span>Produção</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#8C6D53]" />
            <span>Agendado</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span>Cancelado</span>
          </span>
        </div>
      </div>

      {/* ======================= CALENDAR VIEW ======================= */}
      {viewMode === 'calendar' && (
        <div className="apple-card rounded-[24px] overflow-hidden">
          {/* Month Navigation Bar */}
          <div className="px-4 sm:px-6 py-4 bg-[#FAF7F2]/80 border-b border-[#2E1609]/[0.07] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                onClick={handlePrevMonth}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] flex items-center justify-center text-[#241208] transition-colors cursor-pointer shrink-0"
                title="Mês Anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-[#241208] min-w-[140px] sm:min-w-[175px] text-center">
                {monthNames[currentMonth]} {currentYear}
              </h2>
              <button
                onClick={handleNextMonth}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] flex items-center justify-center text-[#241208] transition-colors cursor-pointer shrink-0"
                title="Próximo Mês"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              onClick={handleToday}
              className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-xs font-medium text-[#5E4A3B] transition-colors cursor-pointer whitespace-nowrap"
            >
              {monthNames[todayMonth]} {todayYear !== currentYear ? todayYear : 'Atual'}
            </button>
          </div>

          {/* Lista Agenda Responsiva no Mobile (zero scroll horizontal no celular!) */}
          <div className="md:hidden divide-y divide-[#2E1609]/[0.06]">
            {(() => {
              const activeDays = calendarGrid.filter((cell) => {
                if (!cell.dayNumber || !cell.dateStr) return false;
                const isBlocked = settings.blockedDates?.some((b) => b.date === cell.dateStr);
                const hasEvents = partnerEvents.some((ev) => ev.date === cell.dateStr);
                return cell.orders.length > 0 || isBlocked || hasEvents || cell.dateStr === todayStr;
              });

              if (activeDays.length === 0) {
                return (
                  <div className="py-12 px-4 text-center text-xs text-[#8E7765]">
                    Nenhuma encomenda ou aviso neste mês.
                  </div>
                );
              }

              return activeDays.map((cell) => {
                const isToday = cell.dateStr === todayStr;
                const isBlocked = settings.blockedDates?.find((b) => b.date === cell.dateStr);
                const dayEvents = partnerEvents.filter((ev) => ev.date === cell.dateStr);

                return (
                  <div
                    key={`mob-day-${cell.dateStr}`}
                    className={`p-3.5 space-y-2.5 ${
                      isBlocked ? 'bg-rose-50/45' : isToday ? 'bg-[#FFFBF4]' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-bold rounded-full w-7 h-7 flex items-center justify-center tabular-nums shrink-0 ${
                            isBlocked
                              ? 'bg-rose-600 text-white'
                              : isToday
                              ? 'bg-[#241208] text-[#DDA96D]'
                              : 'bg-[#F3EDE4] text-[#241208]'
                          }`}
                        >
                          {String(cell.dayNumber).padStart(2, '0')}
                        </span>
                        <span className="text-xs font-semibold text-[#241208]">
                          {String(cell.dayNumber).padStart(2, '0')} de {monthNames[currentMonth]}
                          {isToday && (
                            <span className="ml-1.5 text-[10px] font-semibold text-[#9B6B36]">
                              • Hoje
                            </span>
                          )}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setNewOrderForm((prev) => ({
                            ...prev,
                            scheduledDate: cell.dateStr || todayStr,
                          }));
                          setIsAddModalOpen(true);
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] text-[11px] font-medium text-[#5A4435] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add</span>
                      </button>
                    </div>

                    {isBlocked && (
                      <div className="px-2.5 py-1.5 rounded-xl bg-rose-100/80 border border-rose-200 text-rose-900 text-[11px] font-semibold flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Ban className="w-3 h-3 text-rose-600 shrink-0" />
                          <span className="truncate">{isBlocked.reason || 'Agenda Fechada'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnblockDate(isBlocked.id)}
                          className="text-[10px] underline shrink-0 cursor-pointer"
                        >
                          Reabrir
                        </button>
                      </div>
                    )}

                    {dayEvents.map((ev) => (
                      <div
                        key={`mob-${ev.id}`}
                        className="px-2.5 py-1.5 rounded-xl bg-sky-50 border border-sky-200/80 text-sky-900 text-[11px] font-medium flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{ev.title}</span>
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 shrink-0">
                          Aviso
                        </span>
                      </div>
                    ))}

                    {cell.orders.length > 0 && (
                      <div className="space-y-2">
                        {cell.orders.map((ord) => {
                          const isPartner = ord.source === 'partner_excel';
                          const isCancelled = ord.orderStatus === 'cancelled';
                          const isFinished = ord.orderStatus === 'finished';
                          return (
                            <button
                              key={`mob-${ord.id}`}
                              type="button"
                              onClick={() => setSelectedOrderDetails(ord)}
                              className={`w-full text-left p-3 rounded-2xl border transition-colors space-y-1 cursor-pointer ${
                                isCancelled
                                  ? 'bg-rose-50/70 border-rose-200 opacity-75'
                                  : isPartner
                                  ? 'bg-[#FFFBF4] border-[#E8D4BA]'
                                  : 'bg-[#FAF7F2] border-[#E8DCD0]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-xs font-semibold text-[#241208] truncate ${
                                    isCancelled ? 'line-through text-rose-800' : ''
                                  }`}
                                >
                                  {ord.customerName}
                                </span>
                                <span className="text-xs font-semibold text-[#241208] tabular-nums shrink-0">
                                  {ord.totalAmount > 0 ? formatCurrency(ord.totalAmount) : 'A confirmar'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-[#7A6353]">
                                <span className="truncate">
                                  {ord.items.map((i) => i.productName).join(', ')}
                                </span>
                                <span className="text-[10px] font-semibold shrink-0">
                                  {isFinished ? '✓ Feito' : isPartner ? 'Planilha' : 'Direto'}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>

          {/* Grade do Calendário Desktop (7 colunas confortáveis) */}
          <div className="hidden md:block overflow-x-auto">
            <div className="min-w-[980px]">
              {/* Weekday Headers */}
              <div className="grid grid-cols-7 border-b border-[#2E1609]/[0.07] bg-[#F5EFE7] text-center py-2.5 text-[11px] font-semibold text-[#7A6353] uppercase tracking-[0.08em]">
                {weekDays.map((w, idx) => (
                  <div key={idx} className={idx === 0 || idx === 6 ? 'text-[#9B6B36]' : ''}>
                    {w}
                  </div>
                ))}
              </div>

              {/* Calendar Grid Cells (1px hairline uniforme sem bordas duplas) */}
              <div className="grid grid-cols-7 auto-rows-fr gap-px bg-[#EAE0D5] min-h-[560px]">
            {calendarGrid.map((cell, idx) => {
              const isToday = cell.dateStr === todayStr;

              if (!cell.dayNumber) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="bg-[#FAF7F2]/80 min-h-[110px] p-2 text-stone-300"
                  />
                );
              }

              const isBlocked = settings.blockedDates?.find((b) => b.date === cell.dateStr);
              const dayEvents = partnerEvents.filter((ev) => ev.date === cell.dateStr);

              return (
                <div
                  key={`day-${cell.dayNumber}`}
                  className={`min-h-[124px] p-2 flex flex-col gap-1.5 transition-colors group min-w-0 ${
                    isBlocked
                      ? 'bg-rose-50/70'
                      : isToday
                      ? 'bg-[#FFFBF4]'
                      : 'bg-white hover:bg-[#FCF9F5]'
                  }`}
                >
                  {/* Day Header */}
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-semibold rounded-full w-6 h-6 flex items-center justify-center tabular-nums shrink-0 ${
                        isBlocked
                          ? 'bg-rose-600 text-white'
                          : isToday
                          ? 'bg-[#241208] text-white'
                          : cell.orders.length > 0
                          ? 'text-[#241208] font-bold'
                          : 'text-[#9A8472]'
                      }`}
                    >
                      {String(cell.dayNumber).padStart(2, '0')}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {isBlocked ? (
                        <button
                          onClick={() => handleUnblockDate(isBlocked.id)}
                          className="opacity-0 group-hover:opacity-100 text-rose-700 hover:text-rose-950 p-1 text-[10px] font-bold flex items-center cursor-pointer bg-rose-100 rounded-full transition-opacity"
                          title="Reabrir esta data na agenda"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setBlockStartDate(cell.dateStr!);
                            setBlockEndDate(cell.dateStr!);
                            setIsBlockModalOpen(true);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-full hover:bg-rose-100 text-rose-600 transition-opacity cursor-pointer"
                          title="Fechar agenda nesta data ou período"
                        >
                          <Ban className="w-3 h-3" />
                        </button>
                      )}

                      {/* Quick Add on Date */}
                      <button
                        onClick={() => {
                          setNewOrderForm((prev) => ({
                            ...prev,
                            scheduledDate: cell.dateStr || todayStr,
                          }));
                          setIsAddModalOpen(true);
                        }}
                        className="opacity-0 group-hover:opacity-100 w-5 h-5 rounded-full hover:bg-[#EFE6DA] text-[#7A5A43] flex items-center justify-center transition-opacity cursor-pointer"
                        title={`Adicionar encomenda no dia ${cell.dayNumber}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Blocked Date Badge */}
                  {isBlocked && (
                    <div
                      className="px-2 py-0.5 rounded-lg bg-rose-100 border border-rose-200 text-rose-900 text-[9px] font-semibold flex items-center justify-between gap-1 min-w-0"
                      title={
                        shouldIgnorePartnerOrdersOnBlockedDate(isBlocked)
                          ? `${isBlocked.reason || 'Férias / Recesso'} — encomendas da planilha do parceiro ocultas nesta data`
                          : isBlocked.reason || 'Agenda Fechada'
                      }
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <Ban className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                        <span className="truncate">{isBlocked.reason || 'Agenda Fechada'}</span>
                      </div>
                      {shouldIgnorePartnerOrdersOnBlockedDate(isBlocked) && (
                        <span className="text-[8px] font-bold uppercase px-1 rounded bg-white/80 text-rose-700 shrink-0">
                          S/ Planilha
                        </span>
                      )}
                    </div>
                  )}

                  {/* Acontecimentos / Avisos da Planilha */}
                  {dayEvents.length > 0 && (
                    <div className="space-y-1">
                      {dayEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className="px-2 py-1 rounded-lg bg-sky-50 border border-sky-200/80 text-sky-900 text-[10px] font-medium flex items-center justify-between gap-1 min-w-0"
                          title="Aviso/acontecimento da planilha (não contabilizado como encomenda nem no financeiro)"
                        >
                          <div className="flex items-center gap-1 min-w-0">
                            <CalendarIcon className="w-2.5 h-2.5 text-sky-600 shrink-0" />
                            <span className="truncate">{ev.title}</span>
                          </div>
                          <span className="text-[8px] font-bold uppercase px-1 rounded bg-sky-100 text-sky-700 shrink-0">
                            Aviso
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Day Orders Stack */}
                  <div className="flex-1 space-y-1.5 min-w-0">
                    {cell.orders.map((ord) => {
                      const isPartner = ord.source === 'partner_excel';
                      const isFinished = ord.orderStatus === 'finished';
                      const isReady = ord.orderStatus === 'ready';
                      const isPreparing = ord.orderStatus === 'preparing';
                      const isCancelled = ord.orderStatus === 'cancelled';

                      const statusDot = isCancelled
                        ? 'bg-rose-500'
                        : isFinished
                        ? 'bg-emerald-600'
                        : isReady
                        ? 'bg-blue-600'
                        : isPreparing
                        ? 'bg-amber-600'
                        : 'bg-[#8C6D53]';

                      return (
                        <div
                          key={ord.id}
                          onClick={() => setSelectedOrderDetails(ord)}
                          className={`p-2 rounded-xl border text-[11px] leading-snug cursor-pointer transition-colors group/card min-w-0 space-y-1 ${
                            isCancelled
                              ? 'bg-rose-50/70 border-rose-200 text-rose-950 opacity-75'
                              : isPartner
                              ? 'bg-amber-50/80 border-amber-200/90 hover:border-amber-400 text-amber-950'
                              : 'bg-[#FAF7F2] border-[#E8DCD0] hover:border-[#C69255] text-[#241208]'
                          }`}
                        >
                          {/* Linha 1: Nome + Origem */}
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <span className="font-semibold text-[#241208] truncate flex items-center gap-1 min-w-0 flex-1">
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot}`} />
                              <span className={`truncate ${isCancelled ? 'line-through text-rose-800' : ''}`}>
                                {ord.customerName}
                              </span>
                            </span>
                            {isCancelled ? (
                              <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-rose-200 font-semibold text-rose-900 shrink-0 leading-none">
                                Cancel.
                              </span>
                            ) : isPartner ? (
                              <span
                                className={`text-[8px] px-1.5 py-0.5 rounded-full font-semibold shrink-0 leading-none ${
                                  ord.partnerInfo?.submittedVia === 'partner_portal'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : 'bg-amber-200/90 text-amber-900'
                                }`}
                              >
                                {ord.partnerInfo?.submittedVia === 'partner_portal' ? 'Portal' : 'Planilha'}
                              </span>
                            ) : ord.source === 'referral' ? (
                              <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-emerald-100 font-semibold text-emerald-800 shrink-0 leading-none">
                                Indic.
                              </span>
                            ) : ord.source === 'direct_whatsapp' ? (
                              <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-sky-100 font-semibold text-sky-800 shrink-0 leading-none">
                                Direto
                              </span>
                            ) : (
                              <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-stone-200/80 font-semibold text-stone-700 shrink-0 leading-none">
                                Site
                              </span>
                            )}
                          </div>

                          {/* Linha 2: Produto */}
                          <div className="text-[10px] text-[#7A6353] truncate">
                            {ord.items[0]?.productName || ord.notes || 'Doces de Festa'}
                            {ord.items.length > 1 ? ` (+${ord.items.length - 1})` : ''}
                          </div>

                          {ord.partnerInfo?.submittedBy && (
                            <div className="text-[9px] font-semibold text-emerald-800 truncate">
                              Por: {ord.partnerInfo.submittedBy}
                            </div>
                          )}

                          {/* Linha 3 (opcional): Sinal 50% */}
                          {ord.paymentScheme === 'half_deposit' && !isCancelled && (
                            <div className="flex flex-wrap items-center gap-1 text-[8px] font-semibold">
                              <span
                                className={`px-1.5 py-0.5 rounded-full leading-none ${
                                  ord.depositPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-200 text-amber-900'
                                }`}
                              >
                                {ord.depositPaid ? 'Sinal ✓' : 'Sinal ⏳'}
                              </span>
                              {ord.remainingPaid && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 leading-none">
                                  Quitado ✓
                                </span>
                              )}
                            </div>
                          )}

                          {/* Linha 4: Preço e Hora (nunca colide com botões!) */}
                          <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-[#5A3821] pt-1 border-t border-black/[0.06] min-w-0">
                            <span
                              className={`truncate tabular-nums ${
                                isCancelled
                                  ? 'line-through opacity-70'
                                  : ord.totalAmount <= 0
                                  ? 'text-amber-700 italic font-medium'
                                  : ''
                              }`}
                            >
                              {ord.totalAmount > 0 ? formatCurrency(ord.totalAmount) : 'A confirmar'}
                            </span>
                            {ord.scheduledTime && (
                              <span className="text-[9px] text-[#8E7765] tabular-nums shrink-0">
                                {ord.scheduledTime}
                              </span>
                            )}
                          </div>

                          {/* Linha 5: Ações rápidas dedicadas (sem esmagar valor/hora) */}
                          <div className="flex items-center justify-between gap-1 pt-0.5">
                            <div>
                              {isPartner && (
                                <button
                                  type="button"
                                  title={isFinished ? 'Marcar como pendente' : 'Marcar como feito'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const nextStatus = isFinished ? 'received' : 'finished';
                                    handleOrderStatusTransition(ord, nextStatus);
                                  }}
                                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold transition-all cursor-pointer inline-flex items-center gap-0.5 ${
                                    isFinished
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                      : 'bg-amber-200/70 hover:bg-emerald-100 text-amber-900 hover:text-emerald-800'
                                  }`}
                                >
                                  <Check className="w-2.5 h-2.5" />
                                  <span>{isFinished ? 'Feito' : 'Fazer'}</span>
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover/card:opacity-100 transition-opacity">
                              <button
                                type="button"
                                title="Editar encomenda"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditOrderModal(ord);
                                }}
                                className="p-1 rounded-md hover:bg-black/5 text-[#7A5A43] cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title="Excluir encomenda"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteOrder(ord);
                                }}
                                className="p-1 rounded-md hover:bg-rose-100 text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================= KANBAN VIEW ======================= */}
      {viewMode === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4 items-start">
          {agendaColumns.map((col) => {
            const columnOrders = preOrders.filter((o) => o.orderStatus === col.id);

            return (
              <div
                key={col.id}
                className="flex flex-col apple-card rounded-[22px] overflow-hidden min-w-0"
              >
                {/* Column Header */}
                <div className="px-4 py-3.5 border-b border-[#2E1609]/[0.07] flex items-center justify-between bg-[#FAF7F2]/80">
                  <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#241208]">
                    {col.title}
                  </span>
                  <span className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-semibold inline-flex items-center justify-center tabular-nums ${col.badgeColor}`}>
                    {columnOrders.length}
                  </span>
                </div>

                {/* Orders List */}
                <div className="p-3.5 flex-1 space-y-3 overflow-y-auto max-h-[700px] bg-[#FAF7F2]/40">
                  {columnOrders.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#8C6D53] border-2 border-dashed border-[#E8D5C4] rounded-2xl">
                      Nenhuma encomenda nesta etapa.
                    </div>
                  ) : (
                    columnOrders.map((order) => {
                      const nextStatus = nextStatusMap[order.orderStatus];
                      const prevStatus = prevStatusMap[order.orderStatus];
                      const isPartner = order.source === 'partner_excel';

                      return (
                        <div
                          key={order.id}
                          className={`p-4 rounded-2xl border shadow-2xs space-y-3 transition-all hover:shadow-xs ${
                            isPartner
                              ? 'bg-amber-50/70 border-amber-200'
                              : 'bg-white border-[#D5BFA8]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[10px] font-bold text-[#7A5A43]">
                                  {order.orderNumber}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold ${
                                    isPartner
                                      ? 'bg-amber-200 text-amber-900'
                                      : order.source === 'referral'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : order.source === 'direct_whatsapp'
                                      ? 'bg-sky-100 text-sky-800'
                                      : 'bg-stone-100 text-[#5A3821]'
                                  }`}
                                >
                                  {getOrderSourceLabel(order.source)}
                                </span>
                              </div>
                              <h4 className="font-serif text-sm font-bold text-[#2E1609] mt-0.5">
                                {order.customerName}
                              </h4>
                            </div>

                            <button
                              onClick={() => setSelectedOrderForPrint(order)}
                              className="p-1.5 rounded-lg hover:bg-[#EFE4D8] text-[#7A5A43] transition-colors"
                              title="Imprimir Ficha de Produção"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Data de Retirada */}
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#5A3821] p-2 rounded-xl bg-white/80 border border-[#E8D5C4]">
                            <CalendarIcon className="w-3.5 h-3.5 text-[#C69255]" />
                            <span>
                              {order.scheduledDate.split('-').reverse().join('/')} às {order.scheduledTime}
                            </span>
                          </div>

                          {/* Resumo dos Itens */}
                          <div className="space-y-1 text-xs text-[#2E1609]">
                            {order.items.map((it, idx) => (
                              <div key={idx} className="font-medium">
                                • {it.quantity}x {it.productName}
                              </div>
                            ))}
                            {order.notes && (
                              <div className="text-[11px] text-[#7A5A43] bg-white p-2 rounded-lg border border-[#E8D5C4] italic mt-1.5">
                                "{order.notes}"
                              </div>
                            )}
                          </div>

                          {/* Condição de Pagamento / Sinal */}
                          <div className="p-2 rounded-xl bg-white/90 border border-[#E8D5C4] text-[10px] space-y-1">
                            <div className="flex items-center justify-between text-[#7A5A43]">
                              <span className="font-semibold">
                                {order.paymentMethod === 'card_link' ? 'Cartão de Crédito' : 'Pix Direto'}
                              </span>
                              <span className={`font-bold ${order.totalAmount > 0 ? 'text-[#2E1609]' : 'text-amber-700 italic'}`}>
                                {order.totalAmount > 0 ? formatCurrency(order.totalAmount) : 'Valor a confirmar'}
                              </span>
                            </div>

                            {order.paymentScheme === 'half_deposit' ? (
                              <div className="flex items-center gap-1.5 pt-0.5 border-t border-[#F2E8DF]">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-bold text-[9px] ${
                                    order.depositPaid
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-900'
                                  }`}
                                >
                                  {order.depositPaid ? 'Sinal 50% Pago' : 'Sinal 50% Pendente'}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded font-bold text-[9px] ${
                                    order.remainingPaid
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-stone-100 text-stone-700'
                                  }`}
                                >
                                  {order.remainingPaid ? 'Restante Pago' : '50% na Véspera'}
                                </span>
                              </div>
                            ) : (
                              <div className="text-[9px] text-[#7A5A43]">
                                <span>Pagamento Integral (100%)</span>
                              </div>
                            )}
                          </div>

                          {/* Footer & Actions */}
                          <div className="pt-2.5 border-t border-[#E8D5C4] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={
                                  order.totalAmount > 0
                                    ? 'font-serif font-bold text-sm text-[#2E1609] tabular-nums whitespace-nowrap'
                                    : 'text-xs font-semibold text-amber-700 italic whitespace-nowrap'
                                }
                              >
                                {order.totalAmount > 0 ? formatCurrency(order.totalAmount) : 'A confirmar'}
                              </span>
                              {order.orderStatus === 'cancelled' && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold leading-none">
                                  Cancelada
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              {isPartner && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = order.orderStatus === 'finished' ? 'received' : 'finished';
                                    handleOrderStatusTransition(order, next);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                                    order.orderStatus === 'finished'
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                      : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                  }`}
                                  title="Marcar se você já fez a encomenda do parceiro"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{order.orderStatus === 'finished' ? '✓ Já Fiz' : 'Marcar Feito'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditOrderModal(order)}
                                className="p-1.5 rounded-lg hover:bg-[#EFE4D8] text-[#5A3821] transition-colors cursor-pointer"
                                title="Editar Encomenda"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelOrder(order)}
                                className="p-1.5 rounded-lg hover:bg-amber-100 text-amber-800 transition-colors cursor-pointer"
                                title={order.orderStatus === 'cancelled' ? 'Reativar Encomenda' : 'Cancelar Encomenda'}
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteOrder(order)}
                                className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-700 transition-colors cursor-pointer"
                                title="Excluir Encomenda Definitivamente"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>

                              {prevStatus && (
                                <button
                                  onClick={() => handleOrderStatusTransition(order, prevStatus)}
                                  className="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-[10px] font-semibold flex items-center gap-0.5 cursor-pointer ml-1"
                                  title="Voltar etapa"
                                >
                                  <ChevronLeft className="w-3 h-3" />
                                </button>
                              )}
                              {nextStatus && (
                                <button
                                  onClick={() => handleOrderStatusTransition(order, nextStatus)}
                                  className="px-2.5 py-1 rounded-lg bg-[#2E1609] hover:bg-[#1A0B03] text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                                  title="Avançar etapa"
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
      )}

      {/* ======================= ORDER DETAILS MODAL ======================= */}
      {selectedOrderDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1108]/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl p-6 sm:p-7 space-y-5 border border-[#D5BFA8] text-xs">
            <div className="flex items-center justify-between border-b border-[#E8D5C4] pb-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#7A5A43]">
                    {selectedOrderDetails.orderNumber}
                  </span>
                  {selectedOrderDetails.orderStatus === 'cancelled' && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px]">
                      Cancelada
                    </span>
                  )}
                </div>
                <h3 className="font-serif text-lg sm:text-xl font-bold text-[#2E1609]">
                  {selectedOrderDetails.customerName}
                </h3>
              </div>
              <button
                onClick={() => setSelectedOrderDetails(null)}
                className="w-8 h-8 rounded-full hover:bg-[#EFE4D8] flex items-center justify-center text-[#7A5A43]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedOrderDetails.orderStatus === 'cancelled' && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <div>
                    <strong className="block font-bold">Esta encomenda está CANCELADA</strong>
                    <span className="text-[10px] text-rose-700">A data não está mais ocupando capacidade de produção.</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCancelOrder(selectedOrderDetails)}
                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-100 border border-rose-300 text-rose-800 text-[10px] font-bold cursor-pointer transition-colors shrink-0"
                >
                  Reativar Encomenda
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4]">
              <div>
                <span className="text-[#8C6D53] text-[10px] block">Data de Retirada:</span>
                <span className="font-bold text-sm text-[#2E1609]">
                  {selectedOrderDetails.scheduledDate.split('-').reverse().join('/')} às{' '}
                  {selectedOrderDetails.scheduledTime}
                </span>
              </div>
              <div>
                <span className="text-[#8C6D53] text-[10px] block">Origem do Pedido:</span>
                <span className="font-bold text-sm text-[#2E1609]">
                  {getOrderSourceLabel(selectedOrderDetails.source)}
                </span>
              </div>
            </div>

            {/* Itens */}
            <div className="space-y-2">
              <span className="font-bold text-xs uppercase tracking-wider text-[#6E4F38] block">
                Itens da Encomenda
              </span>
              <div className="p-3.5 rounded-xl border border-[#E8D5C4] bg-white space-y-2">
                {selectedOrderDetails.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between font-semibold text-xs">
                    <span>{it.quantity}x {it.productName}</span>
                    <span>{formatCurrency(it.totalPrice)}</span>
                  </div>
                ))}
                {selectedOrderDetails.notes && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-xs">
                    <strong>Observação do Parceiro:</strong> {selectedOrderDetails.notes}
                  </div>
                )}
              </div>
            </div>

            {/* Detalhes Financeiros & Sinal 50% */}
            <div className="space-y-2">
              <span className="font-bold text-xs uppercase tracking-wider text-[#6E4F38] block">
                Controle de Pagamento & Sinal
              </span>

              <div className="p-3.5 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#2E1609]">
                    {selectedOrderDetails.paymentMethod === 'card_link' ? (
                      <>
                        <CreditCard className="w-4 h-4 text-[#C69255]" />
                        <span>Cartão de Crédito (Link Direto)</span>
                      </>
                    ) : (
                      <>
                        <QrCode className="w-4 h-4 text-[#C69255]" />
                        <span>Pix Direto ({settings.pixKey})</span>
                      </>
                    )}
                  </div>
                  <span className={`font-bold text-sm ${selectedOrderDetails.totalAmount > 0 ? 'text-[#2E1609]' : 'text-amber-700 italic'}`}>
                    {selectedOrderDetails.totalAmount > 0
                      ? formatCurrency(selectedOrderDetails.totalAmount)
                      : 'Valor a confirmar'}
                  </span>
                </div>

                {selectedOrderDetails.source === 'partner_excel' ? (
                  <div className="pt-2 border-t border-[#E8D5C4] space-y-2 text-xs">
                    {selectedOrderDetails.partnerInfo?.submittedBy && (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 flex flex-wrap items-center justify-between gap-1">
                        <span>
                          Registrado no Portal por:{' '}
                          <strong>{selectedOrderDetails.partnerInfo.submittedBy}</strong>
                        </span>
                        {selectedOrderDetails.partnerInfo.submittedAt && (
                          <span className="text-emerald-800 tabular-nums">
                            {formatDateTime(selectedOrderDetails.partnerInfo.submittedAt)}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[#2E1609] block">
                          Pagamento Quinzenal do Parceiro
                        </span>
                        <span className="text-[10px] text-[#7A5A43]">
                          Entregar não contabiliza no caixa — só quando o parceiro acertar a quinzena.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextStatus =
                            selectedOrderDetails.paymentStatus === 'paid' ? 'pending' : 'paid';
                          markOrderPaymentStatus(selectedOrderDetails.id, nextStatus);
                          setSelectedOrderDetails((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  paymentStatus: nextStatus,
                                  paymentConfirmedByUser: nextStatus === 'paid',
                                }
                              : null
                          );
                        }}
                        className={`px-3 py-1.5 rounded-lg text-[10px] font-bold shrink-0 transition-colors cursor-pointer ${
                          selectedOrderDetails.paymentStatus === 'paid'
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                        }`}
                      >
                        {selectedOrderDetails.paymentStatus === 'paid'
                          ? '✓ Acerto Pago'
                          : 'Marcar Acerto Pago'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 pt-2 border-t border-[#E8D5C4]">
                    {selectedOrderDetails.source === 'storefront' && (
                      <div className="text-[10px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        Pedido pelo site: o sinal (50%) entra automaticamente e o restante entra no caixa ao marcar como <strong>Entregue</strong>.
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      {/* Sinal 50% */}
                      <div className="p-2.5 rounded-xl bg-white border border-[#D5BFA8] space-y-1.5">
                        <div className="text-[10px] text-[#7A5A43] font-semibold">
                          Sinal de 50%:
                        </div>
                        <div className="font-bold text-sm text-[#2E1609]">
                          {formatCurrency(
                            selectedOrderDetails.depositAmount ?? selectedOrderDetails.totalAmount * 0.5
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextVal = !(
                              selectedOrderDetails.depositPaid ||
                              selectedOrderDetails.paymentStatus === 'paid'
                            );
                            markOrderDepositPaid(selectedOrderDetails.id, nextVal);
                            setSelectedOrderDetails((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    paymentScheme: 'half_deposit',
                                    depositPaid: nextVal,
                                    paymentStatus:
                                      nextVal && prev.remainingPaid ? 'paid' : 'pending',
                                  }
                                : null
                            );
                          }}
                          className={`w-full py-1.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                            selectedOrderDetails.depositPaid ||
                            selectedOrderDetails.paymentStatus === 'paid'
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                          }`}
                        >
                          {selectedOrderDetails.depositPaid ||
                          selectedOrderDetails.paymentStatus === 'paid'
                            ? '✓ Sinal 50% Pago'
                            : 'Marcar Sinal Pago'}
                        </button>
                      </div>

                      {/* Restante 50% / Total */}
                      <div className="p-2.5 rounded-xl bg-white border border-[#D5BFA8] space-y-1.5">
                        <div className="text-[10px] text-[#7A5A43] font-semibold">
                          Restante (Quitar Total):
                        </div>
                        <div className="font-bold text-sm text-[#2E1609]">
                          {formatCurrency(
                            selectedOrderDetails.remainingAmount ?? selectedOrderDetails.totalAmount * 0.5
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const isCurrentlyPaid =
                              selectedOrderDetails.remainingPaid ||
                              selectedOrderDetails.paymentStatus === 'paid';
                            if (isCurrentlyPaid) {
                              markOrderRemainingPaid(selectedOrderDetails.id, false);
                              setSelectedOrderDetails((prev) =>
                                prev
                                  ? { ...prev, remainingPaid: false, paymentStatus: 'pending' }
                                  : null
                              );
                            } else {
                              markOrderPaymentStatus(selectedOrderDetails.id, 'paid');
                              setSelectedOrderDetails((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      depositPaid: true,
                                      remainingPaid: true,
                                      paymentStatus: 'paid',
                                    }
                                  : null
                              );
                            }
                          }}
                          className={`w-full py-1.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                            selectedOrderDetails.remainingPaid ||
                            selectedOrderDetails.paymentStatus === 'paid'
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-stone-200 text-stone-800 hover:bg-stone-300'
                          }`}
                        >
                          {selectedOrderDetails.remainingPaid ||
                          selectedOrderDetails.paymentStatus === 'paid'
                            ? '✓ Total Quitado'
                            : 'Marcar Total Pago'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Controle de Produção / Ações da Encomenda */}
            {selectedOrderDetails.source === 'partner_excel' ? (
              <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-300 space-y-3">
                <div className="flex items-start gap-2.5">
                  <FileSpreadsheet className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-[#2E1609] text-xs">
                      Encomenda Sincronizada da Planilha do Parceiro (OneDrive)
                    </h4>
                    <p className="text-[11px] text-[#7A5A43] mt-0.5">
                      Esta encomenda é atualizada pelo parceiro na planilha. No sistema, você controla apenas se ela já foi feita ou não para seu fluxo de trabalho.
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-amber-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#2E1609]">
                    Status de Produção no Ateliê:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = selectedOrderDetails.orderStatus === 'finished' ? 'received' : 'finished';
                      handleOrderStatusTransition(selectedOrderDetails, next);
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                      selectedOrderDetails.orderStatus === 'finished'
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                        : 'bg-white hover:bg-emerald-50 border border-emerald-400 text-emerald-800'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {selectedOrderDetails.orderStatus === 'finished'
                        ? '✓ Encomenda Feita'
                        : 'Marcar como Feito'}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Status Change Buttons */}
                <div className="space-y-2">
                  <span className="font-bold text-xs uppercase tracking-wider text-[#6E4F38] block">
                    Alterar Status de Produção
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {agendaColumns.map((col) => (
                      <button
                        key={col.id}
                        onClick={() => handleOrderStatusTransition(selectedOrderDetails, col.id)}
                        className={`p-2 rounded-xl text-[10px] font-bold text-center border transition-all cursor-pointer ${
                          selectedOrderDetails.orderStatus === col.id
                            ? 'bg-[#2E1609] text-white border-[#2E1609] shadow-xs'
                            : 'bg-[#FAF7F3] hover:bg-[#EFE4D8] border-[#D5BFA8] text-[#5A3821]'
                        }`}
                      >
                        {col.title.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Status da Baixa Automática no Estoque */}
            {(() => {
              const liveOrd =
                orders.find((o) => o.id === selectedOrderDetails.id) || selectedOrderDetails;
              if (!liveOrd.stockDeducted && !(liveOrd.stockMissingRecipes && liveOrd.stockMissingRecipes.length > 0)) {
                return null;
              }
              const deductedTotalCost = (liveOrd.stockDeductedItems || []).reduce(
                (sum, d) => sum + (Number(d.estimatedCost) || 0),
                0
              );
              return (
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#241208] inline-flex items-center gap-1.5">
                      <Boxes className="w-3.5 h-3.5 text-[#9B6B36]" />
                      {liveOrd.stockDeducted
                        ? `Baixa automática aplicada (${liveOrd.stockDeductedItems?.length || 0} insumos)`
                        : 'Baixa de estoque pendente de receita'}
                    </span>
                    {deductedTotalCost > 0 && (
                      <span className="font-semibold text-[#6A5545] tabular-nums">
                        Custo: {formatCurrency(deductedTotalCost)}
                      </span>
                    )}
                  </div>
                  {liveOrd.stockDeductedItems && liveOrd.stockDeductedItems.length > 0 && (
                    <p className="text-[10.5px] text-[#6E5949] leading-relaxed">
                      {liveOrd.stockDeductedItems
                        .slice(0, 5)
                        .map((d) => `${d.name} (-${d.quantity.toLocaleString('pt-BR')}${d.unit})`)
                        .join(' · ')}
                      {liveOrd.stockDeductedItems.length > 5
                        ? ` e +${liveOrd.stockDeductedItems.length - 5}`
                        : ''}
                    </p>
                  )}
                  {liveOrd.stockMissingRecipes && liveOrd.stockMissingRecipes.length > 0 && (
                    <p className="text-[10.5px] text-amber-800 bg-amber-50 border border-amber-200/70 rounded-xl px-2.5 py-1.5">
                      Sem receita cadastrada na Ficha Técnica: {liveOrd.stockMissingRecipes.join(', ')}.
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Editar, Cancelar e Excluir — disponível para TODAS as encomendas (inclusive Parceiro) */}
            <div className="space-y-2 pt-2 border-t border-[#E8D5C4]">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => openEditOrderModal(selectedOrderDetails)}
                  className="p-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-[#FAF7F3] hover:bg-[#EFE4D8] border border-[#D5BFA8] text-[#2E1609] transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>Editar</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCancelOrder(selectedOrderDetails)}
                  className={`p-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    selectedOrderDetails.orderStatus === 'cancelled'
                      ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                      : 'bg-white hover:bg-rose-50 border-stone-200 text-stone-700 hover:text-rose-700'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {selectedOrderDetails.orderStatus === 'cancelled' ? 'Reativar' : 'Cancelar'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteOrder(selectedOrderDetails)}
                  className="p-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Excluir</span>
                </button>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="pt-3 border-t border-[#E8D5C4] flex items-center justify-between gap-3">
              <div className="font-serif font-bold text-base text-[#2E1609]">
                Total: {formatCurrency(selectedOrderDetails.totalAmount)}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setSelectedOrderForPrint(selectedOrderDetails);
                    setSelectedOrderDetails(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-[#FAF7F3] border border-[#D5BFA8] text-[#2E1609] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir Ficha</span>
                </button>
                <button
                  onClick={() => setSelectedOrderDetails(null)}
                  className="px-4 py-2 rounded-xl bg-[#2E1609] text-white font-semibold text-xs cursor-pointer"
                >
                  Concluir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODAL DE EDITAR ENCOMENDA (TODAS, INCLUSIVE PARCEIRO) ======================= */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1108]/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6 space-y-4 border border-stone-200 text-xs">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-serif text-base font-bold text-[#2E1609]">
                Editar encomenda {editingOrder.orderNumber}
              </h3>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="w-7 h-7 rounded-full hover:bg-stone-100 flex items-center justify-center text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditOrder} className="space-y-3">
              <div>
                <label className="block font-semibold text-stone-700 mb-1">Cliente / Evento</label>
                <input
                  type="text"
                  required
                  value={editForm.customerName}
                  onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:border-[#2E1609] outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Data</label>
                  <input
                    type="date"
                    required
                    value={editForm.scheduledDate}
                    onChange={(e) => setEditForm({ ...editForm, scheduledDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:border-[#2E1609] outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Horário</label>
                  <input
                    type="time"
                    required
                    value={editForm.scheduledTime}
                    onChange={(e) => setEditForm({ ...editForm, scheduledTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:border-[#2E1609] outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Valor (R$)</label>
                  <input
                    type="text"
                    required
                    value={editForm.totalAmount}
                    onChange={(e) => setEditForm({ ...editForm, totalAmount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:border-[#2E1609] outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Telefone</label>
                  <input
                    type="text"
                    value={editForm.customerPhone}
                    onChange={(e) => setEditForm({ ...editForm, customerPhone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:border-[#2E1609] outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Origem do Pedido</label>
                <AppleSelect
                  value={editForm.source}
                  onChange={(val) => setEditForm({ ...editForm, source: val as OrderSource })}
                  size="sm"
                  options={[
                    { value: 'direct_whatsapp', label: 'Contato Direto (WhatsApp / Telefone)' },
                    { value: 'referral', label: 'Indicação' },
                    { value: 'storefront', label: 'Loja Online (Site)' },
                    { value: 'partner_excel', label: 'Planilha Parceiro (Quinzenal)' },
                  ]}
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Descrição / Produto</label>
                <input
                  type="text"
                  value={editForm.productName}
                  onChange={(e) => setEditForm({ ...editForm, productName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:border-[#2E1609] outline-hidden"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Observações</label>
                <input
                  type="text"
                  value={editForm.notes}
                  onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:border-[#2E1609] outline-hidden"
                />
              </div>

              <div className="pt-2 border-t border-stone-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL DE NOVA ENCOMENDA MANUAL ======================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#1F1108]/60 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl p-5 sm:p-6 space-y-4 border border-[#D5BFA8] text-xs">
            <div className="flex items-center justify-between border-b border-[#E8D5C4] pb-3">
              <h3 className="font-serif text-lg font-bold text-[#2E1609]">
                Nova Encomenda
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="w-7 h-7 rounded-full hover:bg-[#EFE4D8] flex items-center justify-center text-[#7A5A43] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateOrder} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Nome do Cliente / Evento</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Vanessa (Aniversário)"
                    value={newOrderForm.customerName}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, customerName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden font-medium"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">WhatsApp / Telefone (opcional)</label>
                  <input
                    type="tel"
                    placeholder="(44) 99999-9999"
                    value={newOrderForm.customerPhone}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, customerPhone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Data de Retirada</label>
                  <input
                    type="date"
                    required
                    value={newOrderForm.scheduledDate}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, scheduledDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">Horário</label>
                  <input
                    type="time"
                    required
                    value={newOrderForm.scheduledTime}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, scheduledTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden"
                  />
                </div>
              </div>

              {/* Origem do Pedido */}
              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">Origem da Encomenda</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'direct_whatsapp', label: 'Contato Direto' },
                      { id: 'referral', label: 'Indicação' },
                      { id: 'storefront', label: 'Loja Online' },
                      { id: 'partner_excel', label: 'Parceiro' },
                    ] as const
                  ).map((orig) => (
                    <button
                      key={orig.id}
                      type="button"
                      onClick={() => setNewOrderForm({ ...newOrderForm, source: orig.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer ${
                        newOrderForm.source === orig.id
                          ? 'bg-[#2E1609] text-white border-[#2E1609]'
                          : 'bg-white text-[#5A3821] border-[#D5BFA8] hover:bg-[#FAF7F3]'
                      }`}
                    >
                      {orig.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Itens do Cardápio de Encomendas */}
              <div className="p-3.5 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-[#2E1609]">Itens do Cardápio de Encomendas</span>
                  <div className="inline-flex rounded-lg bg-white border border-[#D5BFA8] p-0.5 text-[10px]">
                    {(
                      [
                        { id: 'menu', label: 'Cardápio' },
                        { id: 'flavor', label: 'Por Sabor' },
                        { id: 'custom', label: 'Outro' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setItemPickerMode(tab.id)}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                          itemPickerMode === tab.id
                            ? 'bg-[#2E1609] text-white'
                            : 'text-[#7A5A43] hover:text-[#2E1609]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {itemPickerMode === 'menu' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-9">
                        <AppleSelect
                          value={selectedMenuProductId}
                          onChange={(nextId) => {
                            setSelectedMenuProductId(nextId);
                            if (newOrderItems.length === 0) {
                              const prod = products.find((p) => p.id === nextId);
                              if (prod) {
                                setNewOrderForm((prev) => ({
                                  ...prev,
                                  totalAmount: Math.round(prod.price * Math.max(1, selectedMenuQty) * 100) / 100,
                                }));
                              }
                            }
                          }}
                          size="sm"
                          searchable
                          placeholder="Selecione um item do cardápio..."
                          options={[
                            ...customOrderMenuProducts.map((p) => ({
                              value: p.id,
                              label: `${p.name} — ${formatCurrency(p.price)}`,
                              hint: 'Encomendas',
                            })),
                            ...otherMenuProducts.map((p) => ({
                              value: p.id,
                              label: `${p.name} — ${formatCurrency(p.price)}`,
                              hint: 'Cardápio',
                            })),
                          ]}
                        />
                      </div>

                      <input
                        type="number"
                        min={1}
                        value={selectedMenuQty}
                        onChange={(e) => {
                          const qty = Math.max(1, parseInt(e.target.value, 10) || 1);
                          setSelectedMenuQty(qty);
                          if (newOrderItems.length === 0) {
                            const prod =
                              products.find((p) => p.id === selectedMenuProductId) ||
                              customOrderMenuProducts[0];
                            if (prod) {
                              setNewOrderForm((prev) => ({
                                ...prev,
                                totalAmount: Math.round(prod.price * qty * 100) / 100,
                              }));
                            }
                          }
                        }}
                        title="Quantidade"
                        className="sm:col-span-3 w-full px-3 py-2 rounded-xl border border-[#D5BFA8] bg-white focus:border-[#2E1609] outline-hidden text-center font-semibold"
                      />
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Sabores / detalhes (opcional — ex: 50 Ninho c/ Nutella, 50 Ferrero)"
                        value={selectedMenuDetail}
                        onChange={(e) => setSelectedMenuDetail(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded-xl border border-[#D5BFA8] bg-white focus:border-[#2E1609] outline-hidden text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={handleAddDraftItem}
                        className="px-3 py-1.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Adicionar
                      </button>
                    </div>
                  </div>
                )}

                {itemPickerMode === 'flavor' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-8">
                        <AppleSelect
                          value={selectedFlavorId}
                          onChange={(nextId) => {
                            setSelectedFlavorId(nextId);
                            if (newOrderItems.length === 0) {
                              const opt = sweetFlavorOptions.find((f) => f.id === nextId);
                              if (opt) {
                                const unit = getFlavorUnitPrice(opt);
                                setNewOrderForm((prev) => ({
                                  ...prev,
                                  totalAmount: Math.round(unit * Math.max(1, selectedFlavorQty) * 100) / 100,
                                }));
                              }
                            }
                          }}
                          size="sm"
                          searchable
                          placeholder="Selecione um sabor..."
                          options={[
                            ...sweetFlavorOptions
                              .filter((f) => f.type === 'sweet_traditional')
                              .map((f) => ({
                                value: f.id,
                                label: `${f.name} — R$ 1,40/un`,
                                hint: 'Tradicional',
                              })),
                            ...sweetFlavorOptions
                              .filter((f) => f.type === 'sweet_gourmet')
                              .map((f) => ({
                                value: f.id,
                                label: `${f.name} — R$ 1,80/un`,
                                hint: 'Gourmet',
                              })),
                            ...sweetFlavorOptions
                              .filter((f) => f.type === 'sweet_fine')
                              .map((f) => ({
                                value: f.id,
                                label: `${f.name} — ${formatCurrency(getFlavorUnitPrice(f))}/un`,
                                hint: 'Fino',
                              })),
                          ]}
                        />
                      </div>

                      <div className="sm:col-span-4 flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={selectedFlavorQty}
                          onChange={(e) => {
                            const qty = Math.max(1, parseInt(e.target.value, 10) || 1);
                            setSelectedFlavorQty(qty);
                            if (newOrderItems.length === 0) {
                              const opt =
                                sweetFlavorOptions.find((f) => f.id === selectedFlavorId) ||
                                sweetFlavorOptions[0];
                              if (opt) {
                                setNewOrderForm((prev) => ({
                                  ...prev,
                                  totalAmount: Math.round(getFlavorUnitPrice(opt) * qty * 100) / 100,
                                }));
                              }
                            }
                          }}
                          className="w-full px-2.5 py-2 rounded-xl border border-[#D5BFA8] bg-white focus:border-[#2E1609] outline-hidden text-center font-semibold"
                        />
                        <span className="text-[10px] text-[#7A5A43] shrink-0">un</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {[25, 50, 100].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setSelectedFlavorQty(preset);
                              if (newOrderItems.length === 0) {
                                const opt =
                                  sweetFlavorOptions.find((f) => f.id === selectedFlavorId) ||
                                  sweetFlavorOptions[0];
                                if (opt) {
                                  setNewOrderForm((prev) => ({
                                    ...prev,
                                    totalAmount: Math.round(getFlavorUnitPrice(opt) * preset * 100) / 100,
                                  }));
                                }
                              }
                            }}
                            className={`px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                              selectedFlavorQty === preset
                                ? 'bg-[#EFE4D8] border-[#C69255] text-[#2E1609]'
                                : 'bg-white border-[#D5BFA8] text-[#7A5A43]'
                            }`}
                          >
                            {preset} un
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleAddDraftItem}
                        className="px-3 py-1.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Adicionar
                      </button>
                    </div>
                  </div>
                )}

                {itemPickerMode === 'custom' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        placeholder="Ex: Bolo 2kg tema Stitch + 50 doces"
                        value={customItemName}
                        onChange={(e) => setCustomItemName(e.target.value)}
                        className="sm:col-span-7 px-3 py-2 rounded-xl border border-[#D5BFA8] bg-white focus:border-[#2E1609] outline-hidden"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Valor R$"
                        value={customItemPrice}
                        onChange={(e) => setCustomItemPrice(e.target.value)}
                        className="sm:col-span-3 px-2.5 py-2 rounded-xl border border-[#D5BFA8] bg-white focus:border-[#2E1609] outline-hidden"
                      />
                      <button
                        type="button"
                        onClick={handleAddDraftItem}
                        className="sm:col-span-2 px-2.5 py-2 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Lista de Itens Adicionados */}
                {newOrderItems.length > 0 && (
                  <div className="pt-2 border-t border-[#E8D5C4] space-y-1.5">
                    {newOrderItems.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2 bg-white px-3 py-1.5 rounded-xl border border-[#E8D5C4]"
                      >
                        <span className="text-[11px] font-medium text-[#2E1609] truncate">
                          {it.quantity}x {it.productName}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-bold text-[#5A3821]">
                            {formatCurrency(it.totalPrice)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveDraftItem(it.id)}
                            className="p-0.5 rounded hover:bg-rose-50 text-stone-400 hover:text-rose-600 cursor-pointer"
                            title="Remover item"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Valor Total + Pagamento */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-4">
                  <label className="block font-semibold text-[#2E1609] mb-1">Valor Total (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={newOrderForm.totalAmount}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, totalAmount: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden font-bold text-[#2E1609]"
                  />
                </div>

                <div className="sm:col-span-8">
                  {newOrderForm.source === 'partner_excel' ? (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                      <strong>Saque do Parceiro:</strong> entra na previsão e vai pro caixa quando você incluir esta encomenda em um saque no Financeiro.
                    </div>
                  ) : (
                    <div>
                      <label className="block font-semibold text-[#2E1609] mb-1">Pagamento Recebido</label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'pending', label: 'A Receber' },
                            { id: 'half_paid', label: 'Sinal 50%' },
                            { id: 'full_paid', label: 'Total 100%' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setNewOrderForm({ ...newOrderForm, paymentOption: opt.id })}
                            className={`py-2 px-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer ${
                              newOrderForm.paymentOption === opt.id
                                ? 'bg-[#2E1609] text-white border-[#2E1609]'
                                : 'bg-white text-[#5A3821] border-[#D5BFA8] hover:bg-[#FAF7F3]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {newOrderForm.source !== 'partner_excel' && (
                <div className="p-3.5 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#2E1609]">
                      Fidelidade · Lembrete para o próximo ano (opcional)
                    </span>
                    <span className="text-[10px] text-[#9B6B36] font-medium">
                      Salva automático em Clientes
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-7">
                      <input
                        type="text"
                        placeholder="Ex: Aniversário do Miguel, Bodas de Papel..."
                        value={newOrderForm.eventLabel}
                        onChange={(e) => setNewOrderForm({ ...newOrderForm, eventLabel: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-[#D5BFA8] bg-white focus:border-[#2E1609] outline-hidden"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <AppleSelect
                        value={newOrderForm.eventType}
                        onChange={(val) =>
                          setNewOrderForm({
                            ...newOrderForm,
                            eventType: val as CustomerEventType,
                          })
                        }
                        size="sm"
                        options={(Object.keys(CUSTOMER_EVENT_TYPE_LABELS) as CustomerEventType[]).map((key) => ({
                          value: key,
                          label: CUSTOMER_EVENT_TYPE_LABELS[key],
                        }))}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">Observações (opcional)</label>
                <input
                  type="text"
                  placeholder="Ex: tema da festa, entrega, trocar sabor..."
                  value={newOrderForm.notes}
                  onChange={(e) => setNewOrderForm({ ...newOrderForm, notes: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#D5BFA8] focus:border-[#2E1609] outline-hidden"
                />
              </div>

              <div className="pt-3 border-t border-[#E8D5C4] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#2E1609] hover:bg-[#1A0B03] text-white font-semibold cursor-pointer"
                >
                  Salvar Encomenda
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: FECHAMENTO DE AGENDA / BLOQUEIO DE PERÍODO (DO DIA X AO DIA Y) ======================= */}
      {isBlockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-xl bg-white rounded-3xl border border-[#D5BFA8] shadow-2xl p-6 sm:p-7 space-y-6 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-[#EFE4D8] pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600 shrink-0">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-serif text-lg font-bold text-[#2E1609]">
                    Férias e Fechamento de Agenda
                  </h2>
                  <p className="text-xs text-[#7A5A43]">
                    Defina um período de férias/recesso ou feche datas pontuais — bloqueia novos pedidos no site e opcionalmente oculta a planilha do parceiro.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsBlockModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-[#FAF7F3] text-[#7A5A43] hover:text-[#2E1609] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Formulário de Intervalo (Dia X ao Dia Y) */}
            <form onSubmit={handleBlockPeriod} className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-3.5">
                <span className="text-xs font-bold text-[#2E1609] block">
                  Definir Período de Fechamento:
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#7A5A43] mb-1">
                      Do Dia (Data Inicial) *
                    </label>
                    <input
                      type="date"
                      required
                      value={blockStartDate}
                      onChange={(e) => {
                        setBlockStartDate(e.target.value);
                        if (!blockEndDate || blockEndDate < e.target.value) {
                          setBlockEndDate(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#D5BFA8] text-xs bg-white text-[#2E1609] focus:outline-hidden focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#7A5A43] mb-1">
                      Ao Dia (Data Final)
                    </label>
                    <input
                      type="date"
                      min={blockStartDate}
                      value={blockEndDate}
                      onChange={(e) => setBlockEndDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#D5BFA8] text-xs bg-white text-[#2E1609] focus:outline-hidden focus:border-red-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#7A5A43] mb-1">
                    Motivo do Fechamento / Férias
                  </label>
                  <input
                    type="text"
                    value={blockReason}
                    onChange={(e) => handleSelectBlockReason(e.target.value)}
                    placeholder="Ex: Férias do Ateliê, Capacidade Esgotada, Feriado"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#D5BFA8] text-xs bg-white text-[#2E1609] focus:outline-hidden focus:border-red-500"
                  />
                  {/* Atalhos Rápidos */}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {['Férias do Ateliê', 'Feriado / Recesso', 'Capacidade Esgotada', 'Evento Exclusivo', 'Manutenção'].map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => handleSelectBlockReason(reason)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                          blockReason === reason
                            ? 'bg-red-100 text-red-900 border-red-300'
                            : 'bg-white text-[#7A5A43] border-[#E8D5C4] hover:bg-[#FAF7F3]'
                        }`}
                      >
                        {reason}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Toggle: Ocultar encomendas da planilha do parceiro no período */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/80 border border-amber-200/90 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={blockIgnorePartnerOrders}
                    onChange={(e) => setBlockIgnorePartnerOrders(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 accent-amber-700 cursor-pointer shrink-0"
                  />
                  <div className="space-y-0.5 min-w-0">
                    <span className="block text-xs font-semibold text-amber-950">
                      Ocultar encomendas da planilha do parceiro neste período
                    </span>
                    <span className="block text-[11px] text-amber-900/80 leading-snug">
                      Ideal para <strong>Férias / Recesso</strong>: festas lançadas na planilha do parceiro nessas datas não aparecem no calendário nem entram no financeiro. Se reabrir a data depois, elas voltam automaticamente.
                    </span>
                  </div>
                </label>

                <div className="pt-1">
                  <button
                    type="submit"
                    className="w-full py-3 bg-red-700 hover:bg-red-800 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                    <span>
                      {blockIgnorePartnerOrders
                        ? 'Salvar Período de Férias / Fechar Agenda'
                        : 'Fechar Agenda no Período Selecionado'}
                    </span>
                  </button>
                </div>
              </div>
            </form>

            {/* Lista de Datas Atualmente Fechadas */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#2E1609]">
                  Datas Atualmente Fechadas ({settings.blockedDates?.length || 0}):
                </span>
                {(settings.blockedDates?.length || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDialog({
                        title: 'Reabrir todas as datas?',
                        description:
                          'Todas as datas bloqueadas / férias serão removidas e a agenda voltará a ficar totalmente livre.',
                        variant: 'warning',
                        confirmLabel: 'Reabrir todas',
                        onConfirm: () => {
                          updateSettings({ blockedDates: [] });
                          setSyncToast('Todas as datas foram liberadas na agenda!');
                          setTimeout(() => setSyncToast(null), 3000);
                          setConfirmDialog(null);
                        },
                      })
                    }
                    className="text-[11px] font-semibold text-red-600 hover:text-red-900 underline cursor-pointer"
                  >
                    Reabrir Todas
                  </button>
                )}
              </div>

              {settings.blockedDates && settings.blockedDates.length > 0 ? (
                <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                  {settings.blockedDates
                    .slice()
                    .sort((a, b) => a.date.localeCompare(b.date))
                    .map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-2.5 px-3 rounded-xl border border-red-200 bg-red-50/70 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <span className="font-mono font-bold text-red-900 bg-red-100 px-2 py-0.5 rounded-md text-[11px] shrink-0">
                            {item.date.split('-').reverse().join('/')}
                          </span>
                          <span className="text-red-800 font-medium text-[11px] truncate">
                            {item.reason || 'Capacidade Esgotada'}
                          </span>
                          {shouldIgnorePartnerOrdersOnBlockedDate(item) && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-semibold shrink-0">
                              Planilha oculta
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleUnblockDate(item.id)}
                          className="p-1.5 text-red-600 hover:text-red-950 rounded-lg hover:bg-red-200 transition-colors shrink-0 cursor-pointer"
                          title="Reabrir esta data"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="p-4 text-center text-xs text-[#7A5A43] bg-[#FAF7F3] rounded-xl border border-[#E8D5C4]">
                  Nenhuma data fechada. A agenda está 100% aberta para encomendas.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ======================= IMPRESSÃO DE FICHA DE PRODUÇÃO ======================= */}
      {selectedOrderForPrint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1108]/60 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6 space-y-4 font-mono text-xs border border-[#D5BFA8]">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <span className="font-bold text-[#3D1F0D]">FICHA DE PRODUÇÃO DE ENCOMENDA</span>
              <button onClick={() => setSelectedOrderForPrint(null)}>
                <X className="w-4 h-4 text-stone-400" />
              </button>
            </div>

            <div className="text-center space-y-1">
              <div className="font-bold text-base">{settings.storeName.toUpperCase()}</div>
              <div>ENCOMENDA {selectedOrderForPrint.orderNumber}</div>
              <div>ORIGEM: {getOrderSourceLabel(selectedOrderForPrint.source).toUpperCase()}</div>
            </div>

            <div className="border-t border-dashed border-stone-300 pt-2 space-y-1">
              <div><strong>CLIENTE:</strong> {selectedOrderForPrint.customerName}</div>
              <div><strong>CONTATO:</strong> {selectedOrderForPrint.customerPhone}</div>
              <div>
                <strong>DATA DE RETIRADA:</strong>{' '}
                {selectedOrderForPrint.scheduledDate.split('-').reverse().join('/')} às{' '}
                {selectedOrderForPrint.scheduledTime}
              </div>
              <div>
                <strong>LOCAL:</strong>{' '}
                {settings.showExactAddressPublicly
                  ? settings.address
                  : 'Ateliê em Umuarama - PR (Endereço enviado na confirmação)'}
              </div>
            </div>

            <div className="border-t border-dashed border-stone-300 pt-2 space-y-2">
              <div className="font-bold">ITENS E SABORES:</div>
              {selectedOrderForPrint.items.map((i, idx) => (
                <div key={idx} className="space-y-0.5">
                  <div className="flex justify-between font-semibold">
                    <span>{i.quantity}x {i.productName}</span>
                    <span>{formatCurrency(i.totalPrice)}</span>
                  </div>
                  {i.customDetails?.selectedFlavors && (
                    <div className="text-[10px] pl-2 space-y-0.5">
                      {i.customDetails.selectedFlavors.map((flv, fIdx) => (
                        <div key={fIdx}>• {flv}</div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {selectedOrderForPrint.notes && (
                <div className="text-[10px] bg-stone-100 p-2 rounded">
                  <strong>OBSERVAÇÕES:</strong> {selectedOrderForPrint.notes}
                </div>
              )}
            </div>

            <div className="border-t border-dashed border-stone-300 pt-2 flex justify-between font-bold text-sm">
              <span>TOTAL:</span>
              <span>{formatCurrency(selectedOrderForPrint.totalAmount)}</span>
            </div>

            <div className="pt-3 flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2 rounded-xl bg-[#2E1609] text-white font-sans text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Ficha</span>
              </button>
              <button
                onClick={() => setSelectedOrderForPrint(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 font-sans text-xs font-semibold cursor-pointer"
              >
                Fechar
              </button>
            </div>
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
    </div>
  );
}
