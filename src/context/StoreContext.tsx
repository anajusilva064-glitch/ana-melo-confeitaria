'use client';

import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import {
  Category,
  Product,
  CustomOrderOption,
  Ingredient,
  Recipe,
  Order,
  OrderItem,
  OrderStatus,
  PaymentStatus,
  FinancialTransaction,
  StoreSettings,
  BlockedDate,
  PartnerCalendarEvent,
  ProductionTask,
} from '@/types';
import { getLocalDateString, isNonOrderCalendarEvent } from '@/lib/utils';
import { getAdminAuthHeaders } from '@/lib/auth-headers';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  fetchOrdersFromSupabase,
  upsertOrderInSupabase,
  deleteOrderFromSupabase,
} from '@/lib/orders-db';
import {
  CloudSyncState,
  PartnerOrderOverride,
  PartnerOverridesPayload,
  PublicStoreSettings,
  StoreStateKey,
  buildPublicSettings,
  extractPartnerOverride,
  fetchStoreStateByScope,
  upsertStoreStateBatch,
} from '@/lib/store-state-db';
import {
  initialCategories,
  initialProducts,
  initialCustomOptions,
  initialIngredients,
  initialOrders,
  initialTransactions,
  initialSettings,
  initialProductionTasks,
} from '@/lib/mock-data';

function applyPartnerOverrideToOrder(order: Order, override?: PartnerOrderOverride): Order {
  if (!override) return order;
  if (override.editedManually && override.manualOrder) {
    return {
      ...order,
      ...override.manualOrder,
      paymentStatus: override.paymentConfirmedByUser
        ? override.paymentStatus ?? override.manualOrder.paymentStatus
        : 'pending',
    };
  }
  return {
    ...order,
    orderStatus: override.orderStatus ?? order.orderStatus,
    paymentScheme: override.paymentScheme ?? order.paymentScheme,
    depositAmount: override.depositAmount ?? order.depositAmount,
    remainingAmount: override.remainingAmount ?? order.remainingAmount,
    depositPaid: override.depositPaid ?? order.depositPaid,
    remainingPaid: override.remainingPaid ?? order.remainingPaid,
    paymentStatus: override.paymentConfirmedByUser ? override.paymentStatus ?? order.paymentStatus : 'pending',
    paymentConfirmedByUser: override.paymentConfirmedByUser ?? order.paymentConfirmedByUser,
    paidAt: override.paidAt ?? order.paidAt,
  };
}

function isPartnerOrderModified(order: Order): boolean {
  return Boolean(
    order.editedManually ||
      order.paymentConfirmedByUser ||
      order.orderStatus !== 'received' ||
      order.depositPaid ||
      order.remainingPaid
  );
}

function collectPartnerOverrides(
  ordersList: Order[],
  existingOverrides: Record<string, PartnerOrderOverride>,
  deletedIds: string[]
): PartnerOverridesPayload {
  const nextOverrides: Record<string, PartnerOrderOverride> = { ...existingOverrides };
  for (const ord of ordersList) {
    if (ord.source !== 'partner_excel') continue;
    if (isPartnerOrderModified(ord)) {
      nextOverrides[ord.id] = extractPartnerOverride(ord);
    } else if (nextOverrides[ord.id]) {
      // Se voltou ao estado padrão (ex: desfez acerto), persiste o estado resetado
      nextOverrides[ord.id] = extractPartnerOverride(ord);
    }
  }
  return {
    overrides: nextOverrides,
    deletedOrderIds: Array.from(new Set(deletedIds)),
  };
}

function safeJsonDiff(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) !== JSON.stringify(b);
  } catch {
    return true;
  }
}

type StoreContextType = {
  // Dados do Cardápio & Loja
  settings: StoreSettings;
  updateSettings: (newSettings: Partial<StoreSettings>) => void;
  categories: Category[];
  addCategory: (category: Omit<Category, 'id'>) => void;
  updateCategory: (id: string, updates: Partial<Category>) => void;
  deleteCategory: (id: string) => void;
  products: Product[];
  addProduct: (product: Omit<Product, 'id'>) => void;
  updateProduct: (id: string, updates: Partial<Product>) => void;
  deleteProduct: (id: string) => void;

  // Opções de Encomenda Personalizada
  customOptions: CustomOrderOption[];
  addCustomOption: (opt: Omit<CustomOrderOption, 'id'>) => void;
  updateCustomOption: (id: string, updates: Partial<CustomOrderOption>) => void;
  deleteCustomOption: (id: string) => void;

  // Estoque & Insumos
  ingredients: Ingredient[];
  addIngredient: (ing: Omit<Ingredient, 'id' | 'costPerUnit'>) => void;
  updateIngredient: (id: string, updates: Partial<Ingredient>) => void;
  deleteIngredient: (id: string) => void;
  adjustStock: (id: string, deltaQuantity: number, reason: string) => void;
  consumeStockBatch: (items: Array<{ ingredientId: string; quantity: number }>) => void;

  // Receitas & Fichas Técnicas por Sabor / Produto
  recipes: Recipe[];
  saveRecipe: (recipe: Recipe) => void;
  deleteRecipe: (id: string) => void;

  // Pedidos & Kanban & Calendário
  orders: Order[];
  partnerEvents: PartnerCalendarEvent[];
  addOrder: (orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt'>) => Order;
  registerVerifiedOrder: (order: Order) => void;
  updateOrder: (id: string, updates: Partial<Omit<Order, 'id'>>) => void;
  updateOrderStatus: (id: string, status: OrderStatus) => void;
  deleteOrder: (id: string) => void;
  markOrderPaymentStatus: (id: string, paymentStatus: PaymentStatus) => void;
  markOrderDepositPaid: (id: string, depositPaid: boolean) => void;
  markOrderRemainingPaid: (id: string, remainingPaid: boolean) => void;
  settlePartnerFortnight: (yearMonth: string, fortnight: 1 | 2 | 'all', paid: boolean) => number;
  syncPartnerSpreadsheet: () => Promise<{ success: boolean; count: number; message: string }>;
  isSyncingPartnerSpreadsheet: boolean;
  lastSpreadsheetSync: Date | null;

  // Sincronização em Nuvem (Supabase)
  cloudSyncState: CloudSyncState;
  lastCloudSyncAt: Date | null;
  cloudSyncError: string | null;
  pullFromCloud: () => Promise<{ success: boolean; message: string }>;
  pushAllLocalToCloud: () => Promise<{ success: boolean; message: string }>;

  // Prazos e Bloqueios de Calendário
  addBlockedDate: (date: string, reason?: string) => void;
  removeBlockedDate: (id: string) => void;

  // Financeiro
  transactions: FinancialTransaction[];
  addTransaction: (tx: Omit<FinancialTransaction, 'id'>) => void;
  deleteTransaction: (id: string) => void;

  // To-Do Semanal de Produção (separado do calendário de encomendas)
  productionTasks: ProductionTask[];
  addProductionTask: (task: Omit<ProductionTask, 'id' | 'createdAt' | 'completed'> & { completed?: boolean }) => void;
  addProductionTasksBulk: (tasks: Array<Omit<ProductionTask, 'id' | 'createdAt' | 'completed'> & { completed?: boolean }>) => void;
  toggleProductionTask: (id: string) => void;
  updateProductionTask: (id: string, updates: Partial<Omit<ProductionTask, 'id'>>) => void;
  deleteProductionTask: (id: string) => void;
  clearCompletedProductionTasks: (dates?: string[]) => void;

  // Carrinho do Cliente
  cart: OrderItem[];
  addToCart: (item: Omit<OrderItem, 'id'>, options?: { startAt?: 'cart' | 'details' | 'payment' }) => void;
  removeFromCart: (itemId: string) => void;
  updateCartQuantity: (itemId: string, qty: number) => void;
  clearCart: () => void;
  cartTotal: number;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  cartCheckoutStep: 'cart' | 'details' | 'payment';
  setCartCheckoutStep: (step: 'cart' | 'details' | 'payment') => void;

  // Modal de Montador de Encomenda
  isCustomModalOpen: boolean;
  setIsCustomModalOpen: (open: boolean) => void;
  customizingProduct: Product | null;
  openCustomizer: (product: Product) => void;
};

const StoreContext = createContext<StoreContextType | undefined>(undefined);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [isClient, setIsClient] = useState(false);

  const [settings, setSettings] = useState<StoreSettings>(initialSettings);
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [customOptions, setCustomOptions] = useState<CustomOrderOption[]>(initialCustomOptions);
  const [ingredients, setIngredients] = useState<Ingredient[]>(initialIngredients);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [partnerEvents, setPartnerEvents] = useState<PartnerCalendarEvent[]>([]);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>(initialTransactions);
  const [productionTasks, setProductionTasks] = useState<ProductionTask[]>(initialProductionTasks);

  // Carrinho e Modais
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartCheckoutStep, setCartCheckoutStep] = useState<'cart' | 'details' | 'payment'>('cart');
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);

  // Sincronização Automática da Planilha Parceiro (OneDrive)
  const [deletedOrderIds, setDeletedOrderIds] = useState<string[]>([]);
  const [isSyncingPartnerSpreadsheet, setIsSyncingPartnerSpreadsheet] = useState<boolean>(false);
  const [lastSpreadsheetSync, setLastSpreadsheetSync] = useState<Date | null>(null);
  const isSyncingRef = useRef<boolean>(false);

  // Sincronização Completa em Nuvem (Supabase `store_state`)
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>(
    isSupabaseConfigured ? 'idle' : 'offline'
  );
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<Date | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);

  const dirtyKeysRef = useRef<Set<StoreStateKey>>(new Set());
  const pendingWritesRef = useRef<Map<StoreStateKey, unknown>>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLocalWriteByKeyRef = useRef<Partial<Record<StoreStateKey, number>>>({});
  const partnerOverridesRef = useRef<Record<string, PartnerOrderOverride>>({});
  const isPullingCloudRef = useRef<boolean>(false);

  // Refs sempre atualizados para leitura segura durante migração/sync em segundo plano
  const latestStateRef = useRef({
    settings,
    categories,
    products,
    customOptions,
    ingredients,
    recipes,
    orders,
    partnerEvents,
    transactions,
    productionTasks,
    deletedOrderIds,
  });

  latestStateRef.current = {
    settings,
    categories,
    products,
    customOptions,
    ingredients,
    recipes,
    orders,
    partnerEvents,
    transactions,
    productionTasks,
    deletedOrderIds,
  };

  const markDirty = (...keys: StoreStateKey[]) => {
    for (const key of keys) {
      dirtyKeysRef.current.add(key);
    }
  };

  const flushCloudWrites = async () => {
    if (!isSupabaseConfigured || pendingWritesRef.current.size === 0) return;

    const batch: Array<{ key: StoreStateKey; data: unknown }> = [];
    for (const [key, data] of pendingWritesRef.current.entries()) {
      batch.push({ key, data });
    }
    pendingWritesRef.current.clear();

    setCloudSyncState('syncing');
    const result = await upsertStoreStateBatch(batch);

    if (result.ok) {
      setCloudSyncState('synced');
      setLastCloudSyncAt(new Date());
      setCloudSyncError(null);
    } else if (result.missingTable) {
      setCloudSyncState('table_missing');
      setCloudSyncError('Tabela store_state ainda não foi criada no Supabase.');
    } else {
      // Se não estiver logado como admin (ex: loja pública), não marca erro
      if (result.error?.includes('não autenticada')) {
        return;
      }
      setCloudSyncState('error');
      setCloudSyncError(result.error || 'Erro ao salvar na nuvem.');
    }
  };

  const scheduleCloudWrite = (key: StoreStateKey, data: unknown) => {
    if (!isSupabaseConfigured) return;
    lastLocalWriteByKeyRef.current[key] = Date.now();
    pendingWritesRef.current.set(key, data);

    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
    }
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      void flushCloudWrites();
    }, 120);
  };

  // Carregamento inicial do localStorage (cache rápido offline/instantâneo)
  useEffect(() => {
    setIsClient(true);
    try {
      [
        'ana_melo_settings',
        'ana_melo_orders',
        'ana_melo_products',
        'ana_melo_categories',
        'ana_melo_settings_v3',
        'ana_melo_products_v3',
        'ana_melo_categories_v3',
        'ana_melo_custom_options_v3',
        'ana_melo_custom_options_v5',
        'ana_melo_products_v5',
        'ana_melo_categories_v5',
      ].forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {}
      });

      const savedSettings =
        localStorage.getItem('ana_melo_settings_v7') ||
        localStorage.getItem('ana_melo_settings_v6') ||
        localStorage.getItem('ana_melo_settings_v5');
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        if (parsed.publicAddressText && parsed.publicAddressText.includes('Maringá')) {
          parsed.publicAddressText = initialSettings.publicAddressText;
        }
        if (parsed.pixCity === 'MARINGA') {
          parsed.pixCity = 'UMUARAMA';
        }
        if (parsed.businessHours && parsed.businessHours.includes('Maringá')) {
          parsed.businessHours = initialSettings.businessHours;
        }
        setSettings({
          ...initialSettings,
          ...parsed,
          blockedDates: parsed.blockedDates || initialSettings.blockedDates,
        });
      } else {
        setSettings(initialSettings);
      }

      const savedCategories = localStorage.getItem('ana_melo_categories_v6');
      if (savedCategories) {
        const parsed = JSON.parse(savedCategories);
        setCategories(Array.isArray(parsed) && parsed.length > 0 ? parsed : initialCategories);
      } else {
        setCategories(initialCategories);
      }

      const savedProducts = localStorage.getItem('ana_melo_products_v6');
      if (savedProducts) {
        const parsed = JSON.parse(savedProducts);
        setProducts(Array.isArray(parsed) && parsed.length > 0 ? parsed : initialProducts);
      } else {
        setProducts(initialProducts);
      }

      const savedCustomOptions = localStorage.getItem('ana_melo_custom_options_v6');
      if (savedCustomOptions) {
        const parsed = JSON.parse(savedCustomOptions);
        setCustomOptions(Array.isArray(parsed) && parsed.length > 0 ? parsed : initialCustomOptions);
      } else {
        setCustomOptions(initialCustomOptions);
      }

      const savedIngredients = localStorage.getItem('ana_melo_ingredients_v5');
      if (savedIngredients) {
        setIngredients(JSON.parse(savedIngredients));
      } else {
        setIngredients(initialIngredients);
      }

      const savedRecipes = localStorage.getItem('ana_melo_recipes_v1');
      if (savedRecipes) {
        const parsedRecipes = JSON.parse(savedRecipes);
        if (Array.isArray(parsedRecipes)) {
          setRecipes(parsedRecipes);
        }
      }

      const savedPartnerEvents = localStorage.getItem('ana_melo_partner_events_v1');
      const loadedEvents: PartnerCalendarEvent[] = savedPartnerEvents
        ? JSON.parse(savedPartnerEvents)
        : [];

      const savedOrders = localStorage.getItem('ana_melo_orders_v5');
      const partnerQuinzenalMigrated = localStorage.getItem('ana_melo_partner_quinzenal_v1') === 'true';

      if (savedOrders) {
        const parsedOrders: Order[] = JSON.parse(savedOrders);
        const validOrders: Order[] = [];
        const migratedEvents: PartnerCalendarEvent[] = [...loadedEvents];

        for (const o of parsedOrders) {
          const rawLabel = o.partnerInfo?.rawText || o.notes || o.customerName || '';
          if (o.source === 'partner_excel' && isNonOrderCalendarEvent(rawLabel)) {
            const evtId = `evt-${o.id}`;
            if (!migratedEvents.some((e) => e.date === o.scheduledDate && e.title === rawLabel.trim())) {
              migratedEvents.push({
                id: evtId,
                date: o.scheduledDate,
                title: rawLabel.trim(),
                source: 'partner_excel',
              });
            }
          } else {
            if (
              !partnerQuinzenalMigrated &&
              o.source === 'partner_excel' &&
              !o.paymentConfirmedByUser &&
              o.paymentStatus === 'paid'
            ) {
              validOrders.push({ ...o, paymentStatus: 'pending' });
            } else {
              validOrders.push(o);
            }
          }
        }

        if (!partnerQuinzenalMigrated) {
          try {
            localStorage.setItem('ana_melo_partner_quinzenal_v1', 'true');
          } catch {}
        }

        setOrders(validOrders);
        setPartnerEvents(migratedEvents);
      } else {
        setOrders(
          initialOrders.map((o) =>
            o.source === 'partner_excel' && !o.paymentConfirmedByUser
              ? { ...o, paymentStatus: 'pending' }
              : o
          )
        );
        setPartnerEvents(loadedEvents);
        try {
          localStorage.setItem('ana_melo_partner_quinzenal_v1', 'true');
        } catch {}
      }

      const savedTransactions = localStorage.getItem('ana_melo_transactions_v5');
      if (savedTransactions) {
        setTransactions(JSON.parse(savedTransactions));
      } else {
        setTransactions(initialTransactions);
      }

      const savedProductionTasks = localStorage.getItem('ana_melo_production_tasks_v1');
      if (savedProductionTasks) {
        setProductionTasks(JSON.parse(savedProductionTasks));
      } else {
        setProductionTasks(initialProductionTasks);
      }

      const savedCart = localStorage.getItem('ana_melo_cart');
      if (savedCart) setCart(JSON.parse(savedCart));

      const savedDeleted = localStorage.getItem('ana_melo_deleted_order_ids_v1');
      if (savedDeleted) setDeletedOrderIds(JSON.parse(savedDeleted));

      const savedPartnerOverrides = localStorage.getItem('ana_melo_partner_overrides_v1');
      if (savedPartnerOverrides) {
        const parsedOverrides = JSON.parse(savedPartnerOverrides);
        if (parsedOverrides && typeof parsedOverrides === 'object') {
          partnerOverridesRef.current = parsedOverrides;
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar localStorage:', e);
    }
  }, []);

  // Persistência local + envio para a nuvem apenas quando modificado pelo usuário (dirtyKeysRef)
  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_settings_v7', JSON.stringify(settings));
    if (dirtyKeysRef.current.has('settings')) {
      dirtyKeysRef.current.delete('settings');
      dirtyKeysRef.current.delete('public_settings');
      scheduleCloudWrite('settings', settings);
      scheduleCloudWrite('public_settings', buildPublicSettings(settings));
    }
  }, [settings, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_categories_v6', JSON.stringify(categories));
    if (dirtyKeysRef.current.has('categories')) {
      dirtyKeysRef.current.delete('categories');
      scheduleCloudWrite('categories', categories);
    }
  }, [categories, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_products_v6', JSON.stringify(products));
    if (dirtyKeysRef.current.has('products')) {
      dirtyKeysRef.current.delete('products');
      scheduleCloudWrite('products', products);
    }
  }, [products, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_custom_options_v6', JSON.stringify(customOptions));
    if (dirtyKeysRef.current.has('custom_options')) {
      dirtyKeysRef.current.delete('custom_options');
      scheduleCloudWrite('custom_options', customOptions);
    }
  }, [customOptions, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_ingredients_v5', JSON.stringify(ingredients));
    if (dirtyKeysRef.current.has('ingredients')) {
      dirtyKeysRef.current.delete('ingredients');
      scheduleCloudWrite('ingredients', ingredients);
    }
  }, [ingredients, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_recipes_v1', JSON.stringify(recipes));
    if (dirtyKeysRef.current.has('recipes')) {
      dirtyKeysRef.current.delete('recipes');
      scheduleCloudWrite('recipes', recipes);
    }
  }, [recipes, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_orders_v5', JSON.stringify(orders));
    if (dirtyKeysRef.current.has('partner_overrides')) {
      dirtyKeysRef.current.delete('partner_overrides');
      const payload = collectPartnerOverrides(orders, partnerOverridesRef.current, deletedOrderIds);
      partnerOverridesRef.current = payload.overrides;
      try {
        localStorage.setItem('ana_melo_partner_overrides_v1', JSON.stringify(payload.overrides));
      } catch {}
      scheduleCloudWrite('partner_overrides', payload);
    }
  }, [orders, deletedOrderIds, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_partner_events_v1', JSON.stringify(partnerEvents));
    if (dirtyKeysRef.current.has('partner_events')) {
      dirtyKeysRef.current.delete('partner_events');
      scheduleCloudWrite('partner_events', partnerEvents);
    }
  }, [partnerEvents, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_transactions_v5', JSON.stringify(transactions));
    if (dirtyKeysRef.current.has('transactions')) {
      dirtyKeysRef.current.delete('transactions');
      scheduleCloudWrite('transactions', transactions);
    }
  }, [transactions, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_production_tasks_v1', JSON.stringify(productionTasks));
    if (dirtyKeysRef.current.has('production_tasks')) {
      dirtyKeysRef.current.delete('production_tasks');
      scheduleCloudWrite('production_tasks', productionTasks);
    }
  }, [productionTasks, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_cart', JSON.stringify(cart));
  }, [cart, isClient]);

  // Helper: evita sobrescrever com cache antigo logo após uma escrita local (< 5s)
  const canHydrateKey = (key: StoreStateKey) => {
    if (pendingWritesRef.current.has(key) || dirtyKeysRef.current.has(key)) return false;
    const lastWrite = lastLocalWriteByKeyRef.current[key] || 0;
    return Date.now() - lastWrite > 5000;
  };

  // Sincronização pública (Vitrine da loja — carrega cardápio, sabores, datas bloqueadas e configs públicas)
  const syncPublicCloudState = async () => {
    if (!isSupabaseConfigured) return;
    const res = await fetchStoreStateByScope('public');
    if (!res.ok) return;

    const { rows } = res;
    if (rows.categories?.data && Array.isArray(rows.categories.data) && canHydrateKey('categories')) {
      setCategories(rows.categories.data as Category[]);
    }
    if (rows.products?.data && Array.isArray(rows.products.data) && canHydrateKey('products')) {
      setProducts(rows.products.data as Product[]);
    }
    if (
      rows.custom_options?.data &&
      Array.isArray(rows.custom_options.data) &&
      canHydrateKey('custom_options')
    ) {
      setCustomOptions(rows.custom_options.data as CustomOrderOption[]);
    }
    if (rows.public_settings?.data && typeof rows.public_settings.data === 'object' && canHydrateKey('settings')) {
      const pub = rows.public_settings.data as Partial<PublicStoreSettings>;
      setSettings((prev) => ({
        ...prev,
        ...pub,
        blockedDates: pub.blockedDates ?? prev.blockedDates,
      }));
    }
  };

  // Sincronização completa (Admin autenticado — puxa público + privado e auto-migra dados locais reais na 1ª vez)
  const pullFromCloud = async (): Promise<{ success: boolean; message: string }> => {
    if (!isSupabaseConfigured || !supabase) {
      setCloudSyncState('offline');
      return { success: false, message: 'Supabase não configurado neste ambiente.' };
    }
    if (isPullingCloudRef.current) {
      return { success: true, message: 'Sincronização já em andamento.' };
    }

    isPullingCloudRef.current = true;
    setCloudSyncState('syncing');

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        await syncPublicCloudState();
        setCloudSyncState('idle');
        return { success: false, message: 'Faça login no painel para sincronizar dados privados.' };
      }

      const [pubRes, privRes] = await Promise.all([
        fetchStoreStateByScope('public'),
        fetchStoreStateByScope('private'),
      ]);

      if (pubRes.missingTable || privRes.missingTable) {
        setCloudSyncState('table_missing');
        setCloudSyncError('Execute o script supabase_full_sync.sql no Supabase para ativar a nuvem.');
        return {
          success: false,
          message: 'Tabela store_state ainda não criada no Supabase (execute supabase_full_sync.sql).',
        };
      }

      if (!pubRes.ok || !privRes.ok) {
        const errMsg = privRes.error || pubRes.error || 'Erro ao sincronizar com o Supabase.';
        setCloudSyncState('error');
        setCloudSyncError(errMsg);
        return { success: false, message: errMsg };
      }

      const pubRows = pubRes.rows;
      const privRows = privRes.rows;
      const snapshot = latestStateRef.current;
      const keysToAutoSeed: Array<{ key: StoreStateKey; data: unknown }> = [];

      // 1. Categorias
      if (pubRows.categories?.data && Array.isArray(pubRows.categories.data)) {
        if (canHydrateKey('categories')) setCategories(pubRows.categories.data as Category[]);
      } else if (safeJsonDiff(snapshot.categories, initialCategories)) {
        keysToAutoSeed.push({ key: 'categories', data: snapshot.categories });
      }

      // 2. Produtos / Cardápio
      if (pubRows.products?.data && Array.isArray(pubRows.products.data)) {
        if (canHydrateKey('products')) setProducts(pubRows.products.data as Product[]);
      } else if (safeJsonDiff(snapshot.products, initialProducts)) {
        keysToAutoSeed.push({ key: 'products', data: snapshot.products });
      }

      // 3. Sabores & Opções Personalizadas
      if (pubRows.custom_options?.data && Array.isArray(pubRows.custom_options.data)) {
        if (canHydrateKey('custom_options')) setCustomOptions(pubRows.custom_options.data as CustomOrderOption[]);
      } else if (safeJsonDiff(snapshot.customOptions, initialCustomOptions)) {
        keysToAutoSeed.push({ key: 'custom_options', data: snapshot.customOptions });
      }

      // 4. Configurações completas (privado) + espelho sanitizado (público)
      if (privRows.settings?.data && typeof privRows.settings.data === 'object') {
        if (canHydrateKey('settings')) {
          const remoteSettings = privRows.settings.data as Partial<StoreSettings>;
          setSettings((prev) => ({
            ...initialSettings,
            ...prev,
            ...remoteSettings,
            blockedDates: remoteSettings.blockedDates ?? prev.blockedDates,
          }));
        }
      } else if (safeJsonDiff(snapshot.settings, initialSettings)) {
        keysToAutoSeed.push({ key: 'settings', data: snapshot.settings });
        keysToAutoSeed.push({ key: 'public_settings', data: buildPublicSettings(snapshot.settings) });
      }

      // 5. Estoque / Insumos
      if (privRows.ingredients?.data && Array.isArray(privRows.ingredients.data)) {
        if (canHydrateKey('ingredients')) setIngredients(privRows.ingredients.data as Ingredient[]);
      } else if (safeJsonDiff(snapshot.ingredients, initialIngredients)) {
        keysToAutoSeed.push({ key: 'ingredients', data: snapshot.ingredients });
      }

      // 6. Fichas Técnicas / Receitas
      if (privRows.recipes?.data && Array.isArray(privRows.recipes.data)) {
        if (canHydrateKey('recipes')) setRecipes(privRows.recipes.data as Recipe[]);
      } else if (snapshot.recipes.length > 0) {
        keysToAutoSeed.push({ key: 'recipes', data: snapshot.recipes });
      }

      // 7. Transações Financeiras Manuais
      if (privRows.transactions?.data && Array.isArray(privRows.transactions.data)) {
        if (canHydrateKey('transactions')) setTransactions(privRows.transactions.data as FinancialTransaction[]);
      } else if (safeJsonDiff(snapshot.transactions, initialTransactions)) {
        keysToAutoSeed.push({ key: 'transactions', data: snapshot.transactions });
      }

      // 8. To-Do Semanal de Produção
      if (privRows.production_tasks?.data && Array.isArray(privRows.production_tasks.data)) {
        if (canHydrateKey('production_tasks')) setProductionTasks(privRows.production_tasks.data as ProductionTask[]);
      } else if (safeJsonDiff(snapshot.productionTasks, initialProductionTasks)) {
        keysToAutoSeed.push({ key: 'production_tasks', data: snapshot.productionTasks });
      }

      // 9. Avisos do Calendário do Parceiro
      if (privRows.partner_events?.data && Array.isArray(privRows.partner_events.data)) {
        if (canHydrateKey('partner_events')) setPartnerEvents(privRows.partner_events.data as PartnerCalendarEvent[]);
      } else if (snapshot.partnerEvents.length > 0) {
        keysToAutoSeed.push({ key: 'partner_events', data: snapshot.partnerEvents });
      }

      // 10. Status, pagamentos quinzenais e exclusões de pedidos do parceiro
      if (privRows.partner_overrides?.data && typeof privRows.partner_overrides.data === 'object') {
        if (canHydrateKey('partner_overrides')) {
          const remotePayload = privRows.partner_overrides.data as PartnerOverridesPayload;
          const remoteOverrides = remotePayload.overrides || {};
          const remoteDeleted = Array.isArray(remotePayload.deletedOrderIds)
            ? remotePayload.deletedOrderIds
            : [];

          partnerOverridesRef.current = remoteOverrides;
          try {
            localStorage.setItem('ana_melo_partner_overrides_v1', JSON.stringify(remoteOverrides));
            localStorage.setItem('ana_melo_deleted_order_ids_v1', JSON.stringify(remoteDeleted));
          } catch {}

          setDeletedOrderIds(remoteDeleted);
          const deletedSet = new Set(remoteDeleted);
          setOrders((prev) =>
            prev
              .filter((o) => !deletedSet.has(o.id))
              .map((o) => (o.source === 'partner_excel' ? applyPartnerOverrideToOrder(o, remoteOverrides[o.id]) : o))
          );
        }
      } else {
        const localPayload = collectPartnerOverrides(
          snapshot.orders,
          partnerOverridesRef.current,
          snapshot.deletedOrderIds
        );
        if (
          Object.keys(localPayload.overrides).length > 0 ||
          localPayload.deletedOrderIds.length > 0
        ) {
          keysToAutoSeed.push({ key: 'partner_overrides', data: localPayload });
        }
      }

      // Migração automática na 1ª vez: sobe dados reais que só estavam no localStorage deste PC
      if (keysToAutoSeed.length > 0) {
        const seedRes = await upsertStoreStateBatch(keysToAutoSeed);
        if (!seedRes.ok) {
          setCloudSyncState(seedRes.missingTable ? 'table_missing' : 'error');
          setCloudSyncError(seedRes.error || 'Falha na migração inicial para a nuvem.');
          return {
            success: false,
            message: seedRes.error || 'Falha ao enviar dados locais para a nuvem.',
          };
        }
      }

      setCloudSyncState('synced');
      setLastCloudSyncAt(new Date());
      setCloudSyncError(null);
      return {
        success: true,
        message:
          keysToAutoSeed.length > 0
            ? `Sincronizado! ${keysToAutoSeed.length} módulo(s) locais foram enviados para a nuvem.`
            : 'Todos os dados estão sincronizados com a nuvem.',
      };
    } catch (err) {
      console.warn('[Cloud Sync] Erro inesperado:', err);
      setCloudSyncState('error');
      setCloudSyncError('Falha ao conectar com o Supabase.');
      return { success: false, message: 'Falha ao conectar com o Supabase.' };
    } finally {
      isPullingCloudRef.current = false;
    }
  };

  // Força envio de TODOS os dados atuais deste navegador/PC para o Supabase (migração manual garantida)
  const pushAllLocalToCloud = async (): Promise<{ success: boolean; message: string }> => {
    if (!isSupabaseConfigured || !supabase) {
      setCloudSyncState('offline');
      return { success: false, message: 'Supabase não configurado neste ambiente.' };
    }

    setCloudSyncState('syncing');
    const snap = latestStateRef.current;
    const partnerPayload = collectPartnerOverrides(
      snap.orders,
      partnerOverridesRef.current,
      snap.deletedOrderIds
    );
    partnerOverridesRef.current = partnerPayload.overrides;

    const batch: Array<{ key: StoreStateKey; data: unknown }> = [
      { key: 'categories', data: snap.categories },
      { key: 'products', data: snap.products },
      { key: 'custom_options', data: snap.customOptions },
      { key: 'settings', data: snap.settings },
      { key: 'public_settings', data: buildPublicSettings(snap.settings) },
      { key: 'ingredients', data: snap.ingredients },
      { key: 'recipes', data: snap.recipes },
      { key: 'transactions', data: snap.transactions },
      { key: 'production_tasks', data: snap.productionTasks },
      { key: 'partner_overrides', data: partnerPayload },
      { key: 'partner_events', data: snap.partnerEvents },
    ];

    const now = Date.now();
    for (const item of batch) {
      lastLocalWriteByKeyRef.current[item.key] = now;
    }

    const res = await upsertStoreStateBatch(batch);

    if (res.ok) {
      setCloudSyncState('synced');
      setLastCloudSyncAt(new Date());
      setCloudSyncError(null);
      return {
        success: true,
        message: `Todos os dados deste PC (${snap.ingredients.length} insumos, ${snap.recipes.length} receitas, ${snap.products.length} produtos) foram salvos na nuvem!`,
      };
    }

    if (res.missingTable) {
      setCloudSyncState('table_missing');
      setCloudSyncError('Execute o script supabase_full_sync.sql no SQL Editor do Supabase.');
      return {
        success: false,
        message: 'A tabela store_state ainda não existe no Supabase. Rode o script supabase_full_sync.sql primeiro.',
      };
    }

    setCloudSyncState('error');
    setCloudSyncError(res.error || 'Erro ao enviar dados para a nuvem.');
    return {
      success: false,
      message: res.error || 'Erro ao enviar dados para a nuvem.',
    };
  };

  // Funções de Settings
  const updateSettings = (newSettings: Partial<StoreSettings>) => {
    markDirty('settings', 'public_settings');
    setSettings((prev) => ({ ...prev, ...newSettings }));
  };

  // Funções de Categorias
  const addCategory = (category: Omit<Category, 'id'>) => {
    const newCat: Category = { ...category, id: `cat-${Date.now()}` };
    markDirty('categories');
    setCategories((prev) => [...prev, newCat]);
  };

  const updateCategory = (id: string, updates: Partial<Category>) => {
    markDirty('categories');
    setCategories((prev) => prev.map((cat) => (cat.id === id ? { ...cat, ...updates } : cat)));
  };

  const deleteCategory = (id: string) => {
    markDirty('categories');
    setCategories((prev) => prev.filter((cat) => cat.id !== id));
  };

  // Funções de Produtos
  const addProduct = (product: Omit<Product, 'id'>) => {
    const newProd: Product = { ...product, id: `prod-${Date.now()}` };
    markDirty('products');
    setProducts((prev) => [newProd, ...prev]);
  };

  const updateProduct = (id: string, updates: Partial<Product>) => {
    markDirty('products');
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)));
  };

  const deleteProduct = (id: string) => {
    markDirty('products');
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  // Funções de Opções de Encomenda
  const addCustomOption = (opt: Omit<CustomOrderOption, 'id'>) => {
    const newOpt: CustomOrderOption = { ...opt, id: `opt-${Date.now()}` };
    markDirty('custom_options');
    setCustomOptions((prev) => [...prev, newOpt]);
  };

  const updateCustomOption = (id: string, updates: Partial<CustomOrderOption>) => {
    markDirty('custom_options');
    setCustomOptions((prev) => prev.map((o) => (o.id === id ? { ...o, ...updates } : o)));
  };

  const deleteCustomOption = (id: string) => {
    markDirty('custom_options');
    setCustomOptions((prev) => prev.filter((o) => o.id !== id));
  };

  // Funções de Insumos & Estoque
  const addIngredient = (ing: Omit<Ingredient, 'id' | 'costPerUnit'>) => {
    const costPerUnit = ing.packageQuantity > 0 ? ing.packageCost / ing.packageQuantity : 0;
    const newIng: Ingredient = { ...ing, id: `ing-${Date.now()}`, costPerUnit };
    markDirty('ingredients');
    setIngredients((prev) => [...prev, newIng]);
  };

  const updateIngredient = (id: string, updates: Partial<Ingredient>) => {
    markDirty('ingredients');
    setIngredients((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const updated = { ...i, ...updates };
        updated.costPerUnit = updated.packageQuantity > 0 ? updated.packageCost / updated.packageQuantity : 0;
        return updated;
      })
    );
  };

  const deleteIngredient = (id: string) => {
    markDirty('ingredients');
    setIngredients((prev) => prev.filter((i) => i.id !== id));
  };

  const adjustStock = (id: string, deltaQuantity: number, reason: string) => {
    markDirty('ingredients');
    setIngredients((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const newStock = Math.max(0, i.currentStock + deltaQuantity);
        return { ...i, currentStock: newStock };
      })
    );

    if (deltaQuantity > 0) {
      const ing = ingredients.find((i) => i.id === id);
      if (ing) {
        const cost = deltaQuantity * ing.costPerUnit;
        addTransaction({
          type: 'expense',
          category: 'Insumos & Reposição',
          description: `Reposição de ${deltaQuantity}${ing.unit} de ${ing.name} (${reason})`,
          amount: cost,
          date: new Date().toISOString(),
        });
      }
    }
  };

  const consumeStockBatch = (items: Array<{ ingredientId: string; quantity: number }>) => {
    const totals = new Map<string, number>();
    for (const item of items) {
      if (!item.ingredientId || item.quantity <= 0) continue;
      totals.set(item.ingredientId, (totals.get(item.ingredientId) || 0) + item.quantity);
    }
    if (totals.size === 0) return;

    markDirty('ingredients');
    setIngredients((prev) =>
      prev.map((ing) => {
        const toConsume = totals.get(ing.id);
        if (!toConsume) return ing;
        const nextStock = Math.max(0, Math.round((ing.currentStock - toConsume) * 100) / 100);
        return { ...ing, currentStock: nextStock };
      })
    );
  };

  const saveRecipe = (recipe: Recipe) => {
    const normalized: Recipe = {
      ...recipe,
      updatedAt: new Date().toISOString(),
    };
    markDirty('recipes');
    setRecipes((prev) => {
      const exists = prev.some((r) => r.id === normalized.id);
      if (exists) {
        return prev.map((r) => (r.id === normalized.id ? normalized : r));
      }
      return [...prev, normalized];
    });
  };

  const deleteRecipe = (id: string) => {
    markDirty('recipes');
    setRecipes((prev) => prev.filter((r) => r.id !== id));
  };

  // Funções de Pedidos (Kanban)
  const addOrder = (orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt'>): Order => {
    const nextNumber =
      orders.length > 0
        ? Math.max(...orders.map((o) => parseInt(o.orderNumber.replace(/\D/g, '') || '100', 10))) + 1
        : 101;
    const newOrder: Order = {
      ...orderData,
      id: `ord-${Date.now()}`,
      orderNumber: `#${nextNumber}`,
      isPreOrder: orderData.isPreOrder ?? true,
      createdAt: new Date().toISOString(),
    };

    setOrders((prev) => [newOrder, ...prev]);
    upsertOrderInSupabase(newOrder);

    if (newOrder.paymentStatus === 'paid') {
      addTransaction({
        type: 'income',
        category: 'Vendas de Pedidos',
        description: `Pedido ${newOrder.orderNumber} - ${newOrder.customerName}`,
        amount: newOrder.totalAmount,
        date: new Date().toISOString(),
        relatedOrderId: newOrder.id,
      });
    }

    return newOrder;
  };

  const updateOrder = (id: string, updates: Partial<Omit<Order, 'id'>>) => {
    const existing = orders.find((o) => o.id === id);
    if (existing?.source === 'partner_excel') {
      markDirty('partner_overrides');
    }

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const updated: Order = {
          ...o,
          ...updates,
          editedManually: true,
        };
        if (updated.source !== 'partner_excel') {
          upsertOrderInSupabase(updated);
        }
        return updated;
      })
    );
  };

  const updateOrderStatus = (id: string, status: OrderStatus) => {
    const targetOrder = orders.find((o) => o.id === id);
    if (targetOrder?.source === 'partner_excel') {
      markDirty('partner_overrides');
    }

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        let updated: Order;
        if (status === 'finished' && o.source === 'storefront') {
          updated = {
            ...o,
            orderStatus: status,
            paymentStatus: 'paid',
            depositPaid: o.paymentScheme === 'half_deposit' ? true : o.depositPaid,
            remainingPaid: o.paymentScheme === 'half_deposit' ? true : o.remainingPaid,
            paidAt: o.paidAt || getLocalDateString(),
          };
        } else {
          updated = { ...o, orderStatus: status };
        }
        if (updated.source !== 'partner_excel') {
          upsertOrderInSupabase(updated);
        }
        return updated;
      })
    );

    if (targetOrder && settings.whatsappAutoNotify) {
      import('@/lib/whatsapp').then(({ sendAutomaticWhatsAppNotification }) => {
        sendAutomaticWhatsAppNotification(
          targetOrder,
          status,
          settings.storeName,
          settings.address,
          settings.instagram
        );
      });
    }
  };

  const deleteOrder = (id: string) => {
    markDirty('partner_overrides');
    setOrders((prev) => prev.filter((o) => o.id !== id));
    deleteOrderFromSupabase(id);
    setDeletedOrderIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      try {
        localStorage.setItem('ana_melo_deleted_order_ids_v1', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const markOrderPaymentStatus = (id: string, paymentStatus: PaymentStatus) => {
    const target = orders.find((o) => o.id === id);
    if (target?.source === 'partner_excel') {
      markDirty('partner_overrides');
    }

    const todayLocal = getLocalDateString();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const updated: Order =
          paymentStatus === 'paid'
            ? {
                ...o,
                paymentStatus: 'paid',
                paymentConfirmedByUser: true,
                paidAt: todayLocal,
                depositPaid: o.paymentScheme === 'half_deposit' ? true : o.depositPaid,
                remainingPaid: o.paymentScheme === 'half_deposit' ? true : o.remainingPaid,
              }
            : {
                ...o,
                paymentStatus: 'pending',
                paymentConfirmedByUser: false,
                paidAt: undefined,
                depositPaid: false,
                remainingPaid: false,
              };
        if (updated.source !== 'partner_excel') {
          upsertOrderInSupabase(updated);
        }
        return updated;
      })
    );
  };

  const markOrderDepositPaid = (id: string, depositPaid: boolean) => {
    const target = orders.find((o) => o.id === id);
    if (target?.source === 'partner_excel') {
      markDirty('partner_overrides');
    }

    const todayLocal = getLocalDateString();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const depositAmount = o.depositAmount ?? Math.round((o.totalAmount / 2) * 100) / 100;
        const remainingAmount =
          o.remainingAmount ?? Math.max(0, Math.round((o.totalAmount - depositAmount) * 100) / 100);
        const bothPaid = depositPaid && (o.remainingPaid ?? false);
        const updated: Order = {
          ...o,
          paymentScheme: 'half_deposit',
          depositAmount,
          remainingAmount,
          depositPaid,
          paymentConfirmedByUser: depositPaid || (o.remainingPaid ?? false),
          paidAt: depositPaid ? o.paidAt || todayLocal : o.paidAt,
          paymentStatus: bothPaid ? 'paid' : 'pending',
        };
        if (updated.source !== 'partner_excel') {
          upsertOrderInSupabase(updated);
        }
        return updated;
      })
    );
  };

  const markOrderRemainingPaid = (id: string, remainingPaid: boolean) => {
    const target = orders.find((o) => o.id === id);
    if (target?.source === 'partner_excel') {
      markDirty('partner_overrides');
    }

    const todayLocal = getLocalDateString();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const depositAmount = o.depositAmount ?? Math.round((o.totalAmount / 2) * 100) / 100;
        const remainingAmount =
          o.remainingAmount ?? Math.max(0, Math.round((o.totalAmount - depositAmount) * 100) / 100);
        const bothPaid = (o.depositPaid ?? true) && remainingPaid;
        const updated: Order = {
          ...o,
          paymentScheme: o.paymentScheme || 'half_deposit',
          depositAmount,
          remainingAmount,
          remainingPaid,
          paymentConfirmedByUser: bothPaid || (o.depositPaid ?? false),
          paidAt: remainingPaid ? todayLocal : o.paidAt,
          paymentStatus: bothPaid ? 'paid' : 'pending',
        };
        if (updated.source !== 'partner_excel') {
          upsertOrderInSupabase(updated);
        }
        return updated;
      })
    );
  };

  const settlePartnerFortnight = (
    yearMonth: string,
    fortnight: 1 | 2 | 'all',
    paid: boolean
  ): number => {
    const todayLocal = getLocalDateString();
    let affectedCount = 0;

    markDirty('partner_overrides');
    setOrders((prev) =>
      prev.map((o) => {
        if (o.source !== 'partner_excel' || o.orderStatus === 'cancelled') return o;
        if (!o.scheduledDate || !o.scheduledDate.startsWith(yearMonth)) return o;

        const dayNum = parseInt(o.scheduledDate.split('-')[2] || '0', 10);
        const matchesFortnight =
          fortnight === 'all' ||
          (fortnight === 1 && dayNum >= 1 && dayNum <= 15) ||
          (fortnight === 2 && dayNum >= 16 && dayNum <= 31);

        if (!matchesFortnight) return o;
        if ((paid && o.paymentStatus === 'paid') || (!paid && o.paymentStatus !== 'paid')) {
          return o;
        }

        affectedCount += 1;
        return {
          ...o,
          paymentStatus: paid ? 'paid' : 'pending',
          paymentConfirmedByUser: paid,
          paidAt: paid ? todayLocal : undefined,
        };
      })
    );

    return affectedCount;
  };

  const addBlockedDate = (date: string, reason?: string) => {
    const newBlocked: BlockedDate = {
      id: `blk-${Date.now()}`,
      date,
      reason: reason?.trim() || 'Capacidade Esgotada',
    };
    markDirty('settings', 'public_settings');
    setSettings((prev) => ({
      ...prev,
      blockedDates: [...(prev.blockedDates || []), newBlocked],
    }));
  };

  const removeBlockedDate = (id: string) => {
    markDirty('settings', 'public_settings');
    setSettings((prev) => ({
      ...prev,
      blockedDates: (prev.blockedDates || []).filter((b) => b.id !== id),
    }));
  };

  const syncPartnerSpreadsheet = async (): Promise<{ success: boolean; count: number; message: string }> => {
    if (isSyncingRef.current) {
      return { success: true, count: 0, message: 'Sincronização em andamento...' };
    }
    isSyncingRef.current = true;
    setIsSyncingPartnerSpreadsheet(true);

    try {
      const authHeaders = await getAdminAuthHeaders({ 'Content-Type': 'application/json' });
      if (!authHeaders['Authorization']) {
        return { success: false, count: 0, message: 'Aguardando autenticação administrativa.' };
      }

      const res = await fetch('/api/partner/sync-onedrive', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ spreadsheetUrl: latestStateRef.current.settings.partnerSpreadsheetUrl }),
      });
      const data = await res.json();

      if (data.success && Array.isArray(data.orders)) {
        const liveOrders: Order[] = data.orders;
        const liveIds = new Set(liveOrders.map((o) => o.id));
        if (Array.isArray(data.calendarEvents)) {
          markDirty('partner_events');
          setPartnerEvents(data.calendarEvents);
        }

        let currentDeleted = latestStateRef.current.deletedOrderIds;
        try {
          const s = localStorage.getItem('ana_melo_deleted_order_ids_v1');
          if (s) currentDeleted = JSON.parse(s);
        } catch {}
        const deletedSet = new Set(currentDeleted);
        const cloudOverrides = partnerOverridesRef.current;

        setOrders((prev) => {
          const activeLive = liveOrders.filter((o) => !deletedSet.has(o.id));

          const mergedLive = activeLive.map((liveOrd) => {
            const existing = prev.find((p) => p.id === liveOrd.id);
            const override = cloudOverrides[liveOrd.id];

            if (override) {
              return applyPartnerOverrideToOrder(liveOrd, override);
            }

            if (existing) {
              if (existing.editedManually) {
                return {
                  ...liveOrd,
                  ...existing,
                  paymentStatus: existing.paymentConfirmedByUser ? existing.paymentStatus : 'pending',
                };
              }
              return {
                ...liveOrd,
                orderStatus: existing.orderStatus,
                paymentScheme: existing.paymentScheme ?? liveOrd.paymentScheme,
                depositAmount: existing.depositAmount ?? liveOrd.depositAmount,
                remainingAmount: existing.remainingAmount ?? liveOrd.remainingAmount,
                depositPaid: existing.depositPaid,
                remainingPaid: existing.remainingPaid,
                paymentStatus: existing.paymentConfirmedByUser ? existing.paymentStatus : 'pending',
                paymentConfirmedByUser: existing.paymentConfirmedByUser,
                paidAt: existing.paidAt,
                notes: liveOrd.notes || existing.notes,
              };
            }
            return liveOrd;
          });

          const nonPartnerOrders = prev.filter((o) => !liveIds.has(o.id) && o.source !== 'partner_excel');
          return [...mergedLive, ...nonPartnerOrders];
        });

        setLastSpreadsheetSync(new Date());

        return {
          success: true,
          count: liveOrders.length,
          message: `${liveOrders.length} encomendas sincronizadas diretamente da planilha do OneDrive!`,
        };
      }
    } catch (e) {
      console.warn('Erro ao chamar API do OneDrive:', e);
    } finally {
      isSyncingRef.current = false;
      setIsSyncingPartnerSpreadsheet(false);
    }

    return {
      success: false,
      count: 0,
      message: 'Não foi possível sincronizar com o OneDrive no momento.',
    };
  };

  // Sincroniza pedidos do site/WhatsApp salvos no Supabase
  const syncSupabaseOrders = async () => {
    const remoteOrders = await fetchOrdersFromSupabase();
    if (!remoteOrders) return;

    let currentDeleted = latestStateRef.current.deletedOrderIds;
    try {
      const s = localStorage.getItem('ana_melo_deleted_order_ids_v1');
      if (s) currentDeleted = JSON.parse(s);
    } catch {}
    const deletedSet = new Set(currentDeleted);

    const activeRemote = remoteOrders.filter((o) => !deletedSet.has(o.id));
    const remoteIds = new Set(activeRemote.map((o) => o.id));

    setOrders((prev) => {
      const localOnly = prev.filter((o) => !remoteIds.has(o.id));
      return [...activeRemote, ...localOnly];
    });
  };

  // Auto-sync em segundo plano:
  // - Na vitrine pública (/): puxa cardápio, sabores e configurações públicas do Supabase
  // - No painel /admin autenticado: puxa TUDO (estoque, receitas, financeiro, tarefas, pedidos, parceiro)
  useEffect(() => {
    if (!isClient) return;

    const isAdminArea = () =>
      typeof window !== 'undefined' &&
      window.location.pathname.startsWith('/admin') &&
      window.location.pathname !== '/admin/login';

    const runSync = async () => {
      if (isAdminArea()) {
        await pullFromCloud();
        void syncSupabaseOrders();
        void syncPartnerSpreadsheet();
      } else {
        await syncPublicCloudState();
      }
    };

    const initialTimer = setTimeout(() => {
      void runSync();
    }, 400);

    const interval = setInterval(() => {
      if (isAdminArea()) {
        void runSync();
      }
    }, 30000);

    const handleFocus = () => {
      void runSync();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runSync();
      } else {
        // Garante envio imediato de qualquer alteração pendente ao minimizar/sair da aba
        void flushCloudWrites();
      }
    };
    const handlePageHide = () => {
      void flushCloudWrites();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibility);

    // Sincronização em TEMPO REAL (Supabase Realtime):
    // Qualquer alteração feita no PC aparece instantaneamente no celular (e vice-versa)
    const applyRealtimeStateRow = (key: StoreStateKey, data: unknown) => {
      if (!canHydrateKey(key) || data === undefined || data === null) return;
      switch (key) {
        case 'categories':
          if (Array.isArray(data)) setCategories(data as Category[]);
          break;
        case 'products':
          if (Array.isArray(data)) setProducts(data as Product[]);
          break;
        case 'custom_options':
          if (Array.isArray(data)) setCustomOptions(data as CustomOrderOption[]);
          break;
        case 'public_settings':
          if (!isAdminArea() && typeof data === 'object') {
            const pub = data as Partial<PublicStoreSettings>;
            setSettings((prev) => ({
              ...prev,
              ...pub,
              blockedDates: pub.blockedDates ?? prev.blockedDates,
            }));
          }
          break;
        case 'settings':
          if (isAdminArea() && typeof data === 'object') {
            const remoteSettings = data as Partial<StoreSettings>;
            setSettings((prev) => ({
              ...initialSettings,
              ...prev,
              ...remoteSettings,
              blockedDates: remoteSettings.blockedDates ?? prev.blockedDates,
            }));
          }
          break;
        case 'ingredients':
          if (isAdminArea() && Array.isArray(data)) setIngredients(data as Ingredient[]);
          break;
        case 'recipes':
          if (isAdminArea() && Array.isArray(data)) setRecipes(data as Recipe[]);
          break;
        case 'transactions':
          if (isAdminArea() && Array.isArray(data)) setTransactions(data as FinancialTransaction[]);
          break;
        case 'production_tasks':
          if (isAdminArea() && Array.isArray(data)) setProductionTasks(data as ProductionTask[]);
          break;
        case 'partner_events':
          if (isAdminArea() && Array.isArray(data)) setPartnerEvents(data as PartnerCalendarEvent[]);
          break;
        case 'partner_overrides':
          if (isAdminArea() && typeof data === 'object') {
            const remotePayload = data as PartnerOverridesPayload;
            const remoteOverrides = remotePayload.overrides || {};
            const remoteDeleted = Array.isArray(remotePayload.deletedOrderIds)
              ? remotePayload.deletedOrderIds
              : [];
            partnerOverridesRef.current = remoteOverrides;
            try {
              localStorage.setItem('ana_melo_partner_overrides_v1', JSON.stringify(remoteOverrides));
              localStorage.setItem('ana_melo_deleted_order_ids_v1', JSON.stringify(remoteDeleted));
            } catch {}
            setDeletedOrderIds(remoteDeleted);
            const deletedSet = new Set(remoteDeleted);
            setOrders((prev) =>
              prev
                .filter((o) => !deletedSet.has(o.id))
                .map((o) =>
                  o.source === 'partner_excel' ? applyPartnerOverrideToOrder(o, remoteOverrides[o.id]) : o
                )
            );
          }
          break;
      }
      setLastCloudSyncAt(new Date());
      setCloudSyncState('synced');
    };

    const client = supabase;
    const realtimeChannel =
      client && isSupabaseConfigured
        ? client
            .channel('ana-melo-realtime-sync')
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'store_state' },
              (payload) => {
                const row = payload.new as { key?: StoreStateKey; data?: unknown } | undefined;
                if (row?.key) {
                  applyRealtimeStateRow(row.key, row.data);
                }
              }
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'site_orders' },
              () => {
                if (isAdminArea()) {
                  void syncSupabaseOrders();
                }
              }
            )
            .subscribe()
        : null;

    // Quando o admin faz login, dispara sincronização imediatamente
    let authSub: { unsubscribe: () => void } | null = null;
    if (client && isSupabaseConfigured) {
      const { data } = client.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_IN') {
          setTimeout(() => {
            if (isAdminArea()) {
              void runSync();
            }
          }, 300);
        }
      });
      authSub = data.subscription;
    }

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibility);
      authSub?.unsubscribe();
      if (client && realtimeChannel) {
        void client.removeChannel(realtimeChannel);
      }
    };
  }, [isClient, settings.partnerSpreadsheetUrl]);

  // Funções de Transações Financeiras
  const addTransaction = (tx: Omit<FinancialTransaction, 'id'>) => {
    const newTx: FinancialTransaction = { ...tx, id: `tr-${Date.now()}` };
    markDirty('transactions');
    setTransactions((prev) => [newTx, ...prev]);
  };

  const deleteTransaction = (id: string) => {
    markDirty('transactions');
    setTransactions((prev) => prev.filter((t) => t.id !== id));
  };

  // Funções do To-Do Semanal de Produção
  const addProductionTask = (
    task: Omit<ProductionTask, 'id' | 'createdAt' | 'completed'> & { completed?: boolean }
  ) => {
    const newTask: ProductionTask = {
      ...task,
      group: task.group?.trim() || '',
      title: task.title.trim(),
      completed: task.completed ?? false,
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    if (!newTask.title) return;
    markDirty('production_tasks');
    setProductionTasks((prev) => [...prev, newTask]);
  };

  const addProductionTasksBulk = (
    tasks: Array<Omit<ProductionTask, 'id' | 'createdAt' | 'completed'> & { completed?: boolean }>
  ) => {
    const now = Date.now();
    const newTasks: ProductionTask[] = tasks
      .filter((t) => t.title.trim().length > 0)
      .map((t, idx) => ({
        ...t,
        group: t.group?.trim() || '',
        title: t.title.trim(),
        completed: t.completed ?? false,
        id: `task-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date(now + idx).toISOString(),
      }));
    if (newTasks.length === 0) return;
    markDirty('production_tasks');
    setProductionTasks((prev) => [...prev, ...newTasks]);
  };

  const toggleProductionTask = (id: string) => {
    markDirty('production_tasks');
    setProductionTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  };

  const updateProductionTask = (id: string, updates: Partial<Omit<ProductionTask, 'id'>>) => {
    markDirty('production_tasks');
    setProductionTasks((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        return {
          ...t,
          ...updates,
          group: updates.group !== undefined ? updates.group.trim() : t.group,
          title: updates.title !== undefined ? updates.title.trim() : t.title,
        };
      })
    );
  };

  const deleteProductionTask = (id: string) => {
    markDirty('production_tasks');
    setProductionTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const clearCompletedProductionTasks = (dates?: string[]) => {
    markDirty('production_tasks');
    setProductionTasks((prev) =>
      prev.filter((t) => {
        if (!t.completed) return true;
        if (dates && dates.length > 0) {
          return !dates.includes(t.date);
        }
        return false;
      })
    );
  };

  // Registra em memória um pedido já validado e persistido no servidor (/api/orders/confirm)
  const registerVerifiedOrder = (order: Order) => {
    setOrders((prev) => {
      if (prev.some((o) => o.id === order.id)) return prev;
      return [order, ...prev];
    });
  };

  // Funções do Carrinho
  const addToCart = (
    item: Omit<OrderItem, 'id'>,
    options?: { startAt?: 'cart' | 'details' | 'payment' }
  ) => {
    const safeQty = Math.max(1, Math.min(100, Math.floor(Number(item.quantity) || 1)));
    const safeUnit = Math.max(0.01, Math.round((Number(item.unitPrice) || 0) * 100) / 100);
    const safeTotal = Math.round(safeUnit * safeQty * 100) / 100;
    const newItem: OrderItem = {
      ...item,
      quantity: safeQty,
      unitPrice: safeUnit,
      totalPrice: safeTotal,
      id: `cart-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    };
    setCart((prev) => [...prev, newItem]);
    setCartCheckoutStep(options?.startAt ?? 'cart');
    setIsCartOpen(true);
  };

  const removeFromCart = (itemId: string) => {
    setCart((prev) => prev.filter((i) => i.id !== itemId));
  };

  const updateCartQuantity = (itemId: string, qty: number) => {
    const safeQty = Math.floor(Number(qty) || 0);
    if (safeQty <= 0) {
      removeFromCart(itemId);
      return;
    }
    const clampedQty = Math.min(100, safeQty);
    setCart((prev) =>
      prev.map((i) => {
        if (i.id !== itemId) return i;
        return {
          ...i,
          quantity: clampedQty,
          totalPrice: Math.round(i.unitPrice * clampedQty * 100) / 100,
        };
      })
    );
  };

  const clearCart = () => {
    setCart([]);
  };

  const cartTotal = cart.reduce((sum, item) => sum + item.totalPrice, 0);

  const openCustomizer = (product: Product) => {
    setCustomizingProduct(product);
    setIsCustomModalOpen(true);
  };

  return (
    <StoreContext.Provider
      value={{
        settings,
        updateSettings,
        categories,
        addCategory,
        updateCategory,
        deleteCategory,
        products,
        addProduct,
        updateProduct,
        deleteProduct,
        customOptions,
        addCustomOption,
        updateCustomOption,
        deleteCustomOption,
        ingredients,
        addIngredient,
        updateIngredient,
        deleteIngredient,
        adjustStock,
        consumeStockBatch,
        recipes,
        saveRecipe,
        deleteRecipe,
        orders,
        partnerEvents,
        addOrder,
        registerVerifiedOrder,
        updateOrder,
        updateOrderStatus,
        deleteOrder,
        markOrderPaymentStatus,
        markOrderDepositPaid,
        markOrderRemainingPaid,
        settlePartnerFortnight,
        syncPartnerSpreadsheet,
        isSyncingPartnerSpreadsheet,
        lastSpreadsheetSync,
        cloudSyncState,
        lastCloudSyncAt,
        cloudSyncError,
        pullFromCloud,
        pushAllLocalToCloud,
        addBlockedDate,
        removeBlockedDate,
        transactions,
        addTransaction,
        deleteTransaction,
        productionTasks,
        addProductionTask,
        addProductionTasksBulk,
        toggleProductionTask,
        updateProductionTask,
        deleteProductionTask,
        clearCompletedProductionTasks,
        cart,
        addToCart,
        removeFromCart,
        updateCartQuantity,
        clearCart,
        cartTotal,
        isCartOpen,
        setIsCartOpen,
        cartCheckoutStep,
        setCartCheckoutStep,
        isCustomModalOpen,
        setIsCustomModalOpen,
        customizingProduct,
        openCustomizer,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore deve ser usado dentro de um StoreProvider');
  }
  return context;
}
