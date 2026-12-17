'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import {
  CustomerAnniversaryEvent,
  CustomerEventStatus,
  CustomerEventType,
  CustomerProfile,
} from '@/types';
import {
  CUSTOMER_EVENT_TYPE_LABELS,
  DEFAULT_LOYALTY_MESSAGE_TEMPLATE,
  DEFAULT_LOYALTY_REMINDER_DAYS,
  UpcomingReminderInfo,
  buildLoyaltyWhatsAppMessage,
  buildWhatsAppWebUrl,
  formatDayMonthBR,
  getEventUpcomingInfo,
  hasValidPhone,
  isEligibleLoyaltyOrder,
} from '@/lib/loyalty';
import { formatCurrency, getLocalDateString } from '@/lib/utils';
import { getAdminAuthHeaders } from '@/lib/auth-headers';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Heart,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';

type ReminderRow = {
  customer: CustomerProfile;
  event: CustomerAnniversaryEvent;
  info: UpcomingReminderInfo;
};

const MONTH_NAMES = [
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

const EVENT_TYPE_OPTIONS: { value: CustomerEventType; label: string }[] = [
  { value: 'birthday_kids', label: CUSTOMER_EVENT_TYPE_LABELS.birthday_kids },
  { value: 'birthday_adult', label: CUSTOMER_EVENT_TYPE_LABELS.birthday_adult },
  { value: 'wedding', label: CUSTOMER_EVENT_TYPE_LABELS.wedding },
  { value: 'baptism', label: CUSTOMER_EVENT_TYPE_LABELS.baptism },
  { value: 'corporate', label: CUSTOMER_EVENT_TYPE_LABELS.corporate },
  { value: 'other', label: CUSTOMER_EVENT_TYPE_LABELS.other },
];

const TEMPLATE_VARIABLES = [
  { token: '{nome}', label: 'Primeiro nome' },
  { token: '{evento}', label: 'Nome do evento' },
  { token: '{data}', label: 'Dia/Mês' },
  { token: '{pedido_anterior}', label: 'Último pedido' },
  { token: '{bloco_pedido}', label: 'Frase do último pedido' },
  { token: '{loja}', label: 'Nome da confeitaria' },
];

export default function AdminClientesPage() {
  const {
    customers,
    orders,
    settings,
    updateSettings,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    addCustomerEvent,
    updateCustomerEvent,
    deleteCustomerEvent,
    markCustomerEventStatus,
    importCustomersFromOrdersHistory,
    sendLoyaltyReminderViaBaileys,
  } = useStore();

  const [todayStr, setTodayStr] = useState<string>(() => getLocalDateString());
  const currentYear = Number(todayStr.slice(0, 4)) || new Date().getFullYear();

  const [activeTab, setActiveTab] = useState<'reminders' | 'directory' | 'automation'>('reminders');
  const [reminderFilter, setReminderFilter] = useState<'due' | 'upcoming90' | 'handled'>('due');
  const [searchQuery, setSearchQuery] = useState('');

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);
  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  // Disparo via Baileys
  const [sendingEventKey, setSendingEventKey] = useState<string | null>(null);
  const [expandedPreviewKey, setExpandedPreviewKey] = useState<string | null>(null);
  const [customMessageByKey, setCustomMessageByKey] = useState<Record<string, string>>({});

  // Status do Baileys
  const [baileysStatus, setBaileysStatus] = useState<'checking' | 'connected' | 'disconnected'>('checking');

  // Configurações de Mensagem & Automação
  const [leadDaysDraft, setLeadDaysDraft] = useState<number>(
    settings.loyaltyReminderDaysBefore ?? DEFAULT_LOYALTY_REMINDER_DAYS
  );
  const [autoSendDraft, setAutoSendDraft] = useState<boolean>(Boolean(settings.loyaltyAutoSendBaileys));
  const [templateDraft, setTemplateDraft] = useState<string>(
    settings.loyaltyMessageTemplate?.trim() || DEFAULT_LOYALTY_MESSAGE_TEMPLATE
  );

  // Modal: Novo / Editar Cliente
  const [customerModalMode, setCustomerModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [customerForm, setCustomerForm] = useState({
    name: '',
    phone: '',
    notes: '',
    optOut: false,
    includeInitialEvent: true,
    eventLabel: '',
    eventType: 'birthday_kids' as CustomerEventType,
    eventDay: 15,
    eventMonth: 6,
    originYear: currentYear - 1,
  });

  // Modal: Nova / Editar Data Comemorativa
  const [eventModalCustomer, setEventModalCustomer] = useState<CustomerProfile | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventForm, setEventForm] = useState({
    label: '',
    eventType: 'birthday_kids' as CustomerEventType,
    eventDay: 15,
    eventMonth: 6,
    originYear: currentYear - 1,
    lastOrderSummary: '',
  });

  useEffect(() => {
    setTodayStr(getLocalDateString());
  }, []);

  useEffect(() => {
    setLeadDaysDraft(settings.loyaltyReminderDaysBefore ?? DEFAULT_LOYALTY_REMINDER_DAYS);
    setAutoSendDraft(Boolean(settings.loyaltyAutoSendBaileys));
    setTemplateDraft(settings.loyaltyMessageTemplate?.trim() || DEFAULT_LOYALTY_MESSAGE_TEMPLATE);
  }, [
    settings.loyaltyReminderDaysBefore,
    settings.loyaltyAutoSendBaileys,
    settings.loyaltyMessageTemplate,
  ]);

  // Importação automática na primeira visita se a base estiver vazia e houver pedidos elegíveis
  const hasAutoImportedRef = useRef(false);
  useEffect(() => {
    if (hasAutoImportedRef.current) return;
    if (customers.length === 0 && orders.some(isEligibleLoyaltyOrder)) {
      hasAutoImportedRef.current = true;
      const total = importCustomersFromOrdersHistory();
      if (total > 0) {
        showToast(`${total} cliente(s) importado(s) automaticamente do histórico de encomendas.`);
      }
    }
  }, [customers.length, orders, importCustomersFromOrdersHistory]);

  // Verifica status do Baileys ao abrir a aba de Automação ou Lembretes
  useEffect(() => {
    let active = true;
    const checkBaileys = async () => {
      try {
        const headers = await getAdminAuthHeaders();
        if (!headers['Authorization']) {
          if (active) setBaileysStatus('disconnected');
          return;
        }
        const res = await fetch('/api/whatsapp/status', { headers, cache: 'no-store' });
        const data = await res.json();
        if (active) {
          setBaileysStatus(res.ok && data?.status === 'connected' ? 'connected' : 'disconnected');
        }
      } catch {
        if (active) setBaileysStatus('disconnected');
      }
    };
    void checkBaileys();
    return () => {
      active = false;
    };
  }, [activeTab]);

  const leadDays = settings.loyaltyReminderDaysBefore ?? DEFAULT_LOYALTY_REMINDER_DAYS;

  // Lista completa de eventos com cálculo de próxima data e status
  const allReminderRows: ReminderRow[] = useMemo(() => {
    const rows: ReminderRow[] = [];
    for (const customer of customers) {
      for (const event of customer.events) {
        const info = getEventUpcomingInfo(event, todayStr, leadDays, Boolean(customer.optOut));
        rows.push({ customer, event, info });
      }
    }
    return rows.sort((a, b) => a.info.daysUntil - b.info.daysUntil);
  }, [customers, todayStr, leadDays]);

  const dueRows = useMemo(() => allReminderRows.filter((r) => r.info.isDueNow), [allReminderRows]);

  const upcoming90Rows = useMemo(
    () =>
      allReminderRows.filter(
        (r) => !r.customer.optOut && r.info.daysUntil >= 0 && r.info.daysUntil <= 90
      ),
    [allReminderRows]
  );

  const handledRows = useMemo(
    () =>
      allReminderRows.filter(
        (r) =>
          r.info.effectiveStatus === 'contacted' ||
          r.info.effectiveStatus === 'booked' ||
          r.info.effectiveStatus === 'skipped'
      ),
    [allReminderRows]
  );

  const bookedThisYearCount = useMemo(() => {
    let count = 0;
    for (const c of customers) {
      for (const ev of c.events) {
        if (ev.status === 'booked' && ev.statusYear === currentYear) {
          count += 1;
        }
      }
    }
    return count;
  }, [customers, currentYear]);

  const totalSavedDates = useMemo(
    () => customers.reduce((sum, c) => sum + c.events.length, 0),
    [customers]
  );

  const visibleReminderRows = useMemo(() => {
    if (reminderFilter === 'due') return dueRows;
    if (reminderFilter === 'upcoming90') return upcoming90Rows;
    return handledRows;
  }, [reminderFilter, dueRows, upcoming90Rows, handledRows]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = [...customers].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    if (!q) return list;
    return list.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.phone.toLowerCase().includes(q) || c.phoneDigits.includes(q.replace(/\D/g, ''))) return true;
      if (c.notes?.toLowerCase().includes(q)) return true;
      if (c.events.some((ev) => ev.label.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [customers, searchQuery]);

  // Ações de lembrete
  const getReminderKey = (customerId: string, eventId: string) => `${customerId}:${eventId}`;

  const getMessageForRow = (row: ReminderRow) => {
    const key = getReminderKey(row.customer.id, row.event.id);
    if (customMessageByKey[key] !== undefined) {
      return customMessageByKey[key];
    }
    return buildLoyaltyWhatsAppMessage(row.customer, row.event, settings);
  };

  const handleSendBaileys = async (row: ReminderRow) => {
    const key = getReminderKey(row.customer.id, row.event.id);
    if (!hasValidPhone(row.customer.phone)) {
      showToast('Cadastre o WhatsApp deste cliente antes de enviar.', 'error');
      return;
    }

    setSendingEventKey(key);
    const customMsg = customMessageByKey[key];
    const res = await sendLoyaltyReminderViaBaileys(
      row.customer,
      row.event,
      row.info.targetYear,
      customMsg
    );
    setSendingEventKey(null);

    if (res.success) {
      setBaileysStatus('connected');
      showToast(`Mensagem enviada via Baileys para ${row.customer.name}!`);
    } else {
      showToast(
        res.error || 'Baileys desconectado. Use o botão "WhatsApp (1 clique)" ou conecte em Configurações.',
        'error'
      );
    }
  };

  const handleOpenManualWhatsApp = (row: ReminderRow) => {
    if (!hasValidPhone(row.customer.phone)) {
      showToast('Cadastre o WhatsApp deste cliente antes de abrir o WhatsApp.', 'error');
      return;
    }
    const msg = getMessageForRow(row);
    const url = buildWhatsAppWebUrl(row.customer.phone, msg);
    window.open(url, '_blank', 'noopener,noreferrer');
    markCustomerEventStatus(
      row.customer.id,
      row.event.id,
      'contacted',
      row.info.targetYear,
      'whatsapp_manual'
    );
    showToast(`WhatsApp aberto para ${row.customer.name} e marcado como contatado.`);
  };

  const handleSetEventStatus = (row: ReminderRow, status: CustomerEventStatus) => {
    markCustomerEventStatus(row.customer.id, row.event.id, status, row.info.targetYear);
    const labels: Record<CustomerEventStatus, string> = {
      pending: 'Lembrete reaberto na fila.',
      contacted: 'Marcado como contatado.',
      booked: 'Marcado como pedido fechado neste ano!',
      skipped: 'Data pulada neste ano (volta a lembrar no próximo).',
    };
    showToast(labels[status]);
  };

  const handleImportHistory = () => {
    const beforeCount = customers.length;
    const afterCount = importCustomersFromOrdersHistory();
    const diff = afterCount - beforeCount;
    if (diff > 0) {
      showToast(`${diff} novo(s) cliente(s) importado(s)! Total na base: ${afterCount}.`);
    } else {
      showToast(`Histórico verificado! Todos os ${afterCount} clientes elegíveis já estão sincronizados.`);
    }
  };

  // Modais: Cliente
  const openCreateCustomerModal = () => {
    const now = new Date();
    setCustomerModalMode('create');
    setEditingCustomerId(null);
    setCustomerForm({
      name: '',
      phone: '',
      notes: '',
      optOut: false,
      includeInitialEvent: true,
      eventLabel: '',
      eventType: 'birthday_kids',
      eventDay: now.getDate(),
      eventMonth: now.getMonth() + 1,
      originYear: currentYear - 1,
    });
  };

  const openEditCustomerModal = (customer: CustomerProfile) => {
    setCustomerModalMode('edit');
    setEditingCustomerId(customer.id);
    setCustomerForm({
      name: customer.name,
      phone: customer.phone,
      notes: customer.notes || '',
      optOut: Boolean(customer.optOut),
      includeInitialEvent: false,
      eventLabel: '',
      eventType: 'birthday_kids',
      eventDay: 15,
      eventMonth: 6,
      originYear: currentYear - 1,
    });
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerForm.name.trim()) return;

    if (customerModalMode === 'create') {
      const hasEvent = customerForm.includeInitialEvent && customerForm.eventLabel.trim().length > 0;
      addCustomer({
        name: customerForm.name.trim(),
        phone: customerForm.phone.trim(),
        notes: customerForm.notes.trim() || undefined,
        initialEvent: hasEvent
          ? {
              label: customerForm.eventLabel.trim(),
              eventType: customerForm.eventType,
              eventDay: Math.max(1, Math.min(31, Number(customerForm.eventDay) || 1)),
              eventMonth: Math.max(1, Math.min(12, Number(customerForm.eventMonth) || 1)),
              originYear: Number(customerForm.originYear) || currentYear - 1,
              status: 'pending',
            }
          : undefined,
      });
      showToast(`Cliente ${customerForm.name.trim()} salvo na base!`);
    } else if (customerModalMode === 'edit' && editingCustomerId) {
      updateCustomer(editingCustomerId, {
        name: customerForm.name.trim(),
        phone: customerForm.phone.trim(),
        notes: customerForm.notes.trim() || undefined,
        optOut: customerForm.optOut,
      });
      showToast('Dados do cliente atualizados!');
    }

    setCustomerModalMode(null);
    setEditingCustomerId(null);
  };

  // Modais: Data Comemorativa
  const openAddEventModal = (customer: CustomerProfile) => {
    const now = new Date();
    setEventModalCustomer(customer);
    setEditingEventId(null);
    setEventForm({
      label: '',
      eventType: 'birthday_kids',
      eventDay: now.getDate(),
      eventMonth: now.getMonth() + 1,
      originYear: currentYear - 1,
      lastOrderSummary: '',
    });
  };

  const openEditEventModal = (customer: CustomerProfile, ev: CustomerAnniversaryEvent) => {
    setEventModalCustomer(customer);
    setEditingEventId(ev.id);
    setEventForm({
      label: ev.label,
      eventType: ev.eventType,
      eventDay: ev.eventDay,
      eventMonth: ev.eventMonth,
      originYear: ev.originYear,
      lastOrderSummary: ev.lastOrderSummary || '',
    });
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventModalCustomer || !eventForm.label.trim()) return;

    const payload = {
      label: eventForm.label.trim(),
      eventType: eventForm.eventType,
      eventDay: Math.max(1, Math.min(31, Number(eventForm.eventDay) || 1)),
      eventMonth: Math.max(1, Math.min(12, Number(eventForm.eventMonth) || 1)),
      originYear: Number(eventForm.originYear) || currentYear - 1,
      lastOrderSummary: eventForm.lastOrderSummary.trim() || undefined,
    };

    if (editingEventId) {
      updateCustomerEvent(eventModalCustomer.id, editingEventId, payload);
      showToast('Data comemorativa atualizada!');
    } else {
      addCustomerEvent(eventModalCustomer.id, {
        ...payload,
        status: 'pending',
      });
      showToast(`Nova data adicionada para ${eventModalCustomer.name}!`);
    }

    setEventModalCustomer(null);
    setEditingEventId(null);
  };

  // Salvar configurações de fidelidade
  const handleSaveAutomationSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const safeDays = Math.max(1, Math.min(120, Math.round(Number(leadDaysDraft) || DEFAULT_LOYALTY_REMINDER_DAYS)));
    updateSettings({
      loyaltyReminderDaysBefore: safeDays,
      loyaltyAutoSendBaileys: autoSendDraft,
      loyaltyMessageTemplate: templateDraft.trim() || DEFAULT_LOYALTY_MESSAGE_TEMPLATE,
    });
    setLeadDaysDraft(safeDays);
    showToast('Configurações de fidelidade salvas e sincronizadas na nuvem!');
  };

  const previewMessage = useMemo(() => {
    const sampleCustomer: CustomerProfile = {
      id: 'sample',
      name: 'Camila Ferreira',
      phone: '(11) 99999-9999',
      phoneDigits: '11999999999',
      totalOrdersCount: 1,
      totalSpent: 320,
      events: [],
      createdAt: '',
      updatedAt: '',
    };
    const sampleEvent: CustomerAnniversaryEvent = {
      id: 'sample-ev',
      label: 'Aniversário do Miguel',
      eventType: 'birthday_kids',
      eventMonth: 5,
      eventDay: 18,
      originYear: currentYear - 1,
      lastOrderSummary: '1x Bolo 2kg Ninho com Morango, 100x Doces Gourmet',
      status: 'pending',
    };
    return buildLoyaltyWhatsAppMessage(sampleCustomer, sampleEvent, {
      ...settings,
      loyaltyMessageTemplate: templateDraft,
    });
  }, [settings, templateDraft, currentYear]);

  const statusPill = (status: CustomerEventStatus) => {
    switch (status) {
      case 'contacted':
        return 'bg-sky-50 text-sky-800 border-sky-200/80';
      case 'booked':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200/80';
      case 'skipped':
        return 'bg-stone-100 text-stone-600 border-stone-200';
      default:
        return 'bg-[#FAF2E6] text-[#9B6B36] border-[#EED9BD]';
    }
  };

  const statusText = (status: CustomerEventStatus) => {
    switch (status) {
      case 'contacted':
        return 'Contatado';
      case 'booked':
        return 'Fechou pedido';
      case 'skipped':
        return 'Pulado';
      default:
        return 'Pendente';
    }
  };

  const daysUntilLabel = (days: number) => {
    if (days === 0) return 'É hoje!';
    if (days === 1) return 'Amanhã';
    return `Faltam ${days} dias`;
  };

  return (
    <div className="space-y-6">
      {/* Toast Flutuante */}
      {toast && (
        <div
          className={`fixed inset-x-3 bottom-24 sm:inset-x-auto sm:right-6 md:bottom-6 z-50 sm:max-w-sm px-4 py-3 rounded-2xl text-xs font-medium flex items-center justify-between gap-3 ${
            toast.type === 'error'
              ? 'bg-rose-950/95 backdrop-blur-xl text-rose-50 border border-rose-700/60 shadow-2xl'
              : 'apple-toast text-[#FAF7F2]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#DDA96D] shrink-0" />
            )}
            <span className="leading-snug">{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em] leading-tight">
            Clientes & Fidelidade
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-1 max-w-2xl">
            Salva automaticamente as datas comemorativas dos clientes diretos, indicações e loja online
            (pedidos da planilha do parceiro são ignorados) para lembrar no ano seguinte.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleImportHistory}
            className="px-3.5 py-2 rounded-full bg-white hover:bg-[#F7F1E8] border border-[#2E1609]/[0.1] text-xs font-medium text-[#241208] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#9B6B36]" />
            <span>Importar do histórico</span>
          </button>

          <button
            type="button"
            onClick={openCreateCustomerModal}
            className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shadow-[0_2px_8px_rgba(36,18,8,0.18)] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Novo cliente</span>
          </button>
        </div>
      </div>

      {/* 4 Bento KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={() => {
            setActiveTab('reminders');
            setReminderFilter('due');
          }}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Para contatar ({leadDays}d)</span>
            <Bell className={`w-4 h-4 ${dueRows.length > 0 ? 'text-[#C69255]' : 'text-[#B59F8B]'}`} />
          </div>
          <span
            className={`text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] tabular-nums block leading-none ${
              dueRows.length > 0 ? 'text-[#A66F33]' : 'text-[#241208]'
            }`}
          >
            {dueRows.length}
          </span>
          <span className="text-[11px] text-[#8E7765] block">
            {dueRows.length > 0 ? 'Datas chegando agora' : 'Fila em dia'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Clientes na base</span>
            <Users className="w-4 h-4 text-[#B59F8B]" />
          </div>
          <span className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#241208] tabular-nums block leading-none">
            {customers.length}
          </span>
          <span className="text-[11px] text-[#8E7765] block">Diretos, site e indicações</span>
        </button>

        <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Datas salvas</span>
            <Calendar className="w-4 h-4 text-[#B59F8B]" />
          </div>
          <span className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#241208] tabular-nums block leading-none">
            {totalSavedDates}
          </span>
          <span className="text-[11px] text-[#8E7765] block">Aniversários e festas</span>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('reminders');
            setReminderFilter('handled');
          }}
          className="text-left p-4 sm:p-5 rounded-[22px] apple-card apple-card-hover space-y-2 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#7A6353]">Fecharam de novo</span>
            <Heart className="w-4 h-4 text-emerald-600/80" />
          </div>
          <span className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-emerald-700 tabular-nums block leading-none">
            {bookedThisYearCount}
          </span>
          <span className="text-[11px] text-[#8E7765] block">Recorrências em {currentYear}</span>
        </button>
      </div>

      {/* Navegação em Pills (Estilo Apple) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-full bg-[#EFE8DE] p-1 self-start max-w-full overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('reminders')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'reminders'
                ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                : 'text-[#7A6353] hover:text-[#241208]'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Próximos Lembretes</span>
            {dueRows.length > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#C69255] text-white text-[10px] font-semibold inline-flex items-center justify-center tabular-nums">
                {dueRows.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('directory')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'directory'
                ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                : 'text-[#7A6353] hover:text-[#241208]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Base de Clientes</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('automation')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'automation'
                ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                : 'text-[#7A6353] hover:text-[#241208]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Mensagem & Automação</span>
          </button>
        </div>

        {/* Status discreto do Baileys */}
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-[#2E1609]/[0.07] text-[11px] font-medium text-[#6A5545] self-start sm:self-auto">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              baileysStatus === 'connected'
                ? 'bg-emerald-500'
                : baileysStatus === 'checking'
                ? 'bg-amber-400 animate-pulse'
                : 'bg-stone-300'
            }`}
          />
          <span>
            WhatsApp Baileys:{' '}
            <strong className="text-[#241208]">
              {baileysStatus === 'connected'
                ? 'Conectado'
                : baileysStatus === 'checking'
                ? 'Verificando...'
                : 'Desconectado'}
            </strong>
          </span>
          {settings.loyaltyAutoSendBaileys && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10px] font-semibold">
              Auto ativo
            </span>
          )}
        </div>
      </div>

      {/* ======================= ABA 1: PRÓXIMOS LEMBRETES ======================= */}
      {activeTab === 'reminders' && (
        <div className="space-y-4">
          {/* Sub-filtros da fila */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'due', label: `Na fila (próximos ${leadDays} dias)`, count: dueRows.length },
                { id: 'upcoming90', label: 'Próximos 90 dias', count: upcoming90Rows.length },
                { id: 'handled', label: 'Já contatados / Fechados', count: handledRows.length },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReminderFilter(f.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  reminderFilter === f.id
                    ? 'bg-[#241208] text-white border-[#241208]'
                    : 'bg-white text-[#6A5545] border-[#2E1609]/[0.09] hover:bg-[#F7F1E8]'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`text-[10px] tabular-nums px-1.5 py-0.2 rounded-full ${
                    reminderFilter === f.id ? 'bg-white/20 text-white' : 'bg-[#F3EDE4] text-[#7A6353]'
                  }`}
                >
                  {f.count}
                </span>
              </button>
            ))}
          </div>

          {visibleReminderRows.length === 0 ? (
            <div className="p-8 sm:p-10 rounded-[24px] apple-card text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-[#FAF2E6] border border-[#EED9BD] flex items-center justify-center mx-auto text-[#A66F33]">
                <Heart className="w-5 h-5" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="text-[15px] font-semibold text-[#241208]">
                  {reminderFilter === 'due'
                    ? `Nenhum lembrete pendente para os próximos ${leadDays} dias`
                    : reminderFilter === 'upcoming90'
                    ? 'Nenhuma data comemorativa nos próximos 90 dias'
                    : 'Nenhum lembrete contatado ou fechado ainda'}
                </h3>
                <p className="text-xs text-[#7A6353] leading-relaxed">
                  {reminderFilter === 'due'
                    ? 'Os pedidos deste ano entram automaticamente na fila 30 dias antes da data no ano que vem. Você também pode cadastrar clientes antigos manualmente.'
                    : 'Cadastre novas datas comemorativas na aba Base de Clientes ou clique em "Novo cliente".'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {reminderFilter === 'due' && upcoming90Rows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setReminderFilter('upcoming90')}
                    className="px-4 py-2 rounded-full bg-[#F3EDE4] hover:bg-[#EAE0D2] text-xs font-medium text-[#241208] cursor-pointer"
                  >
                    Ver próximos 90 dias ({upcoming90Rows.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={openCreateCustomerModal}
                  className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium cursor-pointer"
                >
                  Cadastrar cliente / data
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
              {visibleReminderRows.map((row) => {
                const { customer, event, info } = row;
                const rowKey = getReminderKey(customer.id, event.id);
                const phoneValid = hasValidPhone(customer.phone);
                const isSending = sendingEventKey === rowKey;
                const isPreviewOpen = expandedPreviewKey === rowKey;
                const currentMsg = getMessageForRow(row);

                return (
                  <div
                    key={rowKey}
                    className="p-4 sm:p-5 rounded-[22px] apple-card space-y-3.5"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[15px] font-semibold text-[#241208] tracking-[-0.01em]">
                            {customer.name}
                          </h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] text-[11px] font-semibold tabular-nums">
                            {formatDayMonthBR(event.eventDay, event.eventMonth)}/{info.targetYear}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                              info.daysUntil <= 10
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-[#F3EDE4] text-[#6A5545]'
                            }`}
                          >
                            {daysUntilLabel(info.daysUntil)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusPill(
                              info.effectiveStatus
                            )}`}
                          >
                            {statusText(info.effectiveStatus)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6A5545]">
                          <span className="font-medium text-[#241208]">{event.label}</span>
                          <span className="text-[#B59F8B]">•</span>
                          <span>{CUSTOMER_EVENT_TYPE_LABELS[event.eventType] || 'Comemoração'}</span>
                          <span className="text-[#B59F8B]">•</span>
                          {phoneValid ? (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Phone className="w-3 h-3 text-[#9B6B36]" />
                              {customer.phone}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditCustomerModal(customer)}
                              className="text-amber-700 underline font-medium cursor-pointer"
                            >
                              Adicionar WhatsApp
                            </button>
                          )}
                        </div>

                        {event.lastOrderSummary && (
                          <p className="text-xs text-[#7A6353] bg-[#FAF7F2] border border-[#2E1609]/[0.06] rounded-xl px-3 py-1.5 inline-block max-w-full">
                            <span className="font-medium text-[#5A4435]">Último pedido ({event.originYear}):</span>{' '}
                            {event.lastOrderSummary}
                            {event.lastOrderAmount && event.lastOrderAmount > 0
                              ? ` · ${formatCurrency(event.lastOrderAmount)}`
                              : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPreviewKey(isPreviewOpen ? null : rowKey)
                          }
                          className="px-3 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#F1E8DC] border border-[#2E1609]/[0.08] text-xs font-medium text-[#5A4435] cursor-pointer"
                        >
                          {isPreviewOpen ? 'Ocultar texto' : 'Ver / editar mensagem'}
                        </button>
                      </div>
                    </div>

                    {/* Prévia / Edição rápida da mensagem */}
                    {isPreviewOpen && (
                      <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#5A4435]">
                            Mensagem que será enviada para {customer.name}
                          </span>
                          {customMessageByKey[rowKey] !== undefined && (
                            <button
                              type="button"
                              onClick={() => {
                                setCustomMessageByKey((prev) => {
                                  const next = { ...prev };
                                  delete next[rowKey];
                                  return next;
                                });
                              }}
                              className="text-[11px] text-[#9B6B36] hover:underline cursor-pointer"
                            >
                              Restaurar padrão
                            </button>
                          )}
                        </div>
                        <textarea
                          rows={4}
                          value={currentMsg}
                          onChange={(e) =>
                            setCustomMessageByKey((prev) => ({
                              ...prev,
                              [rowKey]: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl apple-input text-xs text-[#241208] leading-relaxed"
                        />
                      </div>
                    )}

                    {/* Barra de ações */}
                    <div className="pt-2.5 border-t border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!phoneValid || isSending}
                          onClick={() => void handleSendBaileys(row)}
                          className="px-3.5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isSending ? 'Enviando...' : 'Enviar via Baileys'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={!phoneValid}
                          onClick={() => handleOpenManualWhatsApp(row)}
                          className="px-3.5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp (1 clique)</span>
                          <ExternalLink className="w-3 h-3 opacity-80" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {info.effectiveStatus !== 'booked' && (
                          <button
                            type="button"
                            onClick={() => handleSetEventStatus(row, 'booked')}
                            className="px-3 py-1.5 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 text-emerald-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Fechou pedido</span>
                          </button>
                        )}

                        {info.effectiveStatus === 'booked' && (
                          <Link
                            href="/admin/encomendas-agenda"
                            className="px-3 py-1.5 rounded-full bg-[#FAF2E6] hover:bg-[#F2E3CE] border border-[#EED9BD] text-[#9B6B36] text-xs font-medium inline-flex items-center gap-1"
                          >
                            <span>Abrir Agenda</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                        )}

                        {info.effectiveStatus === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => handleSetEventStatus(row, 'skipped')}
                            className="px-3 py-1.5 rounded-full bg-white hover:bg-stone-100 border border-[#2E1609]/[0.09] text-[#7A6353] text-xs font-medium cursor-pointer"
                          >
                            Pular este ano
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetEventStatus(row, 'pending')}
                            className="px-3 py-1.5 rounded-full bg-white hover:bg-stone-100 border border-[#2E1609]/[0.09] text-[#7A6353] text-xs font-medium cursor-pointer"
                          >
                            Voltar p/ fila
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================= ABA 2: BASE DE CLIENTES ======================= */}
      {activeTab === 'directory' && (
        <div className="space-y-4">
          {/* Busca */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar por nome, telefone ou evento..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-full apple-input text-xs text-[#241208]"
              />
            </div>
            <span className="text-xs text-[#7A6353] tabular-nums">
              {filteredCustomers.length} de {customers.length} cliente(s)
            </span>
          </div>

          {filteredCustomers.length === 0 ? (
            <div className="p-10 rounded-[24px] apple-card text-center space-y-3">
              <Users className="w-7 h-7 text-[#C69255] mx-auto" />
              <div className="space-y-1">
                <h3 className="text-[15px] font-semibold text-[#241208]">
                  {customers.length === 0
                    ? 'Sua base de clientes está pronta para começar'
                    : 'Nenhum cliente encontrado na busca'}
                </h3>
                <p className="text-xs text-[#7A6353] max-w-md mx-auto">
                  {customers.length === 0
                    ? 'Clique em "Importar do histórico" para puxar pedidos diretos/site já cadastrados ou adicione um novo cliente.'
                    : 'Tente buscar por outro nome, número de WhatsApp ou comemoração.'}
                </p>
              </div>
              {customers.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleImportHistory}
                    className="px-4 py-2 rounded-full bg-[#F3EDE4] hover:bg-[#EAE0D2] text-xs font-medium text-[#241208] cursor-pointer"
                  >
                    Importar do histórico
                  </button>
                  <button
                    type="button"
                    onClick={openCreateCustomerModal}
                    className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium cursor-pointer"
                  >
                    Novo cliente
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredCustomers.map((customer) => (
                <div
                  key={customer.id}
                  className="p-4 sm:p-5 rounded-[22px] apple-card flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {/* Header do cliente */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[15px] font-semibold text-[#241208] truncate">
                            {customer.name}
                          </h3>
                          {customer.optOut && (
                            <span className="px-2 py-0.5 rounded-full bg-stone-100 border border-stone-200 text-stone-600 text-[10px] font-semibold">
                              Lembretes pausados
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#7A6353] mt-0.5">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Phone className="w-3 h-3 text-[#9B6B36]" />
                            {hasValidPhone(customer.phone) ? customer.phone : 'Sem WhatsApp'}
                          </span>
                          <span className="text-[#C8B7A6]">•</span>
                          <span className="tabular-nums">
                            {customer.totalOrdersCount} pedido(s)
                            {customer.totalSpent > 0 ? ` · ${formatCurrency(customer.totalSpent)}` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="Editar cliente"
                          onClick={() => openEditCustomerModal(customer)}
                          className="p-1.5 rounded-full hover:bg-[#F3EDE4] text-[#7A6353] hover:text-[#241208] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Excluir cliente"
                          onClick={() =>
                            setConfirmDialog({
                              title: `Excluir "${customer.name}"?`,
                              description:
                                'O cadastro e todas as datas comemorativas vinculadas serão removidos.',
                              confirmLabel: 'Excluir cliente',
                              onConfirm: () => {
                                deleteCustomer(customer.id);
                                setConfirmDialog(null);
                                showToast(`Cliente ${customer.name} removido.`);
                              },
                            })
                          }
                          className="p-1.5 rounded-full hover:bg-rose-50 text-[#9A8472] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {customer.notes && (
                      <p className="text-xs text-[#6A5545] bg-[#FAF7F2] rounded-xl px-3 py-2 border border-[#2E1609]/[0.06]">
                        {customer.notes}
                      </p>
                    )}

                    {/* Datas Comemorativas */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9A8472]">
                          Datas comemorativas ({customer.events.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => openAddEventModal(customer)}
                          className="text-xs font-medium text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Nova data</span>
                        </button>
                      </div>

                      {customer.events.length === 0 ? (
                        <div className="text-xs text-[#8E7765] italic py-2">
                          Nenhuma data cadastrada ainda.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {customer.events.map((ev) => {
                            const info = getEventUpcomingInfo(
                              ev,
                              todayStr,
                              leadDays,
                              Boolean(customer.optOut)
                            );
                            return (
                              <div
                                key={ev.id}
                                className="p-2.5 px-3 rounded-xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-semibold text-[#9B6B36] tabular-nums">
                                      {formatDayMonthBR(ev.eventDay, ev.eventMonth)}
                                    </span>
                                    <span className="text-xs font-medium text-[#241208] truncate">
                                      {ev.label}
                                    </span>
                                    <span className="text-[10px] text-[#8E7765]">
                                      · próx. {info.targetYear} ({daysUntilLabel(info.daysUntil)})
                                    </span>
                                  </div>
                                  {ev.lastOrderSummary && (
                                    <div className="text-[11px] text-[#7A6353] truncate">
                                      {ev.lastOrderSummary}
                                    </div>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    title="Editar data"
                                    onClick={() => openEditEventModal(customer, ev)}
                                    className="p-1 rounded-full hover:bg-white text-[#7A6353] hover:text-[#241208] cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Remover data"
                                    onClick={() =>
                                      setConfirmDialog({
                                        title: `Remover "${ev.label}"?`,
                                        description: 'Esta data comemorativa será removida da lista de lembretes.',
                                        confirmLabel: 'Remover data',
                                        onConfirm: () => {
                                          deleteCustomerEvent(customer.id, ev.id);
                                          setConfirmDialog(null);
                                          showToast('Data removida.');
                                        },
                                      })
                                    }
                                    className="p-1 rounded-full hover:bg-rose-50 text-[#9A8472] hover:text-rose-600 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Rodapé do card */}
                  <div className="pt-3 border-t border-[#2E1609]/[0.06] flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#8E7765]">
                      {customer.lastOrderDate
                        ? `Última encomenda: ${customer.lastOrderDate.split('-').reverse().join('/')}`
                        : 'Cadastro manual'}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer(customer.id, { optOut: !customer.optOut });
                        showToast(
                          !customer.optOut
                            ? `Lembretes pausados para ${customer.name}.`
                            : `Lembretes reativados para ${customer.name}.`
                        );
                      }}
                      className="font-medium text-[#7A6353] hover:text-[#241208] cursor-pointer"
                    >
                      {customer.optOut ? 'Reativar lembretes' : 'Pausar lembretes'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ======================= ABA 3: MENSAGEM & AUTOMAÇÃO ======================= */}
      {activeTab === 'automation' && (
        <form onSubmit={handleSaveAutomationSettings} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-5">
            {/* Antecedência & Envio Automático */}
            <div className="p-5 sm:p-6 rounded-[24px] apple-card space-y-5">
              <div className="space-y-1">
                <h2 className="text-[15px] font-semibold text-[#241208]">
                  Regras de Antecedência & Disparo
                </h2>
                <p className="text-xs text-[#7A6353]">
                  Defina com quantos dias de antecedência o cliente entra na fila e se o Baileys deve
                  enviar automaticamente em horário comercial.
                </p>
              </div>

              {/* Antecedência */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#241208]">
                  Avisar quantos dias antes da data comemorativa?
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={leadDaysDraft}
                    onChange={(e) => setLeadDaysDraft(Number(e.target.value))}
                    className="w-24 px-3 py-2 rounded-xl apple-input text-sm font-semibold text-[#241208] text-center tabular-nums"
                  />
                  <span className="text-xs text-[#7A6353]">dias antes</span>
                  <div className="flex items-center gap-1.5 ml-auto">
                    {[15, 30, 45, 60].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setLeadDaysDraft(d)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                          leadDaysDraft === d
                            ? 'bg-[#241208] text-white border-[#241208]'
                            : 'bg-white text-[#6A5545] border-[#2E1609]/[0.1] hover:bg-[#FAF7F2]'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Toggle Baileys automático */}
              <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] flex items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#241208]">
                      Envio automático via WhatsApp Baileys
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        baileysStatus === 'connected'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {baileysStatus === 'connected' ? 'Baileys conectado' : 'Baileys offline'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#7A6353] leading-relaxed">
                    Quando ativado, o sistema envia automaticamente os lembretes pendentes quando o painel
                    é aberto em horário comercial (08h às 20h), no máximo 2 envios por vez para manter a
                    conta segura. Nunca envia duas vezes no mesmo ano.
                  </p>
                  {baileysStatus !== 'connected' && (
                    <Link
                      href="/admin/configuracoes"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9B6B36] hover:underline pt-1"
                    >
                      <span>Conectar WhatsApp Baileys em Configurações</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSendDraft}
                  onClick={() => setAutoSendDraft((v) => !v)}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                    autoSendDraft ? 'bg-emerald-600' : 'bg-[#D6C9BB]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      autoSendDraft ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Modelo da Mensagem */}
            <div className="p-5 sm:p-6 rounded-[24px] apple-card space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#241208]">
                    Mensagem Padrão de Recorrência
                  </h2>
                  <p className="text-xs text-[#7A6353]">
                    Personalize o texto com variáveis automáticas do cliente e do pedido do ano anterior.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTemplateDraft(DEFAULT_LOYALTY_MESSAGE_TEMPLATE)}
                  className="text-[11px] font-medium text-[#9B6B36] hover:underline shrink-0 cursor-pointer"
                >
                  Restaurar padrão
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => setTemplateDraft((prev) => `${prev}${prev.endsWith(' ') ? '' : ' '}${v.token}`)}
                    className="px-2.5 py-1 rounded-full bg-[#FAF2E6] hover:bg-[#F2E3CE] border border-[#EED9BD] text-[11px] font-medium text-[#8C5A28] cursor-pointer"
                    title={`Inserir ${v.label}`}
                  >
                    <code>{v.token}</code> · {v.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={6}
                value={templateDraft}
                onChange={(e) => setTemplateDraft(e.target.value)}
                className="w-full px-3.5 py-3 rounded-2xl apple-input text-xs text-[#241208] leading-relaxed"
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium shadow-[0_2px_8px_rgba(36,18,8,0.18)] cursor-pointer"
                >
                  Salvar configurações
                </button>
              </div>
            </div>
          </div>

          {/* Prévia estilo WhatsApp */}
          <div className="lg:col-span-5">
            <div className="p-5 sm:p-6 rounded-[24px] apple-card space-y-4 sticky top-20">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#C69255]" />
                <h3 className="text-[14px] font-semibold text-[#241208]">
                  Prévia da Mensagem no WhatsApp
                </h3>
              </div>

              <div className="p-4 rounded-2xl bg-[#ECE5DD] border border-[#2E1609]/[0.06]">
                <div className="bg-[#DCF8C6] text-[#1F2937] rounded-2xl rounded-tr-xs p-3.5 shadow-xs text-xs leading-relaxed whitespace-pre-wrap">
                  {previewMessage}
                </div>
                <div className="text-[10px] text-[#6B7280] text-right mt-1.5">
                  Exemplo: Camila Ferreira · Aniversário do Miguel (18/05)
                </div>
              </div>

              <div className="text-[11px] text-[#7A6353] space-y-1.5 leading-relaxed">
                <p>
                  <strong className="text-[#241208]">Como funciona a fila:</strong> toda nova encomenda
                  direta, indicação ou do site cria/atualiza o cliente com a data da festa.
                </p>
                <p>
                  No ano seguinte, <strong className="text-[#241208]">{leadDaysDraft || 30} dias antes</strong>{' '}
                  da data, o cliente aparece no Dashboard e aqui para você mandar mensagem em 1 clique (ou
                  automaticamente pelo Baileys).
                </p>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* ======================= MODAL: NOVO / EDITAR CLIENTE ======================= */}
      {customerModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-[26px] border border-[#2E1609]/[0.1] shadow-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-[#241208]">
                  {customerModalMode === 'create' ? 'Novo Cliente' : 'Editar Cliente'}
                </h2>
                <p className="text-xs text-[#7A6353]">
                  Salvo automaticamente na nuvem e sincronizado em tempo real.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomerModalMode(null)}
                className="p-1.5 rounded-full hover:bg-[#FAF7F2] text-[#7A6353] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Nome do cliente *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Juliana Martins"
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">WhatsApp</label>
                  <input
                    type="text"
                    placeholder="(11) 99999-9999"
                    value={customerForm.phone}
                    onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Preferências / Observações (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Ama ninho com morango, não gosta de chocolate amargo"
                  value={customerForm.notes}
                  onChange={(e) => setCustomerForm({ ...customerForm, notes: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                />
              </div>

              {customerModalMode === 'edit' && (
                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customerForm.optOut}
                    onChange={(e) => setCustomerForm({ ...customerForm, optOut: e.target.checked })}
                    className="rounded"
                  />
                  <span className="text-xs text-[#5A4435]">
                    Pausar lembretes automáticos para este cliente
                  </span>
                </label>
              )}

              {customerModalMode === 'create' && (
                <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customerForm.includeInitialEvent}
                      onChange={(e) =>
                        setCustomerForm({ ...customerForm, includeInitialEvent: e.target.checked })
                      }
                    />
                    <span className="font-semibold text-[#241208]">
                      Já cadastrar uma data comemorativa
                    </span>
                  </label>

                  {customerForm.includeInitialEvent && (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-medium text-[#5A4435] mb-1">
                            Motivo / Aniversariante
                          </label>
                          <input
                            type="text"
                            placeholder="Ex: Aniversário do Miguel"
                            value={customerForm.eventLabel}
                            onChange={(e) =>
                              setCustomerForm({ ...customerForm, eventLabel: e.target.value })
                            }
                            className="w-full px-3 py-2 rounded-xl apple-input"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-[#5A4435] mb-1">Tipo</label>
                          <select
                            value={customerForm.eventType}
                            onChange={(e) =>
                              setCustomerForm({
                                ...customerForm,
                                eventType: e.target.value as CustomerEventType,
                              })
                            }
                            className="w-full px-3 py-2 rounded-xl apple-input"
                          >
                            {EVENT_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <label className="block font-medium text-[#5A4435] mb-1">Dia</label>
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={customerForm.eventDay}
                            onChange={(e) =>
                              setCustomerForm({ ...customerForm, eventDay: Number(e.target.value) })
                            }
                            className="w-full px-3 py-2 rounded-xl apple-input text-center"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-[#5A4435] mb-1">Mês</label>
                          <select
                            value={customerForm.eventMonth}
                            onChange={(e) =>
                              setCustomerForm({ ...customerForm, eventMonth: Number(e.target.value) })
                            }
                            className="w-full px-2.5 py-2 rounded-xl apple-input"
                          >
                            {MONTH_NAMES.map((m, idx) => (
                              <option key={m} value={idx + 1}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-medium text-[#5A4435] mb-1">Último ano</label>
                          <input
                            type="number"
                            min={2020}
                            max={2035}
                            value={customerForm.originYear}
                            onChange={(e) =>
                              setCustomerForm({ ...customerForm, originYear: Number(e.target.value) })
                            }
                            className="w-full px-3 py-2 rounded-xl apple-input text-center"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-[#7A6353]">
                        Dica: deixe <strong>{currentYear - 1}</strong> se quiser que já lembre neste ano;
                        coloque <strong>{currentYear}</strong> se a festa já aconteceu/está marcada este ano
                        para lembrar apenas no próximo.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                <button
                  type="button"
                  onClick={() => setCustomerModalMode(null)}
                  className="px-4 py-2 rounded-full bg-[#F3EDE4] hover:bg-[#EAE0D2] text-[#5A4435] font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: NOVA / EDITAR DATA COMEMORATIVA ======================= */}
      {eventModalCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-[26px] border border-[#2E1609]/[0.1] shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-[#241208]">
                  {editingEventId ? 'Editar Data Comemorativa' : 'Nova Data Comemorativa'}
                </h2>
                <p className="text-xs text-[#7A6353]">Cliente: {eventModalCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEventModalCustomer(null)}
                className="p-1.5 rounded-full hover:bg-[#FAF7F2] text-[#7A6353] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Motivo / Aniversariante *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Aniversário da Helena, Bodas..."
                  value={eventForm.label}
                  onChange={(e) => setEventForm({ ...eventForm, label: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">Tipo da data</label>
                <select
                  value={eventForm.eventType}
                  onChange={(e) =>
                    setEventForm({ ...eventForm, eventType: e.target.value as CustomerEventType })
                  }
                  className="w-full px-3 py-2.5 rounded-xl apple-input"
                >
                  {EVENT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Dia *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={31}
                    value={eventForm.eventDay}
                    onChange={(e) => setEventForm({ ...eventForm, eventDay: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-center"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Mês *</label>
                  <select
                    value={eventForm.eventMonth}
                    onChange={(e) => setEventForm({ ...eventForm, eventMonth: Number(e.target.value) })}
                    className="w-full px-2.5 py-2.5 rounded-xl apple-input"
                  >
                    {MONTH_NAMES.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">Último ano</label>
                  <input
                    type="number"
                    min={2020}
                    max={2035}
                    value={eventForm.originYear}
                    onChange={(e) => setEventForm({ ...eventForm, originYear: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl apple-input text-center"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  O que pediu da última vez (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Bolo 2kg tema Barbie + 100 docinhos"
                  value={eventForm.lastOrderSummary}
                  onChange={(e) => setEventForm({ ...eventForm, lastOrderSummary: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                <button
                  type="button"
                  onClick={() => setEventModalCustomer(null)}
                  className="px-4 py-2 rounded-full bg-[#F3EDE4] hover:bg-[#EAE0D2] text-[#5A4435] font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium cursor-pointer"
                >
                  Salvar data
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDialog)}
        variant="danger"
        title={confirmDialog?.title || ''}
        description={confirmDialog?.description}
        confirmLabel={confirmDialog?.confirmLabel || 'Excluir'}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />
    </div>
  );
}
