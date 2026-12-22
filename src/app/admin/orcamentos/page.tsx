'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '@/context/StoreContext';
import {
  CustomerEventType,
  CustomOrderOption,
  Quote,
  QuoteDefaults,
  QuoteItem,
  QuoteStatus,
  SpecialWrapperOption,
} from '@/types';
import {
  DEFAULT_PREMIUM_PACKAGE_NOTE,
  DEFAULT_PREMIUM_PACKAGE_TITLE,
  DEFAULT_QUOTE_DEFAULTS,
  DEFAULT_SPECIAL_WRAPPER_FEE_PER_HUNDRED,
  DEFAULT_SPECIAL_WRAPPERS_TERMS,
  addDaysToDateStr,
  buildQuoteWhatsAppMessage,
  calculatePartyRecommendation,
  calculateQuoteTotals,
  daysSinceIsoDate,
  estimateQuoteInternalCost,
  formatDateBR,
  getSpecialWrapperLabel,
  isQuoteExpired,
  resolveQuoteDefaults,
} from '@/lib/quotes';
import { CUSTOMER_EVENT_TYPE_LABELS } from '@/lib/loyalty';
import { getAdminAuthHeaders } from '@/lib/auth-headers';
import { buildQuotePdfBase64, downloadQuotePdf } from '@/lib/quote-pdf';
import { formatCurrency, getLocalDateString } from '@/lib/utils';
import QuoteProposalDocument, { QuoteStoreBrand } from '@/components/QuoteProposalDocument';
import ConfirmDialog from '@/components/ConfirmDialog';
import AppleSelect from '@/components/ui/AppleSelect';
import {
  APPLE_SPRING,
  AnimatedCheckmark,
  AnimatedCollapse,
  ElasticSwitch,
  RollingCurrency,
  RollingNumber,
  SlidingTabs,
} from '@/components/ui/MotionPrimitives';
import {
  ArrowLeft,
  Calendar,
  CalendarCheck,
  Cake,
  Candy,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Link2,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Users,
  X,
  AlertCircle,
} from 'lucide-react';

type MainTab = 'list' | 'builder' | 'defaults';
type StatusFilter = 'all' | 'draft' | 'sent' | 'approved' | 'closed';
type ItemAdderTab = 'sweets' | 'cake' | 'product' | 'custom';

function getSweetUnitPrice(flavor: CustomOrderOption): number {
  if (flavor.type === 'sweet_traditional') return 1.4 + (flavor.extraPrice > 0 ? flavor.extraPrice : 0);
  if (flavor.type === 'sweet_gourmet') return 1.8 + (flavor.extraPrice > 0 ? flavor.extraPrice : 0);
  if (flavor.type === 'sweet_fine') return flavor.extraPrice > 0 ? flavor.extraPrice : 3.5;
  return flavor.extraPrice > 0 ? flavor.extraPrice : 1.8;
}

const EVENT_TYPE_OPTIONS: Array<{ value: CustomerEventType; label: string }> = [
  { value: 'birthday_kids', label: CUSTOMER_EVENT_TYPE_LABELS.birthday_kids },
  { value: 'birthday_adult', label: CUSTOMER_EVENT_TYPE_LABELS.birthday_adult },
  { value: 'wedding', label: CUSTOMER_EVENT_TYPE_LABELS.wedding },
  { value: 'baptism', label: CUSTOMER_EVENT_TYPE_LABELS.baptism },
  { value: 'corporate', label: CUSTOMER_EVENT_TYPE_LABELS.corporate },
  { value: 'other', label: CUSTOMER_EVENT_TYPE_LABELS.other },
];

const STATUS_META: Record<
  QuoteStatus,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  draft: {
    label: 'Rascunho',
    bg: 'bg-stone-100',
    text: 'text-stone-700',
    border: 'border-stone-200',
    dot: 'bg-stone-400',
  },
  sent: {
    label: 'Enviado',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    dot: 'bg-amber-500',
  },
  approved: {
    label: 'Aprovado',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    dot: 'bg-emerald-500',
  },
  declined: {
    label: 'Recusado',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-200',
    dot: 'bg-rose-500',
  },
  expired: {
    label: 'Expirado',
    bg: 'bg-stone-100',
    text: 'text-stone-600',
    border: 'border-stone-200',
    dot: 'bg-stone-400',
  },
};

export default function AdminOrcamentosPage() {
  const {
    quotes,
    addQuote,
    updateQuote,
    deleteQuote,
    duplicateQuote,
    convertQuoteToOrder,
    products,
    customOptions,
    recipes,
    ingredients,
    customers,
    settings,
    updateSettings,
  } = useStore();

  const resolvedDefaults = useMemo(() => resolveQuoteDefaults(settings), [settings]);

  const storeBrand = useMemo<QuoteStoreBrand>(
    () => ({
      storeName: settings.storeName || 'Ana Melo Confeitaria',
      tagline: settings.tagline,
      whatsapp: settings.whatsapp,
      instagram: settings.instagram,
      instagramUrl: settings.instagramUrl,
      publicAddressText: settings.publicAddressText || 'Umuarama - PR',
      address: settings.showExactAddressPublicly ? settings.address : undefined,
    }),
    [settings]
  );

  // Navegação principal
  const [activeTab, setActiveTab] = useState<MainTab>('list');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);

  // Toast & Diálogos
  const [toast, setToast] = useState<string | null>(null);
  const [previewQuote, setPreviewQuote] = useState<Quote | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Quote | null>(null);
  const [confirmConvert, setConfirmConvert] = useState<Quote | null>(null);
  const [sendingWaId, setSendingWaId] = useState<string | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  };

  // ============================================================================
  // ESTADO DO MONTADOR DE ORÇAMENTOS
  // ============================================================================
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [eventLabel, setEventLabel] = useState('');
  const [eventType, setEventType] = useState<CustomerEventType>('birthday_kids');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('15:00');
  const [guestCountInput, setGuestCountInput] = useState('');

  const [items, setItems] = useState<QuoteItem[]>([]);
  const [surchargePercentInput, setSurchargePercentInput] = useState('');
  const [surchargeEmbeddedInItems, setSurchargeEmbeddedInItems] = useState(true);
  const [showPremiumPackageNote, setShowPremiumPackageNote] = useState(true);
  const [premiumPackageTitle, setPremiumPackageTitle] = useState(
    resolvedDefaults.premiumPackageTitle || DEFAULT_PREMIUM_PACKAGE_TITLE
  );
  const [premiumPackageNote, setPremiumPackageNote] = useState(
    resolvedDefaults.premiumPackageNote || DEFAULT_PREMIUM_PACKAGE_NOTE
  );
  const [specialWrapperOption, setSpecialWrapperOption] = useState<SpecialWrapperOption>('none');
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValueInput, setDiscountValueInput] = useState('');
  const [deliveryType, setDeliveryType] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryFeeInput, setDeliveryFeeInput] = useState(String(settings.defaultDeliveryFee || 0));

  const [enableHalfDeposit, setEnableHalfDeposit] = useState(
    settings.enableHalfDepositForPreOrders ?? true
  );
  const [depositPercent, setDepositPercent] = useState(50);
  const [showCardOption, setShowCardOption] = useState(settings.enableCardPayment ?? true);
  const [validityDays, setValidityDays] = useState(resolvedDefaults.defaultValidityDays);

  const [introMessage, setIntroMessage] = useState(resolvedDefaults.introMessage);
  const [reservationTerms, setReservationTerms] = useState(resolvedDefaults.reservationTerms);
  const [paymentTerms, setPaymentTerms] = useState(resolvedDefaults.paymentTerms);
  const [pickupCareTerms, setPickupCareTerms] = useState(resolvedDefaults.pickupCareTerms);
  const [cancellationTerms, setCancellationTerms] = useState(resolvedDefaults.cancellationTerms);
  const [specialWrappersTerms, setSpecialWrappersTerms] = useState(
    resolvedDefaults.specialWrappersTerms || DEFAULT_SPECIAL_WRAPPERS_TERMS
  );
  const [footerNote, setFooterNote] = useState(resolvedDefaults.footerNote);
  const [internalNotes, setInternalNotes] = useState('');
  const [showTermsEditor, setShowTermsEditor] = useState(false);

  // ============================================================================
  // ADICIONADOR RÁPIDO DE ITENS (DOCES / BOLO / CARDÁPIO / LIVRE)
  // ============================================================================
  const [itemAdderTab, setItemAdderTab] = useState<ItemAdderTab>('sweets');

  // Doces
  const [sweetLineFilter, setSweetLineFilter] = useState<'all' | 'traditional' | 'gourmet' | 'fine'>('all');
  const [sweetDraftQtys, setSweetDraftQtys] = useState<Record<string, number>>({});

  // Bolo
  const cakeProductBase = useMemo(
    () =>
      products.find((p) => p.productType === 'cake' && p.isCustomOrder) ||
      products.find((p) => p.name.toLowerCase().includes('bolo')),
    [products]
  );
  const cakeSizes = useMemo(() => customOptions.filter((o) => o.type === 'size' && o.isAvailable), [customOptions]);
  const cakeDoughs = useMemo(() => customOptions.filter((o) => o.type === 'dough' && o.isAvailable), [customOptions]);
  const cakeFillings = useMemo(() => customOptions.filter((o) => o.type === 'filling' && o.isAvailable), [customOptions]);
  const cakeToppings = useMemo(() => customOptions.filter((o) => o.type === 'topping' && o.isAvailable), [customOptions]);
  const cakeExtras = useMemo(() => customOptions.filter((o) => o.type === 'extra' && o.isAvailable), [customOptions]);

  const sweetOptions = useMemo(() => {
    return customOptions.filter((o) => {
      if (!o.isAvailable) return false;
      if (sweetLineFilter === 'traditional') return o.type === 'sweet_traditional';
      if (sweetLineFilter === 'gourmet') return o.type === 'sweet_gourmet';
      if (sweetLineFilter === 'fine') return o.type === 'sweet_fine';
      return (
        o.type === 'sweet_traditional' ||
        o.type === 'sweet_gourmet' ||
        o.type === 'sweet_fine'
      );
    });
  }, [customOptions, sweetLineFilter]);

  const [cakeSizeId, setCakeSizeId] = useState('');
  const [cakeDoughId, setCakeDoughId] = useState('');
  const [cakeFillingIds, setCakeFillingIds] = useState<string[]>([]);
  const [cakeToppingId, setCakeToppingId] = useState('');
  const [cakeExtraIds, setCakeExtraIds] = useState<string[]>([]);
  const [cakeMessage, setCakeMessage] = useState('');

  // Produto do cardápio
  const [selectedProductId, setSelectedProductId] = useState('');
  const [selectedProductQty, setSelectedProductQty] = useState('1');
  const [selectedProductPrice, setSelectedProductPrice] = useState('');

  // Item livre
  const [customTitle, setCustomTitle] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customUnit, setCustomUnit] = useState('un');
  const [customPrice, setCustomPrice] = useState('');

  // ============================================================================
  // EDITOR DE TEXTOS PADRÃO (ABA 3)
  // ============================================================================
  const [defaultsDraft, setDefaultsDraft] = useState<QuoteDefaults>(resolvedDefaults);

  const openDefaultsTab = () => {
    setDefaultsDraft(resolveQuoteDefaults(settings));
    setActiveTab('defaults');
  };

  const handleSaveDefaults = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({
      quoteDefaults: {
        ...defaultsDraft,
        defaultValidityDays: Math.max(1, Math.min(90, Number(defaultsDraft.defaultValidityDays) || 7)),
        weddingSurchargePercent: Math.max(
          0,
          Math.min(200, Number(defaultsDraft.weddingSurchargePercent) || 0)
        ),
        specialWrapperFeePerHundred: Math.max(
          0,
          Math.round(
            (Number(defaultsDraft.specialWrapperFeePerHundred) ||
              DEFAULT_SPECIAL_WRAPPER_FEE_PER_HUNDRED) * 100
          ) / 100
        ),
      },
    });
    showToast('Textos e regras padrão salvos e sincronizados na nuvem!');
  };

  const handleResetDefaults = () => {
    setDefaultsDraft({ ...DEFAULT_QUOTE_DEFAULTS });
    showToast('Textos restaurados no editor — clique em Salvar para aplicar.');
  };

  // ============================================================================
  // INICIALIZAR / ABRIR MONTADOR
  // ============================================================================
  const startNewQuote = () => {
    const defs = resolveQuoteDefaults(settings);
    setEditingQuoteId(null);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setEventLabel('');
    setEventType('birthday_kids');
    setEventDate('');
    setEventTime('15:00');
    setGuestCountInput('');
    setItems([]);
    setSurchargePercentInput('');
    setSurchargeEmbeddedInItems(true);
    setShowPremiumPackageNote(true);
    setPremiumPackageTitle(defs.premiumPackageTitle || DEFAULT_PREMIUM_PACKAGE_TITLE);
    setPremiumPackageNote(defs.premiumPackageNote || DEFAULT_PREMIUM_PACKAGE_NOTE);
    setSpecialWrapperOption('none');
    setDiscountType('fixed');
    setDiscountValueInput('');
    setDeliveryType('pickup');
    setDeliveryAddress('');
    setDeliveryFeeInput(String(settings.defaultDeliveryFee || 0));
    setEnableHalfDeposit(settings.enableHalfDepositForPreOrders ?? true);
    setDepositPercent(50);
    setShowCardOption(settings.enableCardPayment ?? true);
    setValidityDays(defs.defaultValidityDays);
    setIntroMessage(defs.introMessage);
    setReservationTerms(defs.reservationTerms);
    setPaymentTerms(defs.paymentTerms);
    setPickupCareTerms(defs.pickupCareTerms);
    setCancellationTerms(defs.cancellationTerms);
    setSpecialWrappersTerms(defs.specialWrappersTerms || DEFAULT_SPECIAL_WRAPPERS_TERMS);
    setFooterNote(defs.footerNote);
    setInternalNotes('');
    setShowTermsEditor(false);
    setSweetDraftQtys({});
    setCakeSizeId(cakeSizes[0]?.id || '');
    setCakeDoughId(cakeDoughs[0]?.id || '');
    setCakeFillingIds(cakeFillings[0]?.id ? [cakeFillings[0].id] : []);
    setCakeToppingId(cakeToppings[0]?.id || '');
    setCakeExtraIds([]);
    setCakeMessage('');
    setActiveTab('builder');
  };

  const startEditQuote = (q: Quote) => {
    setEditingQuoteId(q.id);
    setCustomerName(q.customerName);
    setCustomerPhone(q.customerPhone);
    setCustomerEmail(q.customerEmail || '');
    setEventLabel(q.eventLabel || '');
    setEventType(q.eventType || 'birthday_kids');
    setEventDate(q.eventDate || '');
    setEventTime(q.eventTime || '15:00');
    setGuestCountInput(q.guestCount ? String(q.guestCount) : '');
    setItems(q.items || []);
    setSurchargePercentInput(q.surchargePercent ? String(q.surchargePercent) : '');
    setSurchargeEmbeddedInItems(q.surchargeEmbeddedInItems !== false);
    setShowPremiumPackageNote(q.showPremiumPackageNote !== false);
    setPremiumPackageTitle(
      q.premiumPackageTitle ||
        resolvedDefaults.premiumPackageTitle ||
        DEFAULT_PREMIUM_PACKAGE_TITLE
    );
    setPremiumPackageNote(
      q.premiumPackageNote ||
        resolvedDefaults.premiumPackageNote ||
        DEFAULT_PREMIUM_PACKAGE_NOTE
    );
    setSpecialWrapperOption(q.specialWrapperOption || 'none');
    setDiscountType(q.discountType || 'fixed');
    setDiscountValueInput(q.discountValue ? String(q.discountValue) : '');
    setDeliveryType(q.deliveryType || 'pickup');
    setDeliveryAddress(q.deliveryAddress || '');
    setDeliveryFeeInput(String(q.deliveryFee || 0));
    setEnableHalfDeposit(q.enableHalfDeposit);
    setDepositPercent(q.depositPercent || 50);
    setShowCardOption(q.showCardOption);
    setValidityDays(q.validityDays || resolvedDefaults.defaultValidityDays);
    setIntroMessage(q.introMessage);
    setReservationTerms(q.reservationTerms);
    setPaymentTerms(q.paymentTerms);
    setPickupCareTerms(q.pickupCareTerms);
    setCancellationTerms(q.cancellationTerms);
    setSpecialWrappersTerms(
      q.specialWrappersTerms ||
        resolvedDefaults.specialWrappersTerms ||
        DEFAULT_SPECIAL_WRAPPERS_TERMS
    );
    setFooterNote(q.footerNote);
    setInternalNotes(q.internalNotes || '');
    setShowTermsEditor(false);
    setActiveTab('builder');
  };

  // ============================================================================
  // CÁLCULOS AO VIVO DO MONTADOR
  // ============================================================================
  const parsedSurchargePercent = Math.max(
    0,
    Math.min(200, parseFloat(surchargePercentInput.replace(',', '.')) || 0)
  );
  const parsedDiscountValue = parseFloat(discountValueInput.replace(',', '.')) || 0;
  const parsedDeliveryFee = parseFloat(deliveryFeeInput.replace(',', '.')) || 0;
  const parsedGuests = parseInt(guestCountInput, 10) || 0;

  const partyRec = useMemo(
    () => (parsedGuests > 0 ? calculatePartyRecommendation(parsedGuests) : null),
    [parsedGuests]
  );

  const specialWrapperFeePerHundred =
    resolvedDefaults.specialWrapperFeePerHundred ?? DEFAULT_SPECIAL_WRAPPER_FEE_PER_HUNDRED;

  const liveTotals = useMemo(
    () =>
      calculateQuoteTotals({
        items,
        surchargePercent: parsedSurchargePercent,
        specialWrapperOption,
        specialWrapperFeePerHundred,
        discountType,
        discountValue: parsedDiscountValue,
        deliveryType,
        deliveryFee: parsedDeliveryFee,
        enableHalfDeposit,
        depositPercent,
        passCardFeeToCustomer: settings.passCardFeeToCustomer ?? true,
        cardFeePercent: settings.cardFeePercent ?? 4.99,
      }),
    [
      items,
      parsedSurchargePercent,
      specialWrapperOption,
      specialWrapperFeePerHundred,
      discountType,
      parsedDiscountValue,
      deliveryType,
      parsedDeliveryFee,
      enableHalfDeposit,
      depositPercent,
      settings.passCardFeeToCustomer,
      settings.cardFeePercent,
    ]
  );

  const internalCostEstimate = useMemo(
    () => estimateQuoteInternalCost(items, recipes, ingredients),
    [items, recipes, ingredients]
  );

  const estimatedProfit = Math.max(0, liveTotals.totalAmount - internalCostEstimate.estimatedCost);
  const estimatedMarginPct =
    liveTotals.totalAmount > 0 && internalCostEstimate.estimatedCost > 0
      ? ((liveTotals.totalAmount - internalCostEstimate.estimatedCost) / liveTotals.totalAmount) * 100
      : null;

  // Autocomplete de clientes do CRM
  const matchingCustomers = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.phoneDigits.includes(q.replace(/\D/g, ''))
      )
      .slice(0, 5);
  }, [customers, customerName]);

  // ============================================================================
  // ADICIONAR ITENS
  // ============================================================================
  const sweetSelectionSummary = useMemo(() => {
    const entries: Array<{ flavor: CustomOrderOption; qty: number; unitPrice: number }> = [];
    for (const [id, qty] of Object.entries(sweetDraftQtys)) {
      if (qty <= 0) continue;
      const flavor = customOptions.find((o) => o.id === id);
      if (!flavor) continue;
      entries.push({ flavor, qty, unitPrice: getSweetUnitPrice(flavor) });
    }
    const totalUnits = entries.reduce((s, e) => s + e.qty, 0);
    const sweetsSubtotal = entries.reduce((s, e) => s + e.qty * e.unitPrice, 0);
    const total = Math.round(sweetsSubtotal * 100) / 100;
    return { entries, totalUnits, total };
  }, [sweetDraftQtys, customOptions]);

  const handleAddSweetsItem = () => {
    if (sweetSelectionSummary.totalUnits <= 0) {
      showToast('Selecione a quantidade de pelo menos um sabor de doce.');
      return;
    }

    const typesUsed = new Set(sweetSelectionSummary.entries.map((e) => e.flavor.type));
    let label = 'Doces de Festa Sortidos';
    if (typesUsed.size === 1) {
      if (typesUsed.has('sweet_traditional')) label = 'Doces Tradicionais';
      else if (typesUsed.has('sweet_gourmet')) label = 'Doces Gourmet';
      else if (typesUsed.has('sweet_fine')) label = 'Doces Finos';
    }

    const flavorsList = sweetSelectionSummary.entries.map(
      (e) => `${e.qty}x ${e.flavor.name} (${formatCurrency(e.unitPrice)}/un)`
    );

    const avgUnit =
      Math.round((sweetSelectionSummary.total / sweetSelectionSummary.totalUnits) * 100) / 100;

    const newItem: QuoteItem = {
      id: `qi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'sweets',
      title: `${label} (${sweetSelectionSummary.totalUnits} un)`,
      quantity: sweetSelectionSummary.totalUnits,
      unitLabel: 'un',
      unitPrice: avgUnit,
      totalPrice: sweetSelectionSummary.total,
      customDetails: {
        sweetPackageSize: `${sweetSelectionSummary.totalUnits} unidades`,
        selectedFlavors: flavorsList,
        wrapperType: getSpecialWrapperLabel(specialWrapperOption),
      },
    };

    setItems((prev) => [...prev, newItem]);
    setSweetDraftQtys({});
    showToast(`${newItem.title} adicionado à proposta!`);
  };

  const cakeDraftPrice = useMemo(() => {
    const base = cakeProductBase?.price || 65;
    const size = cakeSizes.find((s) => s.id === (cakeSizeId || cakeSizes[0]?.id));
    const dough = cakeDoughs.find((d) => d.id === (cakeDoughId || cakeDoughs[0]?.id));
    const topping = cakeToppings.find((t) => t.id === (cakeToppingId || cakeToppings[0]?.id));
    const fillingsExtra = cakeFillingIds.reduce((sum, id) => {
      const f = cakeFillings.find((x) => x.id === id);
      return sum + (f?.extraPrice || 0);
    }, 0);
    const extrasSum = cakeExtraIds.reduce((sum, id) => {
      const ex = cakeExtras.find((x) => x.id === id);
      return sum + (ex?.extraPrice || 0);
    }, 0);
    return (
      Math.round(
        (base +
          (size?.extraPrice || 0) +
          (dough?.extraPrice || 0) +
          (topping?.extraPrice || 0) +
          fillingsExtra +
          extrasSum) *
          100
      ) / 100
    );
  }, [
    cakeProductBase,
    cakeSizes,
    cakeDoughs,
    cakeToppings,
    cakeFillings,
    cakeExtras,
    cakeSizeId,
    cakeDoughId,
    cakeToppingId,
    cakeFillingIds,
    cakeExtraIds,
  ]);

  const handleAddCakeItem = () => {
    const size = cakeSizes.find((s) => s.id === (cakeSizeId || cakeSizes[0]?.id));
    const dough = cakeDoughs.find((d) => d.id === (cakeDoughId || cakeDoughs[0]?.id));
    const topping = cakeToppings.find((t) => t.id === (cakeToppingId || cakeToppings[0]?.id));
    const fillingNames = cakeFillingIds
      .map((id) => cakeFillings.find((f) => f.id === id)?.name)
      .filter(Boolean) as string[];
    const extraNames = cakeExtraIds
      .map((id) => cakeExtras.find((e) => e.id === id)?.name)
      .filter(Boolean) as string[];

    const newItem: QuoteItem = {
      id: `qi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'cake',
      title: `Bolo Artesanal Sob Encomenda${size ? ` — ${size.name}` : ''}`,
      quantity: 1,
      unitLabel: 'un',
      unitPrice: cakeDraftPrice,
      totalPrice: cakeDraftPrice,
      productId: cakeProductBase?.id,
      customDetails: {
        size: size?.name,
        dough: dough?.name,
        fillings: fillingNames.length ? fillingNames : undefined,
        topping: topping?.name,
        extras: extraNames.length ? extraNames : undefined,
        cakeMessage: cakeMessage.trim() || undefined,
      },
    };

    setItems((prev) => [...prev, newItem]);
    setCakeExtraIds([]);
    setCakeMessage('');
    showToast('Bolo adicionado à proposta!');
  };

  const handleAddProductItem = () => {
    const prod = products.find((p) => p.id === selectedProductId);
    if (!prod) {
      showToast('Selecione um produto do cardápio.');
      return;
    }
    const qty = Math.max(1, parseInt(selectedProductQty, 10) || 1);
    const unit =
      selectedProductPrice.trim() !== ''
        ? parseFloat(selectedProductPrice.replace(',', '.')) || prod.price
        : prod.price;

    const newItem: QuoteItem = {
      id: `qi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'product',
      title: prod.name,
      description: prod.description || undefined,
      quantity: qty,
      unitLabel: 'un',
      unitPrice: unit,
      totalPrice: Math.round(qty * unit * 100) / 100,
      productId: prod.id,
    };

    setItems((prev) => [...prev, newItem]);
    setSelectedProductId('');
    setSelectedProductQty('1');
    setSelectedProductPrice('');
    showToast(`${prod.name} adicionado!`);
  };

  const handleAddCustomItem = () => {
    if (!customTitle.trim()) {
      showToast('Informe o nome do item personalizado.');
      return;
    }
    const qty = Math.max(0.5, parseFloat(customQty.replace(',', '.')) || 1);
    const unit = Math.max(0, parseFloat(customPrice.replace(',', '.')) || 0);

    const newItem: QuoteItem = {
      id: `qi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'custom',
      title: customTitle.trim(),
      description: customDesc.trim() || undefined,
      quantity: qty,
      unitLabel: customUnit.trim() || 'un',
      unitPrice: unit,
      totalPrice: Math.round(qty * unit * 100) / 100,
    };

    setItems((prev) => [...prev, newItem]);
    setCustomTitle('');
    setCustomDesc('');
    setCustomQty('1');
    setCustomPrice('');
    showToast('Item personalizado adicionado!');
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  // ============================================================================
  // SALVAR, COMPARTILHAR WHATSAPP, COPIAR LINK & PDF
  // ============================================================================
  const getPublicQuoteUrl = (token: string): string => {
    if (typeof window === 'undefined') return `/orcamento/${token}`;
    return `${window.location.origin}/orcamento/${token}`;
  };

  const persistBuilderQuote = (nextStatus?: QuoteStatus): Quote | null => {
    if (!customerName.trim()) {
      showToast('Informe o nome do cliente para salvar o orçamento.');
      return null;
    }
    if (items.length === 0) {
      showToast('Adicione pelo menos um item à proposta.');
      return null;
    }

    const todayStr = getLocalDateString();
    const safeValidityDays = Math.max(1, Math.min(90, Number(validityDays) || 7));
    const validUntil = addDaysToDateStr(todayStr, safeValidityDays);
    const resolvedWrapperLabel = getSpecialWrapperLabel(specialWrapperOption);
    const normalizedItems: QuoteItem[] = items.map((it) =>
      it.kind === 'sweets'
        ? {
            ...it,
            customDetails: {
              ...it.customDetails,
              wrapperType: resolvedWrapperLabel,
            },
          }
        : it
    );

    const payload = {
      status: nextStatus || 'draft',
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: customerEmail.trim() || undefined,
      eventLabel: eventLabel.trim() || undefined,
      eventType: eventLabel.trim() ? eventType : undefined,
      eventDate: eventDate || undefined,
      eventTime: eventTime || undefined,
      guestCount: parsedGuests > 0 ? parsedGuests : undefined,
      items: normalizedItems,
      subtotal: liveTotals.subtotal,
      surchargePercent: parsedSurchargePercent > 0 ? parsedSurchargePercent : undefined,
      surchargeAmount: liveTotals.surchargeAmount > 0 ? liveTotals.surchargeAmount : undefined,
      surchargeEmbeddedInItems: parsedSurchargePercent > 0 ? surchargeEmbeddedInItems : undefined,
      showPremiumPackageNote: parsedSurchargePercent > 0 ? showPremiumPackageNote : false,
      premiumPackageTitle:
        parsedSurchargePercent > 0 && showPremiumPackageNote
          ? premiumPackageTitle.trim() || DEFAULT_PREMIUM_PACKAGE_TITLE
          : undefined,
      premiumPackageNote:
        parsedSurchargePercent > 0 && showPremiumPackageNote
          ? premiumPackageNote.trim() || DEFAULT_PREMIUM_PACKAGE_NOTE
          : undefined,
      specialWrapperOption,
      specialWrapperFeePerHundred,
      specialWrapperAmount: liveTotals.specialWrapperAmount,
      discountType,
      discountValue: parsedDiscountValue,
      discountAmount: liveTotals.discountAmount,
      deliveryType,
      deliveryAddress: deliveryType === 'delivery' ? deliveryAddress.trim() || undefined : undefined,
      deliveryFee: liveTotals.deliveryFee,
      totalAmount: liveTotals.totalAmount,
      enableHalfDeposit,
      depositPercent: liveTotals.depositPercent,
      depositAmount: liveTotals.depositAmount,
      remainingAmount: liveTotals.remainingAmount,
      showCardOption,
      cardFeePercent: settings.cardFeePercent ?? 4.99,
      passCardFeeToCustomer: settings.passCardFeeToCustomer ?? true,
      validityDays: safeValidityDays,
      validUntil,
      introMessage,
      reservationTerms,
      paymentTerms,
      pickupCareTerms,
      cancellationTerms,
      specialWrappersTerms,
      footerNote,
      internalNotes: internalNotes.trim() || undefined,
      sentAt: nextStatus === 'sent' ? new Date().toISOString() : undefined,
    };

    if (editingQuoteId) {
      const existing = quotes.find((q) => q.id === editingQuoteId);
      const resolvedStatus = nextStatus || existing?.status || 'draft';
      updateQuote(editingQuoteId, {
        ...payload,
        status: resolvedStatus,
        sentAt:
          resolvedStatus === 'sent'
            ? existing?.sentAt || new Date().toISOString()
            : existing?.sentAt,
      });
      const updatedSnapshot: Quote = {
        ...(existing as Quote),
        ...payload,
        status: resolvedStatus,
        sentAt:
          resolvedStatus === 'sent'
            ? existing?.sentAt || new Date().toISOString()
            : existing?.sentAt,
        updatedAt: new Date().toISOString(),
      };
      showToast(`Orçamento ${updatedSnapshot.quoteNumber} atualizado!`);
      return updatedSnapshot;
    }

    const created = addQuote(payload);
    setEditingQuoteId(created.id);
    showToast(`Orçamento ${created.quoteNumber} criado e salvo!`);
    return created;
  };

  const handleSendWhatsAppApiForQuote = async (q: Quote) => {
    if (sendingWaId) return;
    const digits = (q.customerPhone || '').replace(/\D/g, '');
    if (digits.length < 10) {
      showToast('Informe o WhatsApp do cliente (com DDD) para enviar pela API.');
      return;
    }

    setSendingWaId(q.id);
    try {
      const publicUrl = getPublicQuoteUrl(q.publicToken);
      const message = buildQuoteWhatsAppMessage(q, settings, publicUrl);
      const { base64, fileName } = await buildQuotePdfBase64(q, storeBrand);
      const headers = await getAdminAuthHeaders();

      const res = await fetch('/api/whatsapp/send-quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          phone: q.customerPhone,
          message,
          pdfBase64: base64,
          fileName,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        showToast(
          data?.error ||
            'Não foi possível enviar pela API do WhatsApp. Verifique a conexão em Configurações.'
        );
        return;
      }

      if (q.status === 'draft') {
        updateQuote(q.id, { status: 'sent', sentAt: new Date().toISOString() });
      }
      showToast(`Orçamento ${q.quoteNumber} enviado no WhatsApp de ${q.customerName} (PDF + link)!`);
    } catch {
      showToast('Erro de conexão ao disparar orçamento pela API do WhatsApp.');
    } finally {
      setSendingWaId(null);
    }
  };

  const handleCopyQuoteLink = async (q: Quote) => {
    const url = getPublicQuoteUrl(q.publicToken);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link da proposta copiado!');
    } catch {
      showToast(url);
    }
  };

  const handleDownloadPdf = async (q: Quote) => {
    if (downloadingPdfId) return;
    setDownloadingPdfId(q.id);
    try {
      const fileName = await downloadQuotePdf(q, storeBrand);
      showToast(`PDF "${fileName}" baixado!`);
    } catch {
      showToast('Não foi possível gerar o PDF agora.');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  // ============================================================================
  // MÉTRICAS E FILTROS DO CRM (ABA 1)
  // ============================================================================
  const crmStats = useMemo(() => {
    let openCount = 0;
    let openValue = 0;
    let approvedCount = 0;
    let approvedValue = 0;
    let followUpCount = 0;

    for (const q of quotes) {
      const expired = isQuoteExpired(q);
      if (q.status === 'approved') {
        approvedCount += 1;
        approvedValue += q.totalAmount;
      } else if (q.status === 'sent' && !expired) {
        openCount += 1;
        openValue += q.totalAmount;
        if (daysSinceIsoDate(q.sentAt || q.createdAt) >= 3) {
          followUpCount += 1;
        }
      }
    }

    const decidedCount = quotes.filter(
      (q) => q.status === 'approved' || q.status === 'declined' || isQuoteExpired(q)
    ).length;
    const conversionRate = decidedCount > 0 ? (approvedCount / decidedCount) * 100 : 0;

    return { openCount, openValue, approvedCount, approvedValue, conversionRate, followUpCount };
  }, [quotes]);

  const filteredQuotes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return quotes.filter((q) => {
      const expired = isQuoteExpired(q);
      if (statusFilter === 'draft' && q.status !== 'draft') return false;
      if (statusFilter === 'sent' && (q.status !== 'sent' || expired)) return false;
      if (statusFilter === 'approved' && q.status !== 'approved') return false;
      if (statusFilter === 'closed' && q.status !== 'declined' && !expired) return false;

      if (query) {
        const hay = `${q.quoteNumber} ${q.customerName} ${q.customerPhone} ${q.eventLabel || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [quotes, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Cabeçalho Principal */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Orçamentos & Propostas
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Gere propostas completas em PDF e link online para WhatsApp, acompanhe respostas e converta em encomenda em 1 clique.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {activeTab === 'builder' ? (
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className="px-4 py-2.5 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.12] text-[#241208] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#9B6B36]" />
              <span>Voltar para Propostas</span>
            </button>
          ) : (
            <>
              <SlidingTabs
                idPrefix="quotes-main-tabs"
                variant="light"
                size="sm"
                value={activeTab}
                onChange={(next) => {
                  if (next === 'defaults') {
                    openDefaultsTab();
                  } else {
                    setActiveTab(next);
                  }
                }}
                options={[
                  { id: 'list', label: `Propostas (${quotes.length})`, icon: FileText },
                  { id: 'defaults', label: 'Textos Padrão', icon: Settings2 },
                ]}
              />

              <button
                type="button"
                onClick={startNewQuote}
                className="px-4 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_6px_20px_-6px_rgba(36,18,8,0.45)] active:scale-[0.98] transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                <span>Novo Orçamento</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* ========================================================================
          ABA 1: LISTA & FUNIL CRM DE ORÇAMENTOS
         ======================================================================== */}
      {activeTab === 'list' && (
        <div className="apple-panel-enter space-y-5">
          {/* KPIs CRM */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-1">
              <span className="text-[11px] font-medium text-[#7A6353] block">Em Negociação</span>
              <div className="text-xl sm:text-2xl font-semibold text-[#241208] tracking-[-0.02em]">
                <RollingCurrency value={crmStats.openValue} />
              </div>
              <span className="text-[11px] text-[#9B6B36] font-medium block tabular-nums">
                <RollingNumber value={crmStats.openCount} /> proposta(s) enviada(s)
              </span>
            </div>

            <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-1">
              <span className="text-[11px] font-medium text-[#7A6353] block">Fechados / Aprovados</span>
              <div className="text-xl sm:text-2xl font-semibold text-emerald-700 tracking-[-0.02em]">
                <RollingCurrency value={crmStats.approvedValue} />
              </div>
              <span className="text-[11px] text-emerald-700/80 font-medium block tabular-nums">
                <RollingNumber value={crmStats.approvedCount} /> orçamento(s) aprovado(s)
              </span>
            </div>

            <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-1">
              <span className="text-[11px] font-medium text-[#7A6353] block">Taxa de Conversão</span>
              <div className="text-xl sm:text-2xl font-semibold text-[#241208] tracking-[-0.02em]">
                <RollingNumber value={crmStats.conversionRate} decimals={0} suffix="%" />
              </div>
              <span className="text-[11px] text-[#8E7765] block">Sobre propostas decididas</span>
            </div>

            <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-1">
              <span className="text-[11px] font-medium text-[#7A6353] block">Follow-up (3+ dias)</span>
              <div
                className={`text-xl sm:text-2xl font-semibold tracking-[-0.02em] ${
                  crmStats.followUpCount > 0 ? 'text-amber-700' : 'text-[#241208]'
                }`}
              >
                <RollingNumber value={crmStats.followUpCount} />
              </div>
              <span className="text-[11px] text-[#8E7765] block">
                {crmStats.followUpCount > 0
                  ? 'Vale mandar um oi no WhatsApp'
                  : 'Nenhum orçamento parado'}
              </span>
            </div>
          </div>

          {/* Filtros + Busca expansível */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="overflow-x-auto scrollbar-none pb-0.5">
              <SlidingTabs
                idPrefix="quotes-status-filter"
                variant="espresso"
                size="sm"
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { id: 'all', label: 'Todos' },
                  { id: 'draft', label: 'Rascunhos' },
                  { id: 'sent', label: 'Enviados' },
                  { id: 'approved', label: 'Aprovados' },
                  { id: 'closed', label: 'Perdidos / Vencidos' },
                ]}
              />
            </div>

            <div className="flex items-center justify-end">
              <motion.div
                layout
                transition={APPLE_SPRING}
                className={`relative flex items-center rounded-full bg-white border border-[#2E1609]/[0.1] overflow-hidden ${
                  searchExpanded || searchQuery ? 'w-full sm:w-64' : 'w-10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSearchExpanded((v) => !v)}
                  className="w-10 h-9 flex items-center justify-center text-[#7A6353] hover:text-[#241208] shrink-0 cursor-pointer"
                  aria-label="Buscar orçamento"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
                {(searchExpanded || searchQuery) && (
                  <input
                    type="text"
                    autoFocus
                    placeholder="Cliente, evento ou ORC..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onBlur={() => {
                      if (!searchQuery) setSearchExpanded(false);
                    }}
                    className="w-full pr-8 py-1.5 text-xs bg-transparent text-[#241208] placeholder:text-[#A38E7C] focus:outline-hidden"
                  />
                )}
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchExpanded(false);
                    }}
                    className="absolute right-2.5 text-[#9A8472] hover:text-[#241208] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </motion.div>
            </div>
          </div>

          {/* Lista de Propostas */}
          {filteredQuotes.length === 0 ? (
            <div className="p-10 sm:p-14 rounded-[26px] apple-card text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] flex items-center justify-center mx-auto">
                <FileText className="w-5 h-5" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h2 className="font-serif text-lg font-semibold text-[#241208]">
                  {quotes.length === 0
                    ? 'Nenhum orçamento criado ainda'
                    : 'Nenhuma proposta encontrada neste filtro'}
                </h2>
                <p className="text-xs text-[#7A6353] leading-relaxed">
                  {quotes.length === 0
                    ? 'Monte sua primeira proposta em segundos puxando seus sabores, bolos e condições padrão — e envie o link online ou PDF direto no WhatsApp.'
                    : 'Tente alterar o filtro de status ou limpar a busca.'}
                </p>
              </div>
              {quotes.length === 0 && (
                <button
                  type="button"
                  onClick={startNewQuote}
                  className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                  <span>Criar primeiro orçamento</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <AnimatePresence initial={false}>
                {filteredQuotes.map((q) => {
                  const expired = isQuoteExpired(q);
                  const displayStatus: QuoteStatus =
                    expired && q.status !== 'approved' && q.status !== 'declined'
                      ? 'expired'
                      : q.status;
                  const meta = STATUS_META[displayStatus];
                  const daysWaiting =
                    displayStatus === 'sent' ? daysSinceIsoDate(q.sentAt || q.createdAt) : 0;

                  return (
                    <motion.div
                      key={q.id}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
                      transition={{ duration: 0.2 }}
                      className="p-4 sm:p-5 rounded-[22px] apple-card space-y-3.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#8A5A2B] bg-[#FAF2E6] border border-[#EED9BD] px-2.5 py-0.5 rounded-full">
                              {q.quoteNumber}
                            </span>

                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.bg} ${meta.text} ${meta.border}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                              {meta.label}
                            </span>

                            {daysWaiting >= 3 && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-100/80 text-amber-900 border border-amber-200">
                                <AlertCircle className="w-3 h-3" />
                                Enviado há {daysWaiting} dias
                              </span>
                            )}

                            {q.convertedOrderNumber && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <CalendarCheck className="w-3 h-3" />
                                Na agenda: {q.convertedOrderNumber}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                            <h3 className="font-serif text-base sm:text-lg font-semibold text-[#241208]">
                              {q.customerName}
                            </h3>
                            {q.eventLabel && (
                              <span className="text-xs font-medium text-[#8A5A2B]">
                                · {q.eventLabel}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#7A6353]">
                            {q.eventDate && (
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Calendar className="w-3 h-3 text-[#C69255]" />
                                {formatDateBR(q.eventDate)}
                                {q.eventTime ? ` às ${q.eventTime}` : ''}
                              </span>
                            )}
                            {q.guestCount ? (
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Users className="w-3 h-3 text-[#C69255]" />
                                {q.guestCount} convidados
                              </span>
                            ) : null}
                            <span className="tabular-nums">
                              Válido até {formatDateBR(q.validUntil)}
                            </span>
                          </div>

                          <p className="text-xs text-[#5E4A3B] line-clamp-2 pt-0.5">
                            {q.items.map((it) => `${it.quantity} ${it.unitLabel} ${it.title}`).join(' · ')}
                          </p>
                        </div>

                        <div className="sm:text-right shrink-0 flex sm:flex-col items-baseline sm:items-end justify-between gap-1 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#2E1609]/[0.06]">
                          <div>
                            <span className="text-lg sm:text-xl font-bold text-[#241208] tabular-nums block">
                              {formatCurrency(q.totalAmount)}
                            </span>
                            {q.enableHalfDeposit && q.depositAmount > 0 && (
                              <span className="text-[11px] text-[#8A5A2B] tabular-nums block">
                                Sinal {q.depositPercent}%: {formatCurrency(q.depositAmount)}
                              </span>
                            )}
                          </div>

                          <AppleSelect
                            size="xs"
                            value={q.status}
                            ariaLabel="Alterar status do orçamento"
                            onChange={(val) => {
                              const next = val as QuoteStatus;
                              updateQuote(q.id, {
                                status: next,
                                sentAt: next === 'sent' ? q.sentAt || new Date().toISOString() : q.sentAt,
                                approvedAt:
                                  next === 'approved'
                                    ? q.approvedAt || new Date().toISOString()
                                    : q.approvedAt,
                              });
                            }}
                            options={[
                              { value: 'draft', label: 'Rascunho' },
                              { value: 'sent', label: 'Enviado' },
                              { value: 'approved', label: 'Aprovado' },
                              { value: 'declined', label: 'Recusado' },
                              { value: 'expired', label: 'Expirado' },
                            ]}
                          />
                        </div>
                      </div>

                      {/* Barra de Ações Rápidas */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#2E1609]/[0.06]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewQuote(q)}
                            className="px-3 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.09] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#9B6B36]" />
                            <span>Ver Proposta</span>
                          </button>

                          <button
                            type="button"
                            disabled={downloadingPdfId === q.id}
                            onClick={() => void handleDownloadPdf(q)}
                            className="px-3 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] disabled:opacity-60 border border-[#2E1609]/[0.09] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            {downloadingPdfId === q.id ? (
                              <RefreshCw className="w-3.5 h-3.5 text-[#9B6B36] animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5 text-[#9B6B36]" />
                            )}
                            <span>{downloadingPdfId === q.id ? 'Gerando...' : 'Baixar PDF'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={sendingWaId === q.id}
                            onClick={() => void handleSendWhatsAppApiForQuote(q)}
                            className="px-3 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            {sendingWaId === q.id ? (
                              <RefreshCw className="w-3.5 h-3.5 text-[#DDA96D] animate-spin" />
                            ) : (
                              <MessageCircle className="w-3.5 h-3.5 text-[#DDA96D]" />
                            )}
                            <span>{sendingWaId === q.id ? 'Enviando...' : 'Enviar WhatsApp'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleCopyQuoteLink(q)}
                            className="px-3 py-1.5 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-[#5E4A3B] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Link2 className="w-3.5 h-3.5 text-[#9B6B36]" />
                            <span>Link</span>
                          </button>

                          {!q.convertedOrderId && (
                            <button
                              type="button"
                              onClick={() => setConfirmConvert(q)}
                              className="px-3 py-1.5 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <CalendarCheck className="w-3.5 h-3.5" />
                              <span>Virar Encomenda</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const copy = duplicateQuote(q.id);
                              if (copy) {
                                showToast(`Cópia ${copy.quoteNumber} criada — pronta para editar!`);
                                startEditQuote(copy);
                              }
                            }}
                            title="Duplicar orçamento (ex: criar Opção 2)"
                            className="p-2 rounded-full text-[#7A6353] hover:text-[#241208] hover:bg-[#FAF7F2] cursor-pointer transition-colors"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditQuote(q)}
                            title="Editar orçamento"
                            className="p-2 rounded-full text-[#7A6353] hover:text-[#241208] hover:bg-[#FAF7F2] cursor-pointer transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(q)}
                            title="Excluir orçamento"
                            className="p-2 rounded-full text-[#7A6353] hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================
          ABA 2: MONTADOR DE PROPOSTA
         ======================================================================== */}
      {activeTab === 'builder' && (
        <div className="apple-panel-enter grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Coluna Esquerda: Formulário + Itens */}
          <div className="lg:col-span-7 space-y-5">
            {/* BLOCO 1: CLIENTE & EVENTO */}
            <section className="p-5 sm:p-6 rounded-[24px] apple-card space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-base sm:text-lg font-semibold text-[#241208]">
                  1. Cliente & Evento
                </h2>
                {editingQuoteId && (
                  <span className="text-[11px] font-semibold text-[#9B6B36] bg-[#FAF2E6] border border-[#EED9BD] px-2.5 py-0.5 rounded-full">
                    Editando{' '}
                    {quotes.find((q) => q.id === editingQuoteId)?.quoteNumber || 'proposta'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="relative space-y-1">
                  <label className="font-semibold text-[#5A4435] block">Nome do cliente *</label>
                  <input
                    type="text"
                    placeholder="Ex: Camila Oliveira"
                    value={customerName}
                    onFocus={() => setShowCustomerSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 180)}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      setShowCustomerSuggestions(true);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                  />
                  {showCustomerSuggestions && matchingCustomers.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-20 rounded-2xl bg-white border border-[#2E1609]/[0.12] shadow-lg overflow-hidden divide-y divide-[#2E1609]/[0.06]">
                      {matchingCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setCustomerName(c.name);
                            if (c.phone) setCustomerPhone(c.phone);
                            setShowCustomerSuggestions(false);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-[#FAF7F2] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="font-semibold text-[#241208] truncate">{c.name}</span>
                          <span className="text-[11px] text-[#7A6353] tabular-nums shrink-0">
                            {c.phone}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A4435] block">WhatsApp</label>
                  <input
                    type="tel"
                    placeholder="(44) 99999-9999"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A4435] block">Ocasião / Tema</label>
                  <input
                    type="text"
                    placeholder="Ex: Aniversário de 3 anos do Miguel"
                    value={eventLabel}
                    onChange={(e) => setEventLabel(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A4435] block">Tipo de evento</label>
                  <AppleSelect
                    value={eventType}
                    className="w-full"
                    onChange={(val) => {
                      const next = val as CustomerEventType;
                      const prevType = eventType;
                      setEventType(next);
                      const defaultWedPct = resolvedDefaults.weddingSurchargePercent;
                      if (next === 'wedding' && parsedSurchargePercent === 0 && defaultWedPct > 0) {
                        setSurchargePercentInput(String(defaultWedPct));
                        showToast(
                          `Acréscimo de casamento (+${defaultWedPct}%) ativado automaticamente — ajuste se quiser.`
                        );
                      } else if (
                        prevType === 'wedding' &&
                        next !== 'wedding' &&
                        parsedSurchargePercent === defaultWedPct
                      ) {
                        setSurchargePercentInput('');
                      }
                    }}
                    options={EVENT_TYPE_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                    }))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="font-semibold text-[#5A4435] block">Data do evento</label>
                    <input
                      type="date"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl apple-input"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-[#5A4435] block">Horário</label>
                    <input
                      type="time"
                      value={eventTime}
                      onChange={(e) => setEventTime(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl apple-input"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A4435] block">
                    Nº de convidados <span className="font-normal text-[#9A8472]">(opcional)</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Ex: 50"
                    value={guestCountInput}
                    onChange={(e) => setGuestCountInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input tabular-nums"
                  />
                </div>
              </div>

              {/* Sugestão automática para quantidade por convidados */}
              <AnimatedCollapse open={Boolean(partyRec)}>
                {partyRec && (
                  <div className="p-3.5 rounded-2xl bg-[#FAF2E6]/80 border border-[#EED9BD] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-[#5A3821] leading-snug">
                      <strong className="text-[#241208]">
                        Referência para {partyRec.guests} convidados:
                      </strong>{' '}
                      entre <strong>{partyRec.sweetsMin}</strong> e{' '}
                      <strong>{partyRec.sweetsAbundant} doces</strong> (ideal ~{partyRec.sweetsIdeal} un)
                      · bolo de <strong>~{partyRec.cakeKg.toLocaleString('pt-BR')} kg</strong>.
                    </div>
                  </div>
                )}
              </AnimatedCollapse>
            </section>

            {/* BLOCO 2: ITENS DA PROPOSTA */}
            <section className="p-5 sm:p-6 rounded-[24px] apple-card space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="font-serif text-base sm:text-lg font-semibold text-[#241208]">
                  2. Itens do Orçamento
                </h2>
                <SlidingTabs
                  idPrefix="quote-item-adder"
                  variant="light"
                  size="sm"
                  value={itemAdderTab}
                  onChange={setItemAdderTab}
                  options={[
                    { id: 'sweets', label: 'Doces', icon: Candy },
                    { id: 'cake', label: 'Bolo', icon: Cake },
                    { id: 'product', label: 'Cardápio', icon: ShoppingBag },
                    { id: 'custom', label: 'Livre', icon: Plus },
                  ]}
                />
              </div>

              {/* MODO A: DOCES DE FESTA */}
              {itemAdderTab === 'sweets' && (
                <div className="apple-panel-enter p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SlidingTabs
                      idPrefix="quote-sweet-line"
                      variant="espresso"
                      size="sm"
                      value={sweetLineFilter}
                      onChange={setSweetLineFilter}
                      options={[
                        { id: 'all', label: 'Todos' },
                        { id: 'traditional', label: 'Tradicional' },
                        { id: 'gourmet', label: 'Gourmet' },
                        { id: 'fine', label: 'Finos' },
                      ]}
                    />
                  </div>

                  <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
                    {sweetOptions.map((fl) => {
                      const qty = sweetDraftQtys[fl.id] || 0;
                      const unitPrice = getSweetUnitPrice(fl);
                      return (
                        <div
                          key={fl.id}
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                            qty > 0
                              ? 'bg-white border-[#C69255] shadow-2xs'
                              : 'bg-white/75 border-[#2E1609]/[0.08]'
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[#241208] block truncate">
                              {fl.name}
                            </span>
                            <span className="text-[10.5px] text-[#8A5A2B] tabular-nums">
                              {formatCurrency(unitPrice)}/un
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setSweetDraftQtys((prev) => ({
                                  ...prev,
                                  [fl.id]: Math.max(0, (prev[fl.id] || 0) - 25),
                                }))
                              }
                              className="w-6 h-6 rounded-lg bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-[#241208] font-bold cursor-pointer"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min="0"
                              step="5"
                              value={qty === 0 ? '' : qty}
                              placeholder="0"
                              onChange={(e) =>
                                setSweetDraftQtys((prev) => ({
                                  ...prev,
                                  [fl.id]: Math.max(0, parseInt(e.target.value, 10) || 0),
                                }))
                              }
                              className="w-12 py-1 text-center rounded-lg border border-[#2E1609]/[0.1] bg-white font-semibold text-[#241208] tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setSweetDraftQtys((prev) => ({
                                  ...prev,
                                  [fl.id]: (prev[fl.id] || 0) + 25,
                                }))
                              }
                              className="w-6 h-6 rounded-lg bg-[#241208] text-white font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2E1609]/[0.08]">
                    <div className="text-xs text-[#5E4A3B] tabular-nums">
                      <strong>{sweetSelectionSummary.totalUnits} un</strong> selecionadas ·{' '}
                      <strong className="text-[#241208]">
                        {formatCurrency(sweetSelectionSummary.total)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddSweetsItem}
                      disabled={sweetSelectionSummary.totalUnits <= 0}
                      className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                      <span>Adicionar doces à proposta</span>
                    </button>
                  </div>
                </div>
              )}

              {/* MODO B: BOLO SOB ENCOMENDA */}
              {itemAdderTab === 'cake' && (
                <div className="apple-panel-enter p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Tamanho / Peso</label>
                      <AppleSelect
                        size="sm"
                        value={cakeSizeId || cakeSizes[0]?.id || ''}
                        onChange={setCakeSizeId}
                        className="w-full"
                        options={cakeSizes.map((s) => ({
                          value: s.id,
                          label: `${s.name}${s.extraPrice > 0 ? ` (+${formatCurrency(s.extraPrice)})` : ''}`,
                        }))}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Massa</label>
                      <AppleSelect
                        size="sm"
                        value={cakeDoughId || cakeDoughs[0]?.id || ''}
                        onChange={setCakeDoughId}
                        className="w-full"
                        options={cakeDoughs.map((d) => ({
                          value: d.id,
                          label: `${d.name}${d.extraPrice > 0 ? ` (+${formatCurrency(d.extraPrice)})` : ''}`,
                        }))}
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <label className="font-semibold text-[#5A4435] block">
                        Recheios (selecione até 2)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {cakeFillings.map((f) => {
                          const active = cakeFillingIds.includes(f.id);
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => {
                                if (active) {
                                  setCakeFillingIds((prev) => prev.filter((id) => id !== f.id));
                                } else {
                                  setCakeFillingIds((prev) =>
                                    prev.length < 2 ? [...prev, f.id] : [prev[0], f.id]
                                  );
                                }
                              }}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#241208] text-white border-[#241208]'
                                  : 'bg-white text-[#5E4A3B] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                              }`}
                            >
                              {f.name}
                              {f.extraPrice > 0 ? ` (+${formatCurrency(f.extraPrice)})` : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Cobertura / Decoração</label>
                      <AppleSelect
                        size="sm"
                        value={cakeToppingId || cakeToppings[0]?.id || ''}
                        onChange={setCakeToppingId}
                        className="w-full"
                        options={cakeToppings.map((t) => ({
                          value: t.id,
                          label: `${t.name}${t.extraPrice > 0 ? ` (+${formatCurrency(t.extraPrice)})` : ''}`,
                        }))}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Frase / Tema (opcional)</label>
                      <input
                        type="text"
                        placeholder="Ex: Tema Safari · Parabéns Miguel"
                        value={cakeMessage}
                        onChange={(e) => setCakeMessage(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input"
                      />
                    </div>
                  </div>

                  {cakeExtras.length > 0 && (
                    <div className="space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Adicionais</label>
                      <div className="flex flex-wrap gap-1.5">
                        {cakeExtras.map((ex) => {
                          const active = cakeExtraIds.includes(ex.id);
                          return (
                            <button
                              key={ex.id}
                              type="button"
                              onClick={() =>
                                setCakeExtraIds((prev) =>
                                  active ? prev.filter((id) => id !== ex.id) : [...prev, ex.id]
                                )
                              }
                              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#241208] text-white border-[#241208]'
                                  : 'bg-white text-[#5E4A3B] border-[#2E1609]/[0.1]'
                              }`}
                            >
                              {ex.name}
                              {ex.extraPrice > 0 ? ` (+${formatCurrency(ex.extraPrice)})` : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2E1609]/[0.08]">
                    <span className="font-bold text-[#241208] tabular-nums">
                      Valor do bolo: {formatCurrency(cakeDraftPrice)}
                    </span>
                    <button
                      type="button"
                      onClick={handleAddCakeItem}
                      className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                      <span>Adicionar bolo</span>
                    </button>
                  </div>
                </div>
              )}

              {/* MODO C: ITEM DO CARDÁPIO */}
              {itemAdderTab === 'product' && (
                <div className="apple-panel-enter p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-6 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Produto</label>
                      <AppleSelect
                        size="sm"
                        searchable
                        value={selectedProductId}
                        placeholder="Selecione um produto..."
                        className="w-full"
                        onChange={(val) => {
                          setSelectedProductId(val);
                          const p = products.find((x) => x.id === val);
                          if (p) setSelectedProductPrice(String(p.price));
                        }}
                        options={products.map((p) => ({
                          value: p.id,
                          label: p.name,
                          hint: formatCurrency(p.price),
                        }))}
                      />
                    </div>
                    <div className="sm:col-span-3 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Qtd.</label>
                      <input
                        type="number"
                        min="1"
                        value={selectedProductQty}
                        onChange={(e) => setSelectedProductQty(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-3 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Valor unit. (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={selectedProductPrice}
                        onChange={(e) => setSelectedProductPrice(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAddProductItem}
                      className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                      <span>Adicionar do cardápio</span>
                    </button>
                  </div>
                </div>
              )}

              {/* MODO D: ITEM PERSONALIZADO LIVRE */}
              {itemAdderTab === 'custom' && (
                <div className="apple-panel-enter p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-6 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Nome do item *</label>
                      <input
                        type="text"
                        placeholder="Ex: Topo de bolo acrílico personalizado"
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Qtd.</label>
                      <input
                        type="number"
                        step="any"
                        min="0.1"
                        value={customQty}
                        onChange={(e) => setCustomQty(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl apple-input tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Unid.</label>
                      <input
                        type="text"
                        value={customUnit}
                        onChange={(e) => setCustomUnit(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl apple-input"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Unit. (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0,00"
                        value={customPrice}
                        onChange={(e) => setCustomPrice(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl apple-input tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-12 space-y-1">
                      <label className="font-semibold text-[#5A4435] block">
                        Detalhes explicativos (opcional)
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Embalagem para presente com laço de cetim dourado"
                        value={customDesc}
                        onChange={(e) => setCustomDesc(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAddCustomItem}
                      className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
                      <span>Adicionar item livre</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Lista dos itens já incluídos na proposta */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8E7765]">
                  <span>Itens incluídos ({items.length})</span>
                  <span>Subtotal: {formatCurrency(liveTotals.subtotal)}</span>
                </div>

                {items.length === 0 ? (
                  <div className="p-5 rounded-2xl border border-dashed border-[#D9C7B4] bg-[#FAF7F2]/60 text-center text-xs text-[#8E7765]">
                    Use as abas acima para adicionar doces, bolos ou itens à proposta.
                  </div>
                ) : (
                  <AnimatePresence initial={false}>
                    {items.map((it) => (
                      <motion.div
                        key={it.id}
                        layout
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{
                          opacity: 0,
                          height: 0,
                          marginTop: 0,
                          paddingTop: 0,
                          paddingBottom: 0,
                          overflow: 'hidden',
                        }}
                        transition={{ duration: 0.2 }}
                        className="p-3.5 rounded-2xl bg-white border border-[#2E1609]/[0.08] flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="font-semibold text-[#241208]">{it.title}</div>
                          {it.description && (
                            <p className="text-[11px] text-[#7A6353]">{it.description}</p>
                          )}
                          {it.customDetails?.selectedFlavors?.length ? (
                            <p className="text-[11px] text-[#7A6353]">
                              {it.customDetails.selectedFlavors.join(' · ')}
                            </p>
                          ) : null}
                          {it.customDetails?.dough && (
                            <p className="text-[11px] text-[#7A6353]">
                              Massa: {it.customDetails.dough}
                              {it.customDetails.fillings?.length
                                ? ` · Recheio: ${it.customDetails.fillings.join(' + ')}`
                                : ''}
                              {it.customDetails.topping ? ` · ${it.customDetails.topping}` : ''}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-bold text-[#241208] tabular-nums">
                            {formatCurrency(it.totalPrice)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(it.id)}
                            className="p-1.5 rounded-full text-[#9A8472] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label="Remover item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                )}
              </div>
            </section>

            {/* BLOCO 3: CONDIÇÕES, DESCONTO, ENTREGA & TEXTOS */}
            <section className="p-5 sm:p-6 rounded-[24px] apple-card space-y-4 text-xs">
              <h2 className="font-serif text-base sm:text-lg font-semibold text-[#241208]">
                3. Condições, Desconto & Explicações
              </h2>

              {/* Acréscimo de Casamento / Produção Intensiva (%) */}
              <div
                className={`p-3.5 rounded-2xl border space-y-3 transition-colors ${
                  eventType === 'wedding' || parsedSurchargePercent > 0
                    ? 'bg-[#FAF2E6]/80 border-[#E3C9A8]'
                    : 'bg-[#FAF7F2] border-[#2E1609]/[0.07]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#241208] block">
                      Acréscimo de Casamento / Produção Especial (%)
                    </span>
                    <span className="text-[10.5px] text-[#7A6353]">
                      Compensa produção noturna, acabamento fino e maior volume de doces.
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {[0, 15, 20, 25, 30].map((pct) => {
                      const active = parsedSurchargePercent === pct;
                      return (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setSurchargePercentInput(pct === 0 ? '' : String(pct))}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors tabular-nums ${
                            active
                              ? 'bg-[#241208] text-white border-[#241208]'
                              : 'bg-white text-[#5E4A3B] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                          }`}
                        >
                          {pct === 0 ? 'Sem' : `+${pct}%`}
                        </button>
                      );
                    })}
                    <div className="relative w-16">
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="200"
                        placeholder="0"
                        value={surchargePercentInput}
                        onChange={(e) => setSurchargePercentInput(e.target.value)}
                        className="w-full pl-2.5 pr-5 py-1 rounded-full apple-input text-right font-semibold tabular-nums"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-[#8E7765]">
                        %
                      </span>
                    </div>
                  </div>
                </div>

                <AnimatedCollapse open={parsedSurchargePercent > 0}>
                  <div className="space-y-2.5 pt-2.5 border-t border-[#2E1609]/[0.08]">
                    <div
                      onClick={() => setSurchargeEmbeddedInItems((v) => !v)}
                      className="flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <span className="font-semibold text-[#241208] block">
                          Embutir discretamente no valor dos itens (recomendado)
                        </span>
                        <span className="text-[10.5px] text-[#7A6353]">
                          {surchargeEmbeddedInItems
                            ? `A cliente vê os preços já ajustados (+${formatCurrency(liveTotals.surchargeAmount)} diluído), sem linha de taxa extra.`
                            : `Exibe uma linha separada "Produção especial: +${formatCurrency(liveTotals.surchargeAmount)}" na proposta.`}
                        </span>
                      </div>
                      <ElasticSwitch
                        checked={surchargeEmbeddedInItems}
                        onChange={setSurchargeEmbeddedInItems}
                        ariaLabel="Embutir acréscimo no valor dos itens"
                      />
                    </div>

                    <div
                      onClick={() => setShowPremiumPackageNote((v) => !v)}
                      className="pt-2.5 border-t border-[#2E1609]/[0.07] flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <span className="font-semibold text-[#241208] block">
                          Exibir explicação &ldquo;Pacote Premium — Eventos Especiais&rdquo;
                        </span>
                        <span className="text-[10.5px] text-[#7A6353]">
                          Justifica o valor diferenciado com elegância (acabamento, padronização e dedicação extra).
                        </span>
                      </div>
                      <ElasticSwitch
                        checked={showPremiumPackageNote}
                        onChange={setShowPremiumPackageNote}
                        ariaLabel="Exibir nota de Pacote Premium na proposta"
                      />
                    </div>
                  </div>
                </AnimatedCollapse>
              </div>

              {/* Forminhas Especiais (Acetato ou Florais / Pétalas — cliente fornece) */}
              <div
                className={`p-3.5 rounded-2xl border space-y-2.5 transition-colors ${
                  specialWrapperOption !== 'none'
                    ? 'bg-[#FAF2E6]/80 border-[#E3C9A8]'
                    : 'bg-[#FAF7F2] border-[#2E1609]/[0.07]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#241208] block">
                      Forminhas Especiais (Acetato ou Florais / Pétalas)
                    </span>
                    <span className="text-[10.5px] text-[#7A6353]">
                      O cliente fornece as forminhas · acréscimo de{' '}
                      <strong>{formatCurrency(specialWrapperFeePerHundred)}</strong> a cada 100 doces.
                      O aviso já sai em todos os orçamentos e o cliente também pode marcar online.
                    </span>
                  </div>
                  {liveTotals.specialWrapperAmount > 0 && (
                    <span className="text-xs font-bold text-[#8A5A2B] tabular-nums shrink-0">
                      + {formatCurrency(liveTotals.specialWrapperAmount)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'none', label: 'Tradicional (inclusa)' },
                      { id: 'acetate', label: `Acetato (+${formatCurrency(specialWrapperFeePerHundred)}/cento)` },
                      { id: 'floral', label: `Florais / Pétalas (+${formatCurrency(specialWrapperFeePerHundred)}/cento)` },
                    ] as const
                  ).map((opt) => {
                    const active = specialWrapperOption === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSpecialWrapperOption(opt.id)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#241208] text-white border-[#241208]'
                            : 'bg-white text-[#5E4A3B] border-[#2E1609]/[0.1] hover:border-[#C69255]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  {liveTotals.specialWrapperSweetUnits > 0 && (
                    <span className="text-[10.5px] text-[#8E7765] ml-auto tabular-nums">
                      Base: {liveTotals.specialWrapperSweetUnits} doces
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-[#5A4435] block">Desconto</label>
                  <div className="flex gap-1.5">
                    <AppleSelect
                      size="sm"
                      value={discountType}
                      onChange={(val) => setDiscountType(val as 'fixed' | 'percent')}
                      className="w-20"
                      options={[
                        { value: 'fixed', label: 'R$' },
                        { value: 'percent', label: '%' },
                      ]}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0"
                      value={discountValueInput}
                      onChange={(e) => setDiscountValueInput(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl apple-input tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A4435] block">Recebimento</label>
                  <AppleSelect
                    size="sm"
                    value={deliveryType}
                    onChange={(val) => setDeliveryType(val as 'pickup' | 'delivery')}
                    className="w-full"
                    options={[
                      { value: 'pickup', label: 'Retirada no ateliê' },
                      { value: 'delivery', label: 'Entrega' },
                    ]}
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A4435] block">Validade (dias)</label>
                  <input
                    type="number"
                    min="1"
                    max="90"
                    value={validityDays}
                    onChange={(e) => setValidityDays(Math.max(1, parseInt(e.target.value, 10) || 7))}
                    className="w-full px-3 py-2 rounded-xl apple-input tabular-nums"
                  />
                </div>
              </div>

              <AnimatedCollapse open={deliveryType === 'delivery'}>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="font-semibold text-[#5A4435] block">Endereço da entrega</label>
                    <input
                      type="text"
                      placeholder="Rua, número, bairro ou salão de festas"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl apple-input"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-[#5A4435] block">Taxa de entrega (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={deliveryFeeInput}
                      onChange={(e) => setDeliveryFeeInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl apple-input tabular-nums"
                    />
                  </div>
                </div>
              </AnimatedCollapse>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div
                  onClick={() => setEnableHalfDeposit((v) => !v)}
                  className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <span className="font-semibold text-[#241208] block">
                      Sinal ({depositPercent}%) + Restante
                    </span>
                    <span className="text-[10.5px] text-[#7A6353]">
                      Mostra a divisão para travar a data
                    </span>
                  </div>
                  <ElasticSwitch
                    checked={enableHalfDeposit}
                    onChange={setEnableHalfDeposit}
                    ariaLabel="Ativar sinal de 50%"
                  />
                </div>

                <div
                  onClick={() => setShowCardOption((v) => !v)}
                  className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <span className="font-semibold text-[#241208] block">
                      Exibir opção de Cartão
                    </span>
                    <span className="text-[10.5px] text-[#7A6353]">
                      Compara Pix sem taxa vs Cartão
                    </span>
                  </div>
                  <ElasticSwitch
                    checked={showCardOption}
                    onChange={setShowCardOption}
                    ariaLabel="Exibir opção de cartão"
                  />
                </div>
              </div>

              {/* Personalizar textos deste orçamento (recolhido por padrão) */}
              <div className="border-t border-[#2E1609]/[0.07] pt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowTermsEditor((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-semibold text-[#6E491F] hover:text-[#241208] cursor-pointer"
                >
                  <span>Personalizar textos explicativos só para este orçamento</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      showTermsEditor ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <AnimatedCollapse open={showTermsEditor}>
                  <div className="space-y-3 pt-2">
                    <div className="space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Apresentação</label>
                      <textarea
                        rows={2}
                        value={introMessage}
                        onChange={(e) => setIntroMessage(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="font-semibold text-[#5A4435] block">Sinal para Reserva</label>
                        <textarea
                          rows={3}
                          value={reservationTerms}
                          onChange={(e) => setReservationTerms(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl apple-input"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-semibold text-[#5A4435] block">Condições de Pagamento</label>
                        <textarea
                          rows={3}
                          value={paymentTerms}
                          onChange={(e) => setPaymentTerms(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl apple-input"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-semibold text-[#5A4435] block">
                          Retirada e Cuidados
                        </label>
                        <textarea
                          rows={3}
                          value={pickupCareTerms}
                          onChange={(e) => setPickupCareTerms(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl apple-input"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-semibold text-[#5A4435] block">
                          Alterações e Cancelamentos
                        </label>
                        <textarea
                          rows={3}
                          value={cancellationTerms}
                          onChange={(e) => setCancellationTerms(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl apple-input"
                        />
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <label className="font-semibold text-[#5A4435] block">
                          Forminhas Especiais (exibido em todos os orçamentos)
                        </label>
                        <textarea
                          rows={2}
                          value={specialWrappersTerms}
                          onChange={(e) => setSpecialWrappersTerms(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl apple-input"
                        />
                      </div>
                      {parsedSurchargePercent > 0 && showPremiumPackageNote && (
                        <div className="sm:col-span-2 space-y-1">
                          <label className="font-semibold text-[#5A4435] block">
                            Pacote Premium — Eventos Especiais (use {'{percent}'} para o % automático)
                          </label>
                          <textarea
                            rows={3}
                            value={premiumPackageNote}
                            onChange={(e) => setPremiumPackageNote(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl apple-input"
                          />
                        </div>
                      )}
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-[#5A4435] block">Mensagem de rodapé</label>
                      <textarea
                        rows={2}
                        value={footerNote}
                        onChange={(e) => setFooterNote(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input"
                      />
                    </div>
                  </div>
                </AnimatedCollapse>
              </div>

              <div className="space-y-1 pt-1">
                <label className="font-semibold text-[#5A4435] block">
                  Anotações internas{' '}
                  <span className="font-normal text-[#9A8472]">(só aparece no painel Admin)</span>
                </label>
                <input
                  type="text"
                  placeholder="Ex: Cliente pediu orçamento por indicação da Vanessa..."
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl apple-input"
                />
              </div>
            </section>
          </div>

          {/* Coluna Direita (Sticky): Resumo + Raio-X Interno + Ações */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
            <div className="p-5 sm:p-6 rounded-[24px] bg-[#241208] text-white shadow-[0_20px_50px_-20px_rgba(36,18,8,0.55)] space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#DDA96D] block">
                    Resumo da Proposta
                  </span>
                  <h3 className="font-serif text-lg font-semibold mt-0.5 truncate">
                    {customerName.trim() || 'Novo orçamento'}
                  </h3>
                </div>
                <span className="text-[11px] text-[#D8C4B2] tabular-nums shrink-0">
                  {items.length} {items.length === 1 ? 'item' : 'itens'}
                </span>
              </div>

              <div className="space-y-1.5 text-xs text-[#E6D3BF] border-t border-white/10 pt-3">
                <div className="flex justify-between">
                  <span>{liveTotals.surchargeAmount > 0 ? 'Base dos itens' : 'Subtotal'}</span>
                  <span className="tabular-nums font-medium">
                    <RollingCurrency value={liveTotals.baseSubtotal} />
                  </span>
                </div>
                {liveTotals.surchargeAmount > 0 && (
                  <div className="flex justify-between text-[#DDA96D]">
                    <span>
                      Acréscimo {eventType === 'wedding' ? 'Casamento' : 'Especial'} (+{liveTotals.surchargePercent}%)
                    </span>
                    <span className="tabular-nums font-semibold">
                      + <RollingCurrency value={liveTotals.surchargeAmount} />
                    </span>
                  </div>
                )}
                {specialWrapperOption !== 'none' && liveTotals.specialWrapperAmount > 0 && (
                  <div className="flex justify-between text-[#DDA96D]">
                    <span className="truncate pr-2">
                      {getSpecialWrapperLabel(specialWrapperOption)}
                    </span>
                    <span className="tabular-nums font-semibold shrink-0">
                      + <RollingCurrency value={liveTotals.specialWrapperAmount} />
                    </span>
                  </div>
                )}
                {liveTotals.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-300">
                    <span>Desconto</span>
                    <span className="tabular-nums font-semibold">
                      - <RollingCurrency value={liveTotals.discountAmount} />
                    </span>
                  </div>
                )}
                {liveTotals.deliveryFee > 0 && (
                  <div className="flex justify-between">
                    <span>Entrega</span>
                    <span className="tabular-nums font-medium">
                      <RollingCurrency value={liveTotals.deliveryFee} />
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-white/10 flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-[#D8C4B2]">Total da Proposta</span>
                <span className="font-serif text-3xl font-semibold text-white">
                  <RollingCurrency value={liveTotals.totalAmount} />
                </span>
              </div>

              {enableHalfDeposit && liveTotals.totalAmount > 0 && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="p-2.5 rounded-xl bg-white/[0.08] border border-white/10">
                    <span className="text-[10px] text-[#DDA96D] font-semibold block">
                      Sinal ({liveTotals.depositPercent}%)
                    </span>
                    <span className="text-sm font-bold text-white tabular-nums">
                      <RollingCurrency value={liveTotals.depositAmount} />
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/10">
                    <span className="text-[10px] text-[#D8C4B2] block">Na véspera</span>
                    <span className="text-sm font-bold text-white/90 tabular-nums">
                      <RollingCurrency value={liveTotals.remainingAmount} />
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  disabled={Boolean(sendingWaId)}
                  onClick={() => {
                    const saved = persistBuilderQuote();
                    if (saved) void handleSendWhatsAppApiForQuote(saved);
                  }}
                  className="w-full py-3 px-4 rounded-full bg-[#C69255] hover:bg-[#D4A163] disabled:opacity-60 text-[#1A0D06] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {sendingWaId ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{sendingWaId ? 'Enviando pelo WhatsApp...' : 'Salvar e Enviar no WhatsApp'}</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const saved = persistBuilderQuote();
                      if (saved) setPreviewQuote(saved);
                    }}
                    className="py-2.5 px-3 rounded-full bg-white/10 hover:bg-white/16 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#DDA96D]" />
                    <span>Salvar e Ver PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const saved = persistBuilderQuote();
                      if (saved) setActiveTab('list');
                    }}
                    className="py-2.5 px-3 rounded-full bg-white/10 hover:bg-white/16 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Save className="w-3.5 h-3.5 text-[#DDA96D]" />
                    <span>Salvar Rascunho</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Raio-X Privado de Lucro (só Admin vê) */}
            <div className="p-4 sm:p-5 rounded-[22px] apple-card space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#241208] inline-flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-[#9B6B36]" />
                  <span>Margem estimada (interno)</span>
                </span>
                <span className="text-[10px] font-medium text-[#8E7765] px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
                  Oculto pro cliente
                </span>
              </div>

              {internalCostEstimate.matchedItemsCount > 0 ? (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="p-2.5 rounded-xl bg-[#FAF7F2]">
                    <span className="text-[10px] text-[#7A6353] block">Custo est.</span>
                    <span className="font-bold text-[#241208] tabular-nums">
                      {formatCurrency(internalCostEstimate.estimatedCost)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50/70">
                    <span className="text-[10px] text-emerald-800 block">Lucro bruto</span>
                    <span className="font-bold text-emerald-800 tabular-nums">
                      {formatCurrency(estimatedProfit)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAF2E6]">
                    <span className="text-[10px] text-[#8A5A2B] block">Margem</span>
                    <span className="font-bold text-[#241208] tabular-nums">
                      {estimatedMarginPct !== null ? `${estimatedMarginPct.toFixed(0)}%` : '—'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[#7A6353] leading-relaxed">
                  Adicione itens com ficha técnica cadastrada para estimar custo e lucro em tempo real antes de dar desconto.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          ABA 3: TEXTOS EXPLICATIVOS PADRÃO (EDITÁVEIS)
         ======================================================================== */}
      {activeTab === 'defaults' && (
        <form
          onSubmit={handleSaveDefaults}
          className="apple-panel-enter p-5 sm:p-7 rounded-[26px] apple-card space-y-5 text-xs max-w-4xl"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2E1609]/[0.07] pb-4">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#241208]">
                Textos Padrão dos Orçamentos
              </h2>
              <p className="text-xs text-[#7A6353] mt-0.5">
                Esses textos vêm preenchidos automaticamente em cada novo orçamento (e podem ser ajustados individualmente quando precisar).
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3.5 py-2 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-[#5E4A3B] font-medium inline-flex items-center gap-1.5 self-start cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar padrão</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="font-semibold text-[#241208] block">
                Validade padrão da proposta (dias)
              </label>
              <input
                type="number"
                min="1"
                max="90"
                value={defaultsDraft.defaultValidityDays}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({
                    ...prev,
                    defaultValidityDays: Math.max(1, parseInt(e.target.value, 10) || 7),
                  }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-[#241208] block">
                Acréscimo padrão para Casamentos (%)
              </label>
              <input
                type="number"
                min="0"
                max="200"
                step="1"
                value={defaultsDraft.weddingSurchargePercent}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({
                    ...prev,
                    weddingSurchargePercent: Math.max(0, Math.min(200, parseFloat(e.target.value) || 0)),
                  }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input tabular-nums"
              />
              <span className="text-[10.5px] text-[#8E7765] block">
                Sugerido automaticamente ao escolher &ldquo;Casamento / Bodas&rdquo;.
              </span>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-[#241208] block">
                Forminhas especiais (R$ por cento)
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={
                  defaultsDraft.specialWrapperFeePerHundred ??
                  DEFAULT_SPECIAL_WRAPPER_FEE_PER_HUNDRED
                }
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({
                    ...prev,
                    specialWrapperFeePerHundred: Math.max(0, parseFloat(e.target.value) || 0),
                  }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input tabular-nums"
              />
              <span className="text-[10.5px] text-[#8E7765] block">
                Valor por 100 doces para acetato ou florais/pétalas fornecidas pelo cliente.
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-[#241208] block">
              Mensagem de Apresentação (topo da proposta)
            </label>
            <textarea
              rows={2}
              value={defaultsDraft.introMessage}
              onChange={(e) =>
                setDefaultsDraft((prev) => ({ ...prev, introMessage: e.target.value }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl apple-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="font-semibold text-[#241208] block">
                Sinal para Reserva
              </label>
              <textarea
                rows={4}
                value={defaultsDraft.reservationTerms}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({ ...prev, reservationTerms: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-[#241208] block">
                Condições de Pagamento
              </label>
              <textarea
                rows={4}
                value={defaultsDraft.paymentTerms}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({ ...prev, paymentTerms: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-[#241208] block">
                Retirada e Cuidados
              </label>
              <textarea
                rows={4}
                value={defaultsDraft.pickupCareTerms}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({ ...prev, pickupCareTerms: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-[#241208] block">
                Alterações e Cancelamentos
              </label>
              <textarea
                rows={4}
                value={defaultsDraft.cancellationTerms}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({ ...prev, cancellationTerms: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="font-semibold text-[#241208] block">
                Forminhas Especiais (aparece em todos os orçamentos)
              </label>
              <textarea
                rows={2}
                value={defaultsDraft.specialWrappersTerms ?? DEFAULT_SPECIAL_WRAPPERS_TERMS}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({ ...prev, specialWrappersTerms: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input"
              />
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="font-semibold text-[#241208] block">
                Pacote Premium — Eventos Especiais (aparece quando há acréscimo de casamento / evento especial)
              </label>
              <textarea
                rows={3}
                value={defaultsDraft.premiumPackageNote ?? DEFAULT_PREMIUM_PACKAGE_NOTE}
                onChange={(e) =>
                  setDefaultsDraft((prev) => ({ ...prev, premiumPackageNote: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl apple-input"
              />
              <span className="text-[10.5px] text-[#8E7765] block">
                Dica: mantenha <code>{'{percent}'}</code> no texto para preencher automaticamente o percentual do orçamento (ex: 30%).
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-[#241208] block">Mensagem final / Rodapé</label>
            <textarea
              rows={2}
              value={defaultsDraft.footerNote}
              onChange={(e) =>
                setDefaultsDraft((prev) => ({ ...prev, footerNote: e.target.value }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl apple-input"
            />
          </div>

          <div className="flex justify-end pt-2 border-t border-[#2E1609]/[0.07]">
            <button
              type="submit"
              className="px-6 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-semibold inline-flex items-center gap-2 shadow-[0_4px_14px_rgba(36,18,8,0.25)] cursor-pointer"
            >
              <Check className="w-4 h-4 text-[#DDA96D]" />
              <span>Salvar textos padrão</span>
            </button>
          </div>
        </form>
      )}

      {/* ========================================================================
          MODAL DE PRÉ-VISUALIZAÇÃO DA PROPOSTA (PDF + LINK + WHATSAPP)
         ======================================================================== */}
      <AnimatePresence>
        {previewQuote && (
          <motion.div
            key="quote-preview-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
            onClick={() => setPreviewQuote(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={APPLE_SPRING}
              className="w-full max-w-4xl max-h-[92vh] bg-[#F6F1EA] rounded-[28px] shadow-2xl overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Barra superior de ações */}
              <div className="px-4 sm:px-6 py-3.5 bg-white border-b border-[#2E1609]/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-xs font-bold text-[#8A5A2B]">
                    {previewQuote.quoteNumber}
                  </span>
                  <span className="text-xs text-[#7A6353] truncate">
                    · {previewQuote.customerName}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={downloadingPdfId === previewQuote.id}
                    onClick={() => void handleDownloadPdf(previewQuote)}
                    className="px-3.5 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] disabled:opacity-60 border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {downloadingPdfId === previewQuote.id ? (
                      <RefreshCw className="w-3.5 h-3.5 text-[#9B6B36] animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-[#9B6B36]" />
                    )}
                    <span>{downloadingPdfId === previewQuote.id ? 'Gerando...' : 'Baixar PDF'}</span>
                  </button>

                  <a
                    href={`/orcamento/${previewQuote.publicToken}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#9B6B36]" />
                    <span>Abrir Link</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyQuoteLink(previewQuote)}
                    className="px-3.5 py-1.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5 text-[#9B6B36]" />
                    <span>Copiar Link</span>
                  </button>

                  <button
                    type="button"
                    disabled={sendingWaId === previewQuote.id}
                    onClick={() => void handleSendWhatsAppApiForQuote(previewQuote)}
                    className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {sendingWaId === previewQuote.id ? (
                      <RefreshCw className="w-3.5 h-3.5 text-[#DDA96D] animate-spin" />
                    ) : (
                      <MessageCircle className="w-3.5 h-3.5 text-[#DDA96D]" />
                    )}
                    <span>{sendingWaId === previewQuote.id ? 'Enviando...' : 'Enviar WhatsApp'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewQuote(null)}
                    className="w-8 h-8 rounded-full hover:bg-[#F3EDE4] text-[#7A6353] flex items-center justify-center cursor-pointer"
                    aria-label="Fechar pré-visualização"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Documento editorial com scroll */}
              <div className="p-4 sm:p-6 overflow-y-auto flex-1">
                <QuoteProposalDocument quote={previewQuote} store={storeBrand} compact />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Diálogo: Converter em Encomenda */}
      <ConfirmDialog
        open={Boolean(confirmConvert)}
        variant="primary"
        title={`Transformar ${confirmConvert?.quoteNumber} em encomenda?`}
        description={`A encomenda de ${confirmConvert?.customerName} (${formatCurrency(
          confirmConvert?.totalAmount || 0
        )}) será lançada automaticamente no Calendário de Encomendas com todos os itens e condição de sinal.`}
        confirmLabel="Criar Encomenda na Agenda"
        onConfirm={() => {
          if (confirmConvert) {
            const ord = convertQuoteToOrder(confirmConvert.id);
            if (ord) {
              showToast(`Encomenda ${ord.orderNumber} criada na agenda com sucesso!`);
            }
          }
          setConfirmConvert(null);
        }}
        onCancel={() => setConfirmConvert(null)}
      />

      {/* Diálogo: Excluir Orçamento */}
      <ConfirmDialog
        open={Boolean(confirmDelete)}
        variant="danger"
        title={`Excluir orçamento ${confirmDelete?.quoteNumber}?`}
        description="Esta ação remove a proposta do CRM e desativa o link online compartilhado com o cliente."
        confirmLabel="Excluir orçamento"
        onConfirm={() => {
          if (confirmDelete) {
            deleteQuote(confirmDelete.id);
            if (editingQuoteId === confirmDelete.id) {
              setEditingQuoteId(null);
            }
            showToast(`Orçamento ${confirmDelete.quoteNumber} excluído.`);
          }
          setConfirmDelete(null);
        }}
        onCancel={() => setConfirmDelete(null)}
      />

      {/* Toast com checkmark desenhado */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="quotes-toast"
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={APPLE_SPRING}
            className="apple-toast fixed inset-x-3 bottom-24 sm:inset-x-auto sm:right-6 md:bottom-6 z-50 sm:max-w-sm px-4 py-3 rounded-2xl text-[#FAF7F2] text-xs font-medium flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AnimatedCheckmark size={18} className="text-[#DDA96D]" />
              <span className="leading-snug">{toast}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
