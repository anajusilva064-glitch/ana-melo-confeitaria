'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  BlockedDate,
  Order,
  PartnerPackageCompositionItem,
  PartnerPortalPackage,
  StoreSettings,
} from '@/types';
import { formatCurrency } from '@/lib/utils';
import {
  DEFAULT_PARTNER_PORTAL_PACKAGES,
  DEFAULT_PARTNER_STAFF_NAMES,
  formatPackageCompositionInline,
  resolvePartnerPortalConfig,
} from '@/lib/partner-portal';
import { DEFAULT_PARTNER_PACKAGE_COMPOSITION } from '@/lib/stock-engine';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ListChecks,
  Minus,
  Plus,
  RefreshCw,
  Send,
  UserCheck,
} from 'lucide-react';

type PortalOrderSummary = {
  id: string;
  orderNumber: string;
  eventName: string;
  scheduledDate: string;
  scheduledTime: string;
  packageType: string;
  totalAmount: number;
  orderStatus: string;
  notes?: string;
  submittedBy?: string | null;
  submittedAt?: string;
  submittedVia?: string;
};

type PortalPayload = {
  mode: 'live' | 'local_preview';
  config: {
    partnerName: string;
    staffNames: string[];
    allowCustomStaffName: boolean;
    unitPricePerSweet: number;
    packages: PartnerPortalPackage[];
    defaultComposition?: PartnerPackageCompositionItem[];
  };
  blockedDates: BlockedDate[];
  orders: PortalOrderSummary[];
  store: {
    storeName: string;
    whatsapp: string;
  };
};

type WizardStep = 1 | 2 | 3 | 4;

const STEP_LABELS: Record<WizardStep, string> = {
  1: 'Data da festa',
  2: 'Nome e horário',
  3: 'Pacote de doces',
  4: 'Revisar e confirmar',
};

const WEEKDAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS_PT = [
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
const QUICK_TIMES = ['14:00', '15:00', '16:00', '18:00', '19:00'];

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateLongPt(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dateObj = new Date(y, m - 1, d);
  const weekday = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][
    dateObj.getDay()
  ];
  return `${weekday}, ${d} de ${MONTHS_PT[m - 1]} de ${y}`;
}

function formatDateShortBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatSubmittedTimestamp(iso?: string): string {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function PartnerPortalClient({ token }: { token: string }) {
  const searchParams = useSearchParams();
  const staffFromUrl = (searchParams?.get('por') || '').trim().slice(0, 60);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [portalData, setPortalData] = useState<PortalPayload | null>(null);

  // Identidade de quem está registrando (salvo no celular)
  const [selectedStaff, setSelectedStaff] = useState<string>('');
  const [isChoosingStaff, setIsChoosingStaff] = useState<boolean>(false);
  const [customStaffMode, setCustomStaffMode] = useState<boolean>(false);
  const [customStaffInput, setCustomStaffInput] = useState<string>('');

  // Abas principais & Wizard passo a passo
  const [activeTab, setActiveTab] = useState<'new' | 'list'>('new');
  const [step, setStep] = useState<WizardStep>(1);
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);

  // Calendário mensal
  const todayIso = useMemo(() => getTodayIso(), []);
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());

  // Campos da nova encomenda
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [eventName, setEventName] = useState<string>('');
  const [scheduledTime, setScheduledTime] = useState<string>('15:00');
  const [packageMode, setPackageMode] = useState<string>('pkg-120');
  const [customQty, setCustomQty] = useState<number>(150);
  const [extraQty, setExtraQty] = useState<number>(0);
  const [extraFlavorNote, setExtraFlavorNote] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Envio & Comprovante & Excel
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<PortalOrderSummary | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const staffStorageKey = `ana_melo_partner_staff_${token}`;

  const goToStep = (next: WizardStep) => {
    setSubmitError(null);
    setStepDirection(next >= step ? 1 : -1);
    setStep(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const hydrateFromLocalIfPreview = useCallback((apiData: PortalPayload): PortalPayload => {
    if (apiData.mode !== 'local_preview' || typeof window === 'undefined') {
      return apiData;
    }
    try {
      let nextConfig = apiData.config;
      let nextBlocked = apiData.blockedDates;

      const savedSettingsRaw =
        localStorage.getItem('ana_melo_settings_v7') ||
        localStorage.getItem('ana_melo_settings_v6') ||
        localStorage.getItem('ana_melo_settings_v5');
      if (savedSettingsRaw) {
        const parsedSettings = JSON.parse(savedSettingsRaw) as Partial<StoreSettings>;
        if (parsedSettings.partnerPortal) {
          const resolved = resolvePartnerPortalConfig(parsedSettings.partnerPortal);
          nextConfig = {
            partnerName: resolved.partnerName,
            staffNames: resolved.staffNames,
            allowCustomStaffName: resolved.allowCustomStaffName ?? true,
            unitPricePerSweet: resolved.unitPricePerSweet,
            packages: resolved.packages,
            defaultComposition:
              Array.isArray(parsedSettings.partnerPackageComposition) &&
              parsedSettings.partnerPackageComposition.length > 0
                ? parsedSettings.partnerPackageComposition
                : DEFAULT_PARTNER_PACKAGE_COMPOSITION,
          };
        }
        if (Array.isArray(parsedSettings.blockedDates)) {
          nextBlocked = parsedSettings.blockedDates;
        }
      }

      const savedOrdersRaw = localStorage.getItem('ana_melo_orders_v5');
      let localPartnerOrders: PortalOrderSummary[] = [];
      if (savedOrdersRaw) {
        const parsedOrders = JSON.parse(savedOrdersRaw) as Order[];
        if (Array.isArray(parsedOrders)) {
          localPartnerOrders = parsedOrders
            .filter((o) => o && o.source === 'partner_excel' && o.orderStatus !== 'cancelled')
            .map((o) => ({
              id: o.id,
              orderNumber: o.orderNumber,
              eventName: o.partnerInfo?.eventName || o.customerName,
              scheduledDate: o.scheduledDate,
              scheduledTime: o.scheduledTime || '15:00',
              packageType:
                o.partnerInfo?.packageType || o.items?.[0]?.productName || 'Pacote de Doces',
              totalAmount: o.totalAmount,
              orderStatus: o.orderStatus,
              notes: o.notes,
              submittedBy: o.partnerInfo?.submittedBy || null,
              submittedAt: o.partnerInfo?.submittedAt || o.createdAt,
              submittedVia: o.partnerInfo?.submittedVia || 'partner_excel',
            }));
        }
      }

      return {
        ...apiData,
        config: nextConfig,
        blockedDates: nextBlocked,
        orders: localPartnerOrders.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
      };
    } catch {
      return apiData;
    }
  }, []);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/parceiro/${encodeURIComponent(token)}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error || 'Link do parceiro não encontrado.');
        setPortalData(null);
        return;
      }

      const hydrated = hydrateFromLocalIfPreview({
        mode: json.mode === 'local_preview' ? 'local_preview' : 'live',
        config: {
          partnerName: json.config?.partnerName || 'Parceiro Ana Melo',
          staffNames:
            Array.isArray(json.config?.staffNames) && json.config.staffNames.length > 0
              ? json.config.staffNames
              : DEFAULT_PARTNER_STAFF_NAMES,
          allowCustomStaffName: json.config?.allowCustomStaffName ?? true,
          unitPricePerSweet: Number(json.config?.unitPricePerSweet) || 1.29,
          packages:
            Array.isArray(json.config?.packages) && json.config.packages.length > 0
              ? json.config.packages
              : DEFAULT_PARTNER_PORTAL_PACKAGES,
          defaultComposition:
            Array.isArray(json.config?.defaultComposition) && json.config.defaultComposition.length > 0
              ? json.config.defaultComposition
              : DEFAULT_PARTNER_PACKAGE_COMPOSITION,
        },
        blockedDates: Array.isArray(json.blockedDates) ? json.blockedDates : [],
        orders: Array.isArray(json.orders) ? json.orders : [],
        store: json.store || {
          storeName: 'Ana Melo Confeitaria',
          whatsapp: '(44) 99973-9472',
        },
      });

      setPortalData(hydrated);
      if (hydrated.config.packages[0]?.id) {
        setPackageMode(hydrated.config.packages[0].id);
      }

      try {
        if (staffFromUrl) {
          setSelectedStaff(staffFromUrl);
          setIsChoosingStaff(false);
          localStorage.setItem(staffStorageKey, staffFromUrl);
        } else {
          const savedStaff = localStorage.getItem(staffStorageKey);
          const cleanSaved = savedStaff?.trim() || '';
          const isStillValid =
            cleanSaved &&
            (hydrated.config.allowCustomStaffName ||
              hydrated.config.staffNames.includes(cleanSaved));
          if (isStillValid) {
            setSelectedStaff(cleanSaved);
            setIsChoosingStaff(false);
          } else {
            setIsChoosingStaff(true);
          }
        }
      } catch {
        setIsChoosingStaff(!staffFromUrl);
      }
    } catch {
      setErrorMsg('Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.');
    } finally {
      setLoading(false);
    }
  }, [token, staffStorageKey, staffFromUrl, hydrateFromLocalIfPreview]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const handleSelectStaff = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setSelectedStaff(clean);
    setIsChoosingStaff(false);
    setCustomStaffMode(false);
    setCustomStaffInput('');
    try {
      localStorage.setItem(staffStorageKey, clean);
    } catch {}
  };

  const blockedMap = useMemo(() => {
    const map = new Map<string, BlockedDate>();
    for (const b of portalData?.blockedDates || []) {
      map.set(b.date, b);
    }
    return map;
  }, [portalData?.blockedDates]);

  const ordersByDate = useMemo(() => {
    const map = new Map<string, PortalOrderSummary[]>();
    for (const ord of portalData?.orders || []) {
      const list = map.get(ord.scheduledDate) || [];
      list.push(ord);
      map.set(ord.scheduledDate, list);
    }
    return map;
  }, [portalData?.orders]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ iso, day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const selectedPackageSummary = useMemo(() => {
    const unitPrice = portalData?.config.unitPricePerSweet || 1.29;
    if (!portalData) {
      return {
        label: 'Pacote Padrão (120 doces)',
        baseQuantity: 120,
        extraQuantity: 0,
        quantity: 120,
        basePrice: 155,
        extraPrice: 0,
        price: 155,
        toDefine: false,
      };
    }
    if (packageMode === 'to_define') {
      return {
        label: 'Quantidade a confirmar depois',
        baseQuantity: 0,
        extraQuantity: 0,
        quantity: 0,
        basePrice: 0,
        extraPrice: 0,
        price: 0,
        toDefine: true,
      };
    }

    const cleanExtra = Math.max(0, Math.round(extraQty || 0));
    const extraPrice = Math.round(cleanExtra * unitPrice * 100) / 100;

    if (packageMode === 'custom') {
      const baseQ = Math.max(10, Math.round(customQty || 100));
      const baseP = Math.round(baseQ * unitPrice * 100) / 100;
      const totalQ = baseQ + cleanExtra;
      return {
        label: cleanExtra > 0 ? `${baseQ} + ${cleanExtra} un (${totalQ})` : `${baseQ} doces`,
        baseQuantity: baseQ,
        extraQuantity: cleanExtra,
        quantity: totalQ,
        basePrice: baseP,
        extraPrice,
        price: Math.round((baseP + extraPrice) * 100) / 100,
        toDefine: false,
      };
    }

    const found =
      portalData.config.packages.find((p) => p.id === packageMode) ||
      portalData.config.packages[0] ||
      DEFAULT_PARTNER_PORTAL_PACKAGES[0];

    const totalQ = found.quantity + cleanExtra;
    return {
      label:
        cleanExtra > 0
          ? `${found.quantity} + ${cleanExtra} adicionais (${totalQ} un)`
          : found.label,
      baseQuantity: found.quantity,
      extraQuantity: cleanExtra,
      quantity: totalQ,
      basePrice: found.price,
      extraPrice,
      price: Math.round((found.price + extraPrice) * 100) / 100,
      toDefine: false,
    };
  }, [portalData, packageMode, customQty, extraQty]);

  const sameDayExistingOrders = useMemo(
    () => (selectedDate ? ordersByDate.get(selectedDate) || [] : []),
    [selectedDate, ordersByDate]
  );

  const handleSubmitOrder = async () => {
    setSubmitError(null);

    if (!selectedStaff.trim()) {
      setIsChoosingStaff(true);
      setSubmitError('Primeiro selecione quem está registrando.');
      return;
    }
    if (!selectedDate) {
      goToStep(1);
      setSubmitError('Toque no dia da festa no calendário.');
      return;
    }
    if (eventName.trim().length < 2) {
      goToStep(2);
      setSubmitError('Digite o nome da festa ou cliente.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/parceiro/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submittedBy: selectedStaff.trim(),
          eventName: eventName.trim(),
          scheduledDate: selectedDate,
          scheduledTime,
          baseQuantity: selectedPackageSummary.baseQuantity,
          extraQuantity: selectedPackageSummary.extraQuantity,
          extraFlavorNote: extraFlavorNote.trim(),
          quantity: selectedPackageSummary.quantity,
          quantityToDefine: selectedPackageSummary.toDefine,
          notes: notes.trim(),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json?.success) {
        setSubmitError(json?.error || 'Não foi possível registrar. Tente novamente.');
        return;
      }

      const createdSummary = json.order as PortalOrderSummary;

      if (json.mode === 'local_preview' && json.fullOrderForLocalPreview) {
        try {
          const prevRaw = localStorage.getItem('ana_melo_orders_v5');
          const prevList = prevRaw ? (JSON.parse(prevRaw) as Order[]) : [];
          const nextList = [
            json.fullOrderForLocalPreview as Order,
            ...(Array.isArray(prevList) ? prevList : []),
          ];
          localStorage.setItem('ana_melo_orders_v5', JSON.stringify(nextList));
        } catch {}
      }

      setPortalData((prev) =>
        prev
          ? {
              ...prev,
              orders: [...prev.orders, createdSummary].sort((a, b) =>
                a.scheduledDate.localeCompare(b.scheduledDate)
              ),
            }
          : prev
      );

      setReceiptOrder(createdSummary);
      setEventName('');
      setExtraQty(0);
      setExtraFlavorNote('');
      setNotes('');
      setSelectedDate('');
      setStep(1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setSubmitError('Sem conexão com a internet. Verifique o sinal e tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const buildWhatsAppReceiptLink = (ord: PortalOrderSummary) => {
    const phoneDigits = (portalData?.store.whatsapp || '44999739472').replace(/\D/g, '');
    const waPhone = phoneDigits.startsWith('55') ? phoneDigits : `55${phoneDigits}`;
    const msg = [
      `*Comprovante de Encomenda — ${portalData?.config.partnerName || 'Parceiro'}*`,
      `Protocolo: ${ord.orderNumber}`,
      `Festa: *${ord.eventName}*`,
      `Data: *${formatDateShortBr(ord.scheduledDate)}* às ${ord.scheduledTime}`,
      `Pacote: ${ord.packageType}${ord.totalAmount > 0 ? ` (${formatCurrency(ord.totalAmount)})` : ''}`,
      ord.submittedBy ? `Registrado por: *${ord.submittedBy}*` : '',
      ord.notes ? `Obs: ${ord.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`;
  };

  const handleExportExcel = async () => {
    if (!portalData || portalData.orders.length === 0) return;
    setIsExportingExcel(true);
    try {
      const XLSX = await import('xlsx');
      const rows = [...portalData.orders]
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
        .map((ord) => ({
          Data: formatDateShortBr(ord.scheduledDate),
          Horario: ord.scheduledTime,
          'Festa / Cliente': ord.eventName,
          Pacote: ord.packageType,
          'Valor (R$)': ord.totalAmount > 0 ? ord.totalAmount : 'A definir',
          'Registrado por': ord.submittedBy || 'Planilha anterior',
          'Enviado em': formatSubmittedTimestamp(ord.submittedAt),
          Protocolo: ord.orderNumber,
          Observacoes: ord.notes || '',
        }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Encomendas');
      XLSX.writeFile(wb, `encomendas-parceiro-${getTodayIso()}.xlsx`);
    } catch (err) {
      console.error('Erro ao exportar Excel do parceiro:', err);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const upcomingOrders = useMemo(
    () =>
      (portalData?.orders || [])
        .filter((o) => o.scheduledDate >= todayIso)
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
    [portalData?.orders, todayIso]
  );

  const pastOrders = useMemo(
    () =>
      (portalData?.orders || [])
        .filter((o) => o.scheduledDate < todayIso)
        .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate)),
    [portalData?.orders, todayIso]
  );

  const progressPercent = (step / 4) * 100;

  const canAdvanceStep =
    step === 1
      ? Boolean(selectedDate)
      : step === 2
      ? eventName.trim().length >= 2
      : step === 3
      ? true
      : !isSubmitting;

  const handlePrimaryBottomAction = () => {
    if (step === 1) {
      if (!selectedDate) {
        setSubmitError('Toque no dia da festa no calendário.');
        return;
      }
      goToStep(2);
      return;
    }
    if (step === 2) {
      if (eventName.trim().length < 2) {
        setSubmitError('Digite o nome da festa ou cliente.');
        return;
      }
      goToStep(3);
      return;
    }
    if (step === 3) {
      goToStep(4);
      return;
    }
    void handleSubmitOrder();
  };

  // ==================== LOADING ====================
  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#FAF7F2] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <RefreshCw className="w-7 h-7 text-[#C69255] animate-spin mx-auto" />
          <p className="text-sm font-medium text-[#5E4A3B]">Carregando agenda do parceiro...</p>
        </div>
      </div>
    );
  }

  // ==================== ERRO / LINK INVÁLIDO ====================
  if (errorMsg || !portalData) {
    return (
      <div className="min-h-[100dvh] bg-[#FAF7F2] flex items-center justify-center p-5">
        <div className="w-full max-w-sm apple-card rounded-[28px] p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-[#241208]">Link indisponível</h1>
            <p className="text-xs text-[#7A6353] leading-relaxed">
              {errorMsg || 'Este link de parceiro não foi encontrado ou foi atualizado.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPortal()}
            className="w-full py-3 rounded-full bg-[#241208] text-white text-sm font-semibold cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  const showWizardChrome = Boolean(
    selectedStaff && !isChoosingStaff && !receiptOrder && activeTab === 'new'
  );

  return (
    <div className="min-h-[100dvh] bg-[#F6F1EA] text-[#241208] overflow-x-hidden">
      <div className="w-full max-w-[460px] mx-auto min-h-[100dvh] flex flex-col bg-[#FAF7F2] sm:shadow-[0_0_60px_rgba(36,18,8,0.08)] sm:border-x sm:border-[#2E1609]/[0.06]">
        {/* Header compacto */}
        <header className="sticky top-0 z-30 apple-glass border-b border-[#2E1609]/[0.07] px-4 pt-3.5 pb-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#C69255] shrink-0" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8A6748] truncate">
                  {portalData.store.storeName}
                </span>
              </div>
              <h1 className="text-[17px] font-semibold text-[#241208] tracking-[-0.02em] truncate">
                {portalData.config.partnerName}
              </h1>
            </div>

            {selectedStaff && !isChoosingStaff && (
              <button
                type="button"
                onClick={() => setIsChoosingStaff(true)}
                className="px-2.5 py-1.5 rounded-full bg-white border border-[#2E1609]/[0.1] text-[11px] font-semibold text-[#241208] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                title="Trocar quem está registrando"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="max-w-[96px] truncate">{selectedStaff}</span>
                <span className="text-[#9B6B36] text-[10px]">Trocar</span>
              </button>
            )}
          </div>

          {/* Abas principais */}
          {selectedStaff && !isChoosingStaff && !receiptOrder && (
            <div className="grid grid-cols-2 gap-1.5 bg-[#EFE8DF] p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className={`py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'new'
                    ? 'bg-[#241208] text-white shadow-xs'
                    : 'text-[#6A5545] hover:text-[#241208]'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nova Encomenda</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('list')}
                className={`py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'list'
                    ? 'bg-[#241208] text-white shadow-xs'
                    : 'text-[#6A5545] hover:text-[#241208]'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>Enviadas ({upcomingOrders.length})</span>
              </button>
            </div>
          )}

          {/* Barra de Progresso do Fluxo Guiado por Etapas */}
          {showWizardChrome && (
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2">
                  {step > 1 && (
                    <button
                      type="button"
                      onClick={() => goToStep((step - 1) as WizardStep)}
                      className="inline-flex items-center gap-1 text-[#8A5A2B] font-semibold hover:text-[#241208] cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Voltar</span>
                    </button>
                  )}
                  <span className="font-semibold text-[#241208]">{STEP_LABELS[step]}</span>
                </div>
                <span className="font-bold text-[#9B6B36] tabular-nums">
                  Etapa {step} de 4
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-[#E9DFD3] overflow-hidden">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-[#C69255] to-[#241208]"
                  initial={false}
                  animate={{ width: `${progressPercent}%` }}
                  transition={{ type: 'spring', stiffness: 280, damping: 28 }}
                />
              </div>
            </div>
          )}
        </header>

        {/* Conteúdo Principal */}
        <main className="flex-1 px-4 pt-4 pb-32">
          {/* ============ PASSO 0: SELECIONAR QUEM ESTÁ REGISTRANDO ============ */}
          {isChoosingStaff ? (
            <section className="apple-card rounded-[26px] p-5 space-y-4">
              <div className="space-y-1 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] flex items-center justify-center mx-auto mb-2">
                  <UserCheck className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-semibold text-[#241208] tracking-[-0.02em]">
                  Quem está registrando?
                </h2>
                <p className="text-xs text-[#7A6353] leading-relaxed">
                  Toque no seu nome para começar. Ele fica salvo junto com o pedido.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {portalData.config.staffNames.map((person) => {
                  const isCurrent = selectedStaff === person;
                  return (
                    <button
                      key={person}
                      type="button"
                      onClick={() => handleSelectStaff(person)}
                      className={`min-h-[54px] px-3.5 py-3 rounded-2xl border text-sm font-semibold transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-1.5 text-center ${
                        isCurrent
                          ? 'bg-[#241208] text-white border-[#241208] shadow-sm'
                          : 'bg-white hover:bg-[#FAF4EC] text-[#241208] border-[#2E1609]/[0.12]'
                      }`}
                    >
                      {isCurrent && <Check className="w-4 h-4 text-[#DDA96D] shrink-0" />}
                      <span className="truncate">{person}</span>
                    </button>
                  );
                })}
              </div>

              {portalData.config.allowCustomStaffName && (
                <div className="pt-2 border-t border-[#2E1609]/[0.07]">
                  {!customStaffMode ? (
                    <button
                      type="button"
                      onClick={() => setCustomStaffMode(true)}
                      className="w-full py-3 rounded-2xl border border-dashed border-[#C69255]/70 bg-[#FAF7F2] text-xs font-semibold text-[#8A5A2B] hover:bg-[#FAF2E6] cursor-pointer"
                    >
                      + Meu nome não está na lista (digitar)
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        autoFocus
                        placeholder="Digite seu nome (ex: Fernanda)"
                        value={customStaffInput}
                        onChange={(e) => setCustomStaffInput(e.target.value)}
                        className="w-full px-4 py-3 rounded-2xl apple-input text-base text-[#241208]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={customStaffInput.trim().length < 2}
                          onClick={() => handleSelectStaff(customStaffInput)}
                          className="flex-1 py-3 rounded-full bg-[#241208] disabled:opacity-40 text-white text-sm font-semibold cursor-pointer"
                        >
                          Continuar
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomStaffMode(false)}
                          className="px-4 py-3 rounded-full bg-[#EFE8DF] text-[#5E4A3B] text-xs font-semibold cursor-pointer"
                        >
                          Voltar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          ) : receiptOrder ? (
            /* ============ TELA DE COMPROVANTE INSTANTÂNEO ============ */
            <section className="space-y-4">
              <div className="apple-card rounded-[28px] p-6 text-center space-y-4 border-emerald-200/80">
                <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-emerald-700">
                    Confirmado na Agenda
                  </span>
                  <h2 className="text-xl font-semibold text-[#241208] tracking-[-0.02em]">
                    Encomenda registrada!
                  </h2>
                  <p className="text-xs text-[#7A6353]">
                    Já caiu direto no calendário da {portalData.store.storeName}.
                  </p>
                </div>

                <div className="text-left rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2E1609]/[0.07]">
                    <span className="text-[#7A6353]">Protocolo</span>
                    <strong className="font-mono text-[#241208]">{receiptOrder.orderNumber}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#7A6353]">Festa / Cliente</span>
                    <strong className="text-[#241208] text-right">{receiptOrder.eventName}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#7A6353]">Data e horário</span>
                    <strong className="text-[#241208] tabular-nums">
                      {formatDateShortBr(receiptOrder.scheduledDate)} às {receiptOrder.scheduledTime}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#7A6353]">Pacote</span>
                    <strong className="text-[#241208] text-right">{receiptOrder.packageType}</strong>
                  </div>
                  {receiptOrder.totalAmount > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#7A6353]">Valor</span>
                      <strong className="text-[#241208] tabular-nums">
                        {formatCurrency(receiptOrder.totalAmount)}
                      </strong>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                    <span className="text-[#7A6353]">Registrado por</span>
                    <strong className="text-emerald-800">{receiptOrder.submittedBy}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#8E7765]">
                    <span>Data/hora do envio</span>
                    <span className="tabular-nums">
                      {formatSubmittedTimestamp(receiptOrder.submittedAt)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptOrder(null);
                      setStep(1);
                      setActiveTab('new');
                    }}
                    className="w-full min-h-[52px] rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-[#DDA96D]" />
                    <span>Registrar outra festa</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReceiptOrder(null);
                        setActiveTab('list');
                      }}
                      className="py-3 rounded-full bg-[#EFE8DF] text-[#241208] text-xs font-semibold cursor-pointer"
                    >
                      Ver enviadas
                    </button>
                    <a
                      href={buildWhatsAppReceiptLink(receiptOrder)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Enviar no Zap</span>
                    </a>
                  </div>
                </div>
              </div>
            </section>
          ) : activeTab === 'new' ? (
            /* ============ FLUXO GUIADO EM 4 ETAPAS (UMA PERGUNTA POR TELA) ============ */
            <div className="space-y-4">
              <AnimatePresence mode="wait" initial={false}>
                {step === 1 && (
                  <motion.section
                    key="wizard-step-1"
                    initial={{ opacity: 0, x: stepDirection * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: stepDirection * -24 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="apple-card rounded-[26px] p-4 sm:p-5 space-y-3.5"
                  >
                    <div className="space-y-0.5">
                      <h2 className="text-lg font-semibold text-[#241208] tracking-[-0.02em]">
                        Para qual dia é a festa?
                      </h2>
                      <p className="text-xs text-[#7A6353]">
                        Toque na data desejada no calendário abaixo.
                      </p>
                    </div>

                    {/* Navegação do mês */}
                    <div className="flex items-center justify-between bg-[#FAF7F2] rounded-2xl px-2 py-1.5 border border-[#2E1609]/[0.06]">
                      <button
                        type="button"
                        onClick={handlePrevMonth}
                        aria-label="Mês anterior"
                        className="w-10 h-10 rounded-xl bg-white border border-[#2E1609]/[0.08] flex items-center justify-center text-[#241208] active:scale-95 cursor-pointer"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <span className="text-sm font-semibold text-[#241208]">
                        {MONTHS_PT[viewMonth]} {viewYear}
                      </span>
                      <button
                        type="button"
                        onClick={handleNextMonth}
                        aria-label="Próximo mês"
                        className="w-10 h-10 rounded-xl bg-white border border-[#2E1609]/[0.08] flex items-center justify-center text-[#241208] active:scale-95 cursor-pointer"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1 text-center">
                      {WEEKDAYS_PT.map((w) => (
                        <span
                          key={w}
                          className="text-[10.5px] font-semibold uppercase text-[#8E7765] py-1"
                        >
                          {w}
                        </span>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1.5">
                      {calendarDays.map((cell, idx) => {
                        if (!cell) return <div key={`empty-${idx}`} className="min-h-[44px]" />;
                        const isPast = cell.iso < todayIso;
                        const blocked = blockedMap.get(cell.iso);
                        const isBlocked = Boolean(blocked);
                        const isDisabled = isPast || isBlocked;
                        const isSelected = selectedDate === cell.iso;
                        const dayOrders = ordersByDate.get(cell.iso) || [];
                        const isToday = cell.iso === todayIso;

                        return (
                          <button
                            key={cell.iso}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => {
                              setSelectedDate(cell.iso);
                              setSubmitError(null);
                            }}
                            title={blocked?.reason || undefined}
                            className={`min-h-[46px] rounded-2xl flex flex-col items-center justify-center relative text-sm font-semibold tabular-nums transition-all ${
                              isSelected
                                ? 'bg-[#241208] text-white shadow-md scale-[1.03]'
                                : isBlocked
                                ? 'bg-rose-50/70 text-rose-300 border border-dashed border-rose-200 cursor-not-allowed line-through'
                                : isPast
                                ? 'bg-transparent text-[#C9BEB2] cursor-not-allowed'
                                : isToday
                                ? 'bg-[#FAF2E6] text-[#241208] border border-[#C69255] cursor-pointer active:scale-95'
                                : 'bg-white text-[#241208] border border-[#2E1609]/[0.08] hover:border-[#C69255] cursor-pointer active:scale-95'
                            }`}
                          >
                            <span>{cell.day}</span>
                            {isBlocked ? (
                              <Ban className="w-2.5 h-2.5 text-rose-400 mt-0.5" />
                            ) : dayOrders.length > 0 ? (
                              <span
                                className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                                  isSelected ? 'bg-[#DDA96D]' : 'bg-[#C69255]'
                                }`}
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#8E7765] pt-1">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-[#C69255]" />
                        Já tem festa
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Ban className="w-3 h-3 text-rose-400" />
                        Férias / Fechado
                      </span>
                    </div>

                    {selectedDate && (
                      <div className="p-3 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] text-xs font-semibold text-[#241208] flex items-center gap-2">
                        <CalendarIcon className="w-4 h-4 text-[#9B6B36] shrink-0" />
                        <span>{formatDateLongPt(selectedDate)}</span>
                      </div>
                    )}

                    {sameDayExistingOrders.length > 0 && (
                      <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
                        <strong>Aviso:</strong> já existe {sameDayExistingOrders.length} festa(s) neste dia (
                        {sameDayExistingOrders
                          .map((o) => `${o.eventName} · ${o.packageType}`)
                          .join('; ')}
                        ). Pode continuar se for outra festa.
                      </div>
                    )}
                  </motion.section>
                )}

                {step === 2 && (
                  <motion.section
                    key="wizard-step-2"
                    initial={{ opacity: 0, x: stepDirection * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: stepDirection * -24 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="apple-card rounded-[26px] p-5 space-y-5"
                  >
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FAF2E6] text-[#8A5A2B] text-[11px] font-semibold">
                        <CalendarIcon className="w-3 h-3" />
                        {formatDateShortBr(selectedDate)}
                      </span>
                      <h2 className="text-lg font-semibold text-[#241208] tracking-[-0.02em] pt-1">
                        Qual o nome da festa?
                      </h2>
                      <p className="text-xs text-[#7A6353]">
                        Coloque o nome do aniversariante, noivos ou cliente.
                      </p>
                    </div>

                    <div>
                      <input
                        type="text"
                        autoFocus
                        placeholder="Ex: Aniversário da Bruna"
                        value={eventName}
                        onChange={(e) => {
                          setEventName(e.target.value);
                          setSubmitError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && eventName.trim().length >= 2) {
                            e.preventDefault();
                            goToStep(3);
                          }
                        }}
                        className="w-full px-4 py-4 rounded-2xl apple-input text-base font-medium text-[#241208] placeholder:text-[#A38E7C]"
                      />
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-[#2E1609]/[0.07]">
                      <label className="text-xs font-semibold text-[#5E4A3B] flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#9B6B36]" />
                        <span>Qual horário da festa / entrega?</span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {QUICK_TIMES.map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setScheduledTime(t)}
                            className={`px-4 py-2.5 rounded-full text-xs font-semibold tabular-nums border transition-all cursor-pointer ${
                              scheduledTime === t
                                ? 'bg-[#241208] text-white border-[#241208]'
                                : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                            }`}
                          >
                            {t}
                          </button>
                        ))}
                        <input
                          type="time"
                          value={scheduledTime}
                          onChange={(e) => setScheduledTime(e.target.value || '15:00')}
                          aria-label="Outro horário"
                          className="px-3.5 py-2 rounded-full apple-input text-xs font-semibold text-[#241208] tabular-nums"
                        />
                      </div>
                    </div>
                  </motion.section>
                )}

                {step === 3 && (
                  <motion.section
                    key="wizard-step-3"
                    initial={{ opacity: 0, x: stepDirection * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: stepDirection * -24 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="apple-card rounded-[26px] p-4 sm:p-5 space-y-4"
                  >
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FAF2E6] text-[#8A5A2B] text-[11px] font-semibold">
                        {formatDateShortBr(selectedDate)} · {eventName.trim()}
                      </span>
                      <h2 className="text-lg font-semibold text-[#241208] tracking-[-0.02em] pt-1">
                        Qual pacote de doces?
                      </h2>
                      <p className="text-xs text-[#7A6353]">
                        Escolha o pacote e, se precisar, adicione doces extras abaixo.
                      </p>
                    </div>

                    <div className="space-y-2">
                      {portalData.config.packages.map((pkg) => {
                        const active = packageMode === pkg.id;
                        const comp =
                          pkg.composition && pkg.composition.length > 0
                            ? pkg.composition
                            : pkg.quantity === 120
                            ? portalData.config.defaultComposition ||
                              DEFAULT_PARTNER_PACKAGE_COMPOSITION
                            : undefined;
                        const compText = formatPackageCompositionInline(comp);
                        return (
                          <button
                            key={pkg.id}
                            type="button"
                            onClick={() => setPackageMode(pkg.id)}
                            className={`w-full min-h-[58px] px-4 py-3 rounded-2xl border text-left flex items-start justify-between gap-3 transition-all active:scale-[0.99] cursor-pointer ${
                              active
                                ? 'bg-[#241208] text-white border-[#241208] shadow-sm'
                                : 'bg-white hover:bg-[#FAF4EC] text-[#241208] border-[#2E1609]/[0.1]'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span
                                className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                  active
                                    ? 'border-[#DDA96D] bg-[#DDA96D] text-[#241208]'
                                    : 'border-[#C9B9A8] bg-white'
                                }`}
                              >
                                {active && <Check className="w-3 h-3 stroke-[3]" />}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold flex items-center gap-2 flex-wrap">
                                  <span>{pkg.label}</span>
                                  {pkg.badge && (
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                        active
                                          ? 'bg-[#DDA96D]/20 text-[#DDA96D]'
                                          : 'bg-[#FAF2E6] text-[#8A5A2B]'
                                      }`}
                                    >
                                      {pkg.badge}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`text-[11px] block mt-0.5 leading-snug ${
                                    active ? 'text-[#D8C4B2]' : 'text-[#8E7765]'
                                  }`}
                                >
                                  {compText || `Pacote pré-estabelecido (${pkg.quantity} un)`}
                                </span>
                              </div>
                            </div>

                            <strong className="text-sm font-bold tabular-nums shrink-0 mt-0.5">
                              {formatCurrency(pkg.price)}
                            </strong>
                          </button>
                        );
                      })}

                      {/* Outra quantidade */}
                      <div
                        className={`rounded-2xl border transition-all overflow-hidden ${
                          packageMode === 'custom'
                            ? 'bg-[#FAF4EC] border-[#241208]'
                            : 'bg-white border-[#2E1609]/[0.1]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setPackageMode('custom')}
                          className="w-full min-h-[52px] px-4 py-3 text-left flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <span
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                packageMode === 'custom'
                                  ? 'border-[#241208] bg-[#241208] text-[#DDA96D]'
                                  : 'border-[#C9B9A8] bg-white'
                              }`}
                            >
                              {packageMode === 'custom' && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className="text-sm font-semibold text-[#241208]">
                              Outra quantidade
                            </span>
                          </div>
                          {packageMode === 'custom' && (
                            <strong className="text-sm font-bold text-[#241208] tabular-nums">
                              {formatCurrency(selectedPackageSummary.basePrice)}
                            </strong>
                          )}
                        </button>

                        {packageMode === 'custom' && (
                          <div className="px-4 pb-4 pt-1 flex items-center justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => setCustomQty((q) => Math.max(10, q - 10))}
                              className="w-11 h-11 rounded-xl bg-white border border-[#2E1609]/[0.12] flex items-center justify-center text-[#241208] active:scale-95 cursor-pointer"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <div className="flex-1 text-center">
                              <input
                                type="number"
                                inputMode="numeric"
                                min={10}
                                max={5000}
                                step={10}
                                value={customQty}
                                onChange={(e) =>
                                  setCustomQty(Math.max(10, parseInt(e.target.value, 10) || 10))
                                }
                                className="w-full text-center py-2 rounded-xl bg-white border border-[#2E1609]/[0.12] text-base font-bold text-[#241208] tabular-nums"
                              />
                              <span className="text-[10.5px] text-[#7A6353] block mt-0.5">
                                unidades de doces
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setCustomQty((q) => Math.min(5000, q + 10))}
                              className="w-11 h-11 rounded-xl bg-white border border-[#2E1609]/[0.12] flex items-center justify-center text-[#241208] active:scale-95 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* A definir depois */}
                      <button
                        type="button"
                        onClick={() => {
                          setPackageMode('to_define');
                          setExtraQty(0);
                        }}
                        className={`w-full min-h-[50px] px-4 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                          packageMode === 'to_define'
                            ? 'bg-[#241208] text-white border-[#241208]'
                            : 'bg-white hover:bg-[#FAF4EC] text-[#5E4A3B] border-[#2E1609]/[0.1]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              packageMode === 'to_define'
                                ? 'border-[#DDA96D] bg-[#DDA96D] text-[#241208]'
                                : 'border-[#C9B9A8] bg-white'
                            }`}
                          >
                            {packageMode === 'to_define' && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                          <span className="text-xs sm:text-sm font-semibold">
                            Quantidade a confirmar depois
                          </span>
                        </div>
                        <span
                          className={`text-[11px] ${
                            packageMode === 'to_define' ? 'text-[#DDA96D]' : 'text-[#8E7765]'
                          }`}
                        >
                          Só reserva
                        </span>
                      </button>
                    </div>

                    {/* Bloco de Doces Adicionais */}
                    {packageMode !== 'to_define' && (
                      <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#E5CFAF]/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-semibold text-[#241208] block">
                              Quer incluir doces adicionais?
                            </span>
                            <span className="text-[10.5px] text-[#7A6353] tabular-nums">
                              {formatCurrency(portalData.config.unitPricePerSweet || 1.29)} por doce adicional
                            </span>
                          </div>
                          {extraQty > 0 && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#241208] text-[#DDA96D] text-[11px] font-bold tabular-nums">
                              +{extraQty} un
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {[0, 20, 30, 50, 100].map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => setExtraQty(q)}
                              className={`px-3 py-1.5 rounded-full text-xs font-semibold tabular-nums border transition-all cursor-pointer ${
                                extraQty === q
                                  ? 'bg-[#241208] text-white border-[#241208]'
                                  : 'bg-white text-[#5A4435] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                              }`}
                            >
                              {q === 0 ? 'Sem extras' : `+${q}`}
                            </button>
                          ))}
                        </div>

                        {extraQty > 0 && (
                          <div className="space-y-2 pt-1">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setExtraQty((q) => Math.max(0, q - 10))}
                                className="w-9 h-9 rounded-xl bg-white border border-[#2E1609]/[0.12] flex items-center justify-center text-[#241208] active:scale-95 cursor-pointer shrink-0"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={3000}
                                step={5}
                                value={extraQty}
                                onChange={(e) =>
                                  setExtraQty(Math.max(0, parseInt(e.target.value, 10) || 0))
                                }
                                className="flex-1 text-center py-2 rounded-xl bg-white border border-[#2E1609]/[0.12] text-base font-bold text-[#241208] tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => setExtraQty((q) => Math.min(3000, q + 10))}
                                className="w-9 h-9 rounded-xl bg-white border border-[#2E1609]/[0.12] flex items-center justify-center text-[#241208] active:scale-95 cursor-pointer shrink-0"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <input
                              type="text"
                              placeholder="Qual sabor nos adicionais? (opcional)"
                              value={extraFlavorNote}
                              onChange={(e) => setExtraFlavorNote(e.target.value)}
                              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#D8C5B0] text-base text-[#241208] placeholder:text-[#A38E7C]"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </motion.section>
                )}

                {step === 4 && (
                  <motion.section
                    key="wizard-step-4"
                    initial={{ opacity: 0, x: stepDirection * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: stepDirection * -24 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="apple-card rounded-[26px] p-5 space-y-4"
                  >
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-emerald-700">
                        Último passo
                      </span>
                      <h2 className="text-lg font-semibold text-[#241208] tracking-[-0.02em]">
                        Confira e confirme
                      </h2>
                      <p className="text-xs text-[#7A6353]">
                        Se estiver tudo certinho, toque no botão abaixo para enviar.
                      </p>
                    </div>

                    <div className="rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] divide-y divide-[#2E1609]/[0.07] text-xs">
                      <div className="p-3.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10.5px] uppercase tracking-[0.05em] text-[#8E7765] block">
                            Data e horário
                          </span>
                          <strong className="text-sm text-[#241208]">
                            {formatDateShortBr(selectedDate)} às {scheduledTime}
                          </strong>
                        </div>
                        <button
                          type="button"
                          onClick={() => goToStep(1)}
                          className="text-[11px] font-semibold text-[#9B6B36] hover:underline shrink-0 cursor-pointer"
                        >
                          Alterar
                        </button>
                      </div>

                      <div className="p-3.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10.5px] uppercase tracking-[0.05em] text-[#8E7765] block">
                            Festa / Cliente
                          </span>
                          <strong className="text-sm text-[#241208] break-words">
                            {eventName.trim()}
                          </strong>
                        </div>
                        <button
                          type="button"
                          onClick={() => goToStep(2)}
                          className="text-[11px] font-semibold text-[#9B6B36] hover:underline shrink-0 cursor-pointer"
                        >
                          Alterar
                        </button>
                      </div>

                      <div className="p-3.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10.5px] uppercase tracking-[0.05em] text-[#8E7765] block">
                            Pacote
                          </span>
                          <strong className="text-sm text-[#241208] block">
                            {selectedPackageSummary.label}
                          </strong>
                          {extraQty > 0 && extraFlavorNote.trim() && (
                            <span className="text-[11px] text-[#7A6353] block mt-0.5">
                              Adicionais: {extraFlavorNote.trim()}
                            </span>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <strong className="text-sm text-[#241208] tabular-nums block">
                            {selectedPackageSummary.toDefine
                              ? 'A definir'
                              : formatCurrency(selectedPackageSummary.price)}
                          </strong>
                          <button
                            type="button"
                            onClick={() => goToStep(3)}
                            className="text-[11px] font-semibold text-[#9B6B36] hover:underline cursor-pointer"
                          >
                            Alterar
                          </button>
                        </div>
                      </div>

                      <div className="p-3.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[10.5px] uppercase tracking-[0.05em] text-[#8E7765] block">
                            Registrado por
                          </span>
                          <strong className="text-sm text-emerald-800">{selectedStaff}</strong>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsChoosingStaff(true)}
                          className="text-[11px] font-semibold text-[#9B6B36] hover:underline cursor-pointer"
                        >
                          Trocar
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#5E4A3B] mb-1">
                        Alguma observação? (opcional)
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: tema da festa, entregar antes..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full px-3.5 py-3 rounded-2xl apple-input text-base text-[#241208] placeholder:text-[#A38E7C]"
                      />
                    </div>
                  </motion.section>
                )}
              </AnimatePresence>

              {submitError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}
            </div>
          ) : (
            /* ============ ABA 2: ENCOMENDAS JÁ ENVIADAS ============ */
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#241208]">
                  Próximas festas ({upcomingOrders.length})
                </h2>
                <div className="flex items-center gap-2">
                  {portalData.orders.length > 0 && (
                    <button
                      type="button"
                      disabled={isExportingExcel}
                      onClick={() => void handleExportExcel()}
                      className="px-2.5 py-1 rounded-full bg-white border border-[#2E1609]/[0.1] text-[11px] font-semibold text-[#241208] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-[#9B6B36]" />
                      <span>{isExportingExcel ? 'Gerando...' : 'Excel'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void loadPortal()}
                    className="text-xs font-semibold text-[#9B6B36] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Atualizar</span>
                  </button>
                </div>
              </div>

              {upcomingOrders.length === 0 ? (
                <div className="apple-card rounded-[24px] p-8 text-center space-y-3">
                  <CalendarIcon className="w-8 h-8 text-[#C69255]/70 mx-auto" />
                  <p className="text-sm font-semibold text-[#241208]">
                    Nenhuma festa futura registrada ainda
                  </p>
                  <p className="text-xs text-[#7A6353]">
                    Toque em <strong>Nova Encomenda</strong> para enviar a primeira data.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStep(1);
                      setActiveTab('new');
                    }}
                    className="px-5 py-2.5 rounded-full bg-[#241208] text-white text-xs font-semibold cursor-pointer"
                  >
                    + Nova Encomenda
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {upcomingOrders.map((ord) => {
                    const [, mm, dd] = ord.scheduledDate.split('-');
                    const monthShort = MONTHS_PT[(Number(mm) || 1) - 1]?.slice(0, 3) || '';
                    return (
                      <div
                        key={ord.id}
                        className="apple-card rounded-[22px] p-4 flex items-start gap-3.5"
                      >
                        <div className="w-13 py-2 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] text-center shrink-0">
                          <div className="text-base font-bold text-[#241208] leading-none tabular-nums">
                            {dd}
                          </div>
                          <div className="text-[10px] font-bold uppercase text-[#9B6B36] mt-0.5">
                            {monthShort}
                          </div>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[#241208] leading-snug">
                              {ord.eventName}
                            </h3>
                            <span className="text-xs font-bold text-[#241208] tabular-nums shrink-0">
                              {ord.totalAmount > 0 ? formatCurrency(ord.totalAmount) : 'A definir'}
                            </span>
                          </div>
                          <div className="text-xs text-[#6E5643]">
                            {ord.packageType} · {ord.scheduledTime}
                          </div>
                          <div className="pt-1.5 mt-1 border-t border-[#2E1609]/[0.06] flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#8E7765]">
                            <span>
                              {ord.submittedBy ? (
                                <>
                                  Por <strong className="text-[#5E4A3B]">{ord.submittedBy}</strong>
                                  {ord.submittedAt
                                    ? ` · ${formatSubmittedTimestamp(ord.submittedAt)}`
                                    : ''}
                                </>
                              ) : (
                                'Via planilha anterior'
                              )}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                              Na agenda
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {pastOrders.length > 0 && (
                <div className="pt-3 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#8E7765]">
                    Recentes / Já realizadas ({pastOrders.length})
                  </h3>
                  {pastOrders.slice(0, 10).map((ord) => (
                    <div
                      key={ord.id}
                      className="p-3.5 rounded-2xl bg-white/70 border border-[#2E1609]/[0.06] flex items-center justify-between gap-3 text-xs opacity-80"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#241208] truncate">
                          {formatDateShortBr(ord.scheduledDate)} · {ord.eventName}
                        </div>
                        <div className="text-[11px] text-[#7A6353] truncate">
                          {ord.packageType}
                          {ord.submittedBy ? ` · Por ${ord.submittedBy}` : ''}
                        </div>
                      </div>
                      <span className="font-semibold text-[#5E4A3B] tabular-nums shrink-0">
                        {ord.totalAmount > 0 ? formatCurrency(ord.totalAmount) : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>

        {/* Rodapé fixo na zona do dedão com CTA da etapa atual */}
        {showWizardChrome && (
          <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[460px] z-30 apple-glass-white border-t border-[#2E1609]/[0.1] px-4 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] space-y-2">
            {step === 3 && (
              <div className="flex items-center justify-between text-[11px] text-[#6E5643] tabular-nums">
                <span className="truncate">{selectedPackageSummary.label}</span>
                <strong className="text-[#241208] shrink-0">
                  {selectedPackageSummary.toDefine
                    ? 'A definir'
                    : formatCurrency(selectedPackageSummary.price)}
                </strong>
              </div>
            )}

            <button
              type="button"
              disabled={!canAdvanceStep}
              onClick={handlePrimaryBottomAction}
              className={`w-full min-h-[52px] rounded-full disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(36,18,8,0.22)] transition-all active:scale-[0.98] cursor-pointer ${
                step === 4
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-[#241208] hover:bg-[#3A1E0E]'
              }`}
            >
              {step === 4 ? (
                isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Registrando...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirmar Encomenda</span>
                  </>
                )
              ) : (
                <>
                  <span>{step === 3 ? 'Revisar pedido' : 'Continuar'}</span>
                  <ArrowRight className="w-4 h-4 text-[#DDA96D]" />
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
