'use client';

import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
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
  TransactionStockItem,
  StoreSettings,
  BlockedDate,
  PartnerCalendarEvent,
  ProductionTask,
  CustomerProfile,
  CustomerAnniversaryEvent,
  CustomerEventStatus,
  CustomerEventType,
  GalleryPhoto,
  OrderStockDeductionItem,
  StockMovement,
  StockMovementType,
  WasteReason,
  InventorySession,
  InventorySessionItem,
  ShoppingListItem,
  FinancialPlan,
  InvestmentGoal,
  Quote,
} from '@/types';
import { DEFAULT_FINANCIAL_PLAN } from '@/lib/financial-planning';
import {
  buildOrderPayloadFromQuote,
  generateQuoteNumber,
  generateQuoteToken,
} from '@/lib/quotes';
import {
  getLocalDateString,
  getPartnerIgnoredDatesSet,
  isImmediateOrder,
  isNonOrderCalendarEvent,
  isScheduledOrder,
} from '@/lib/utils';
import {
  WASTE_REASON_LABELS,
  calculateIngredientsForRecipeDemands,
  calculateIngredientsForSingleRecipe,
  extractRecipeDemandsFromOrder,
  findRecipeForProduct,
} from '@/lib/stock-engine';
import {
  DEFAULT_LOYALTY_REMINDER_DAYS,
  backfillCustomersFromOrders,
  buildLoyaltyWhatsAppMessage,
  getEventUpcomingInfo,
  hasValidPhone,
  isEligibleLoyaltyOrder,
  mergeOrderIntoCustomers,
  mergeRegisteredAccountsIntoCustomers,
  normalizePhoneDigits,
} from '@/lib/loyalty';
import { fetchRegisteredCustomerAccountsForAdmin } from '@/lib/customer-auth';
import { getAdminAuthHeaders } from '@/lib/auth-headers';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  fetchOrdersFromSupabase,
  upsertOrderInSupabase,
  upsertOrdersBatchInSupabase,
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

const INITIAL_MOCK_ORDER_IDS = new Set(initialOrders.map((o) => o.id));

/** Identifica pedidos importados automaticamente da planilha do parceiro (OneDrive) */
function isExcelPartnerOrder(order: { id: string }): boolean {
  return order.id.startsWith('ord-partner-') || order.id.startsWith('partner-');
}

/** Gera assinatura normalizada do conteúdo da célula do Excel para distinguir mudança de evento na mesma data */
function getPartnerOrderSignature(
  order: Pick<Order, 'partnerInfo' | 'notes' | 'customerName'>
): string {
  const raw = order.partnerInfo?.rawText || order.notes || order.customerName || '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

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
    partnerPayoutId: override.partnerPayoutId ?? order.partnerPayoutId,
    partnerPayoutLabel: override.partnerPayoutLabel ?? order.partnerPayoutLabel,
    stockDeducted: override.stockDeducted ?? order.stockDeducted,
    stockDeductedAt: override.stockDeductedAt ?? order.stockDeductedAt,
    stockDeductedItems: override.stockDeductedItems ?? order.stockDeductedItems,
    stockMissingRecipes: override.stockMissingRecipes ?? order.stockMissingRecipes,
  };
}

function isPartnerOrderModified(order: Order): boolean {
  return Boolean(
    order.editedManually ||
      order.paymentConfirmedByUser ||
      order.orderStatus !== 'received' ||
      order.depositPaid ||
      order.remainingPaid ||
      order.stockDeducted
  );
}

function collectPartnerOverrides(
  ordersList: Order[],
  existingOverrides: Record<string, PartnerOrderOverride>,
  deletedIds: string[],
  deletedSignatures: Record<string, string> = {}
): PartnerOverridesPayload {
  const nextOverrides: Record<string, PartnerOrderOverride> = { ...existingOverrides };
  for (const ord of ordersList) {
    if (!isExcelPartnerOrder(ord)) continue;
    if (isPartnerOrderModified(ord)) {
      nextOverrides[ord.id] = extractPartnerOverride(ord);
    } else if (nextOverrides[ord.id]) {
      nextOverrides[ord.id] = extractPartnerOverride(ord);
    }
  }
  const uniqueDeleted = Array.from(new Set(deletedIds));
  const cleanSignatures: Record<string, string> = {};
  for (const id of uniqueDeleted) {
    if (deletedSignatures[id]) {
      cleanSignatures[id] = deletedSignatures[id];
    }
  }
  return {
    overrides: nextOverrides,
    deletedOrderIds: uniqueDeleted,
    deletedPartnerSignatures: cleanSignatures,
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
  saveSettingsNow: (newSettings: Partial<StoreSettings>) => Promise<{ ok: boolean; error?: string }>;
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
  stockMovements: StockMovement[];
  inventorySessions: InventorySession[];
  shoppingList: ShoppingListItem[];
  addIngredient: (ing: Omit<Ingredient, 'id' | 'costPerUnit'>) => void;
  addIngredientsBatch: (items: Array<Omit<Ingredient, 'id' | 'costPerUnit'>>) => number;
  updateIngredient: (id: string, updates: Partial<Ingredient>) => void;
  deleteIngredient: (id: string) => void;
  adjustStock: (id: string, deltaQuantity: number, reason: string) => void;
  consumeStockBatch: (
    items: Array<{ ingredientId: string; quantity: number }>,
    reason?: string
  ) => void;
  applyPurchaseToStock: (items: TransactionStockItem[]) => TransactionStockItem[];
  reconcilePurchaseStockEdit: (
    previousItems: TransactionStockItem[],
    nextItems: TransactionStockItem[]
  ) => TransactionStockItem[];
  revertPurchaseFromStock: (items: TransactionStockItem[]) => void;
  registerReadyProductionBatch: (
    productId: string,
    producedQuantity: number,
    options?: { recipeId?: string; deductIngredients?: boolean; notes?: string }
  ) => {
    newProductStock: number;
    deductedItems: OrderStockDeductionItem[];
    totalEstimatedCost: number;
  };
  registerStockWaste: (params: {
    mode: 'ingredient' | 'recipe' | 'ready_product';
    ingredientId?: string;
    recipeId?: string;
    productId?: string;
    quantity: number;
    wasteReason: WasteReason;
    notes?: string;
    alsoDeductReadyStock?: boolean;
  }) => {
    affectedIngredientsCount: number;
    totalEstimatedCost: number;
  };
  revertStockMovement: (movementId: string) => boolean;
  applyInventoryCount: (
    countedByIngredientId: Record<string, number>,
    notes?: string
  ) => InventorySession | null;
  addShoppingItem: (
    item: Omit<ShoppingListItem, 'id' | 'checked' | 'createdAt' | 'checkedAt'>
  ) => ShoppingListItem;
  addShoppingItemsBatch: (
    items: Array<Omit<ShoppingListItem, 'id' | 'checked' | 'createdAt' | 'checkedAt'>>
  ) => number;
  toggleShoppingItem: (id: string) => void;
  updateShoppingItem: (
    id: string,
    updates: Partial<Pick<ShoppingListItem, 'name' | 'quantityLabel' | 'category' | 'notes'>>
  ) => void;
  deleteShoppingItem: (id: string) => void;
  clearCheckedShoppingItems: () => number;

  // Receitas & Fichas Técnicas por Sabor / Produto
  recipes: Recipe[];
  saveRecipe: (recipe: Recipe) => void;
  deleteRecipe: (id: string) => void;

  // Pedidos & Kanban & Calendário
  orders: Order[];
  partnerEvents: PartnerCalendarEvent[];
  addOrder: (
    orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt'>,
    loyaltyOptions?: { eventLabel?: string; eventType?: CustomerEventType }
  ) => Order;
  registerVerifiedOrder: (order: Order) => void;
  updateOrder: (id: string, updates: Partial<Omit<Order, 'id'>>) => void;
  updateOrderStatus: (
    id: string,
    status: OrderStatus
  ) => {
    stockDeductedCount: number;
    stockRevertedCount: number;
    missingRecipes: string[];
    estimatedCost: number;
  };
  deleteOrder: (id: string) => void;
  markOrderPaymentStatus: (id: string, paymentStatus: PaymentStatus) => void;
  markOrderDepositPaid: (id: string, depositPaid: boolean) => void;
  markOrderRemainingPaid: (id: string, remainingPaid: boolean) => void;
  settlePartnerFortnight: (yearMonth: string, fortnight: 1 | 2 | 'all', paid: boolean) => number;
  settlePartnerOrders: (
    orderIds: string[],
    options: { paid: boolean; paidAt?: string; payoutId?: string; payoutLabel?: string }
  ) => number;
  syncPartnerSpreadsheet: () => Promise<{ success: boolean; count: number; message: string }>;
  isSyncingPartnerSpreadsheet: boolean;
  lastSpreadsheetSync: Date | null;
  hiddenPartnerOrdersCount: number;
  restoreHiddenPartnerOrders: () => Promise<void>;

  // Sincronização em Nuvem (Supabase)
  cloudSyncState: CloudSyncState;
  lastCloudSyncAt: Date | null;
  cloudSyncError: string | null;
  pullFromCloud: () => Promise<{ success: boolean; message: string }>;
  pushAllLocalToCloud: () => Promise<{ success: boolean; message: string }>;

  // Prazos e Bloqueios de Calendário
  addBlockedDate: (date: string, reason?: string, ignorePartnerOrders?: boolean) => void;
  removeBlockedDate: (id: string) => void;

  // Financeiro
  transactions: FinancialTransaction[];
  addTransaction: (tx: Omit<FinancialTransaction, 'id'>) => void;
  addTransactionsBatch: (txs: Array<Omit<FinancialTransaction, 'id'>>) => FinancialTransaction[];
  updateTransaction: (id: string, updates: Partial<Omit<FinancialTransaction, 'id'>>) => void;
  settleTransactions: (ids: string[], options: { paid: boolean; paidAt?: string }) => number;
  deleteTransaction: (id: string) => void;
  deleteTransactionsBatch: (ids: string[]) => void;

  // Planejamento Estratégico, Potes & Investimentos
  financialPlan: FinancialPlan;
  updateFinancialPlan: (updates: Partial<FinancialPlan>) => void;
  addInvestmentGoal: (goal: Omit<InvestmentGoal, 'id' | 'createdAt' | 'status'>) => void;
  updateInvestmentGoal: (id: string, updates: Partial<Omit<InvestmentGoal, 'id'>>) => void;
  deleteInvestmentGoal: (id: string) => void;

  // Orçamentos & Propostas CRM
  quotes: Quote[];
  addQuote: (
    quote: Omit<Quote, 'id' | 'quoteNumber' | 'publicToken' | 'createdAt' | 'updatedAt'> & {
      quoteNumber?: string;
      publicToken?: string;
    }
  ) => Quote;
  updateQuote: (id: string, updates: Partial<Omit<Quote, 'id' | 'createdAt'>>) => void;
  deleteQuote: (id: string) => void;
  duplicateQuote: (id: string) => Quote | null;
  convertQuoteToOrder: (id: string) => Order | null;

  // To-Do Semanal de Produção
  productionTasks: ProductionTask[];
  addProductionTask: (task: Omit<ProductionTask, 'id' | 'createdAt' | 'completed'> & { completed?: boolean }) => void;
  addProductionTasksBulk: (tasks: Array<Omit<ProductionTask, 'id' | 'createdAt' | 'completed'> & { completed?: boolean }>) => void;
  toggleProductionTask: (id: string) => void;
  updateProductionTask: (id: string, updates: Partial<Omit<ProductionTask, 'id'>>) => void;
  deleteProductionTask: (id: string) => void;
  clearCompletedProductionTasks: (dates?: string[]) => void;

  // Base de Clientes & Fidelidade (Datas Comemorativas)
  customers: CustomerProfile[];
  addCustomer: (data: {
    name: string;
    phone: string;
    notes?: string;
    initialEvent?: Omit<CustomerAnniversaryEvent, 'id'>;
  }) => CustomerProfile;
  updateCustomer: (id: string, updates: Partial<Omit<CustomerProfile, 'id'>>) => void;
  deleteCustomer: (id: string) => void;
  addCustomerEvent: (customerId: string, event: Omit<CustomerAnniversaryEvent, 'id'>) => void;
  updateCustomerEvent: (
    customerId: string,
    eventId: string,
    updates: Partial<Omit<CustomerAnniversaryEvent, 'id'>>
  ) => void;
  deleteCustomerEvent: (customerId: string, eventId: string) => void;
  markCustomerEventStatus: (
    customerId: string,
    eventId: string,
    status: CustomerEventStatus,
    targetYear: number,
    channel?: 'baileys' | 'whatsapp_manual'
  ) => void;
  importCustomersFromOrdersHistory: () => number;
  sendLoyaltyReminderViaBaileys: (
    customer: CustomerProfile,
    event: CustomerAnniversaryEvent,
    targetYear: number,
    customMessage?: string
  ) => Promise<{ success: boolean; error?: string }>;

  // Galeria de Fotos do Ateliê (pública na loja)
  galleryPhotos: GalleryPhoto[];
  addGalleryPhoto: (photo: Omit<GalleryPhoto, 'id' | 'createdAt'>) => void;
  addGalleryPhotosBulk: (photos: Array<Omit<GalleryPhoto, 'id' | 'createdAt'>>) => void;
  updateGalleryPhoto: (id: string, updates: Partial<Omit<GalleryPhoto, 'id'>>) => void;
  deleteGalleryPhoto: (id: string) => void;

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
  const pathname = usePathname();
  const isAdminRoute = Boolean(
    pathname && pathname.startsWith('/admin') && pathname !== '/admin/login'
  );

  const [isClient, setIsClient] = useState(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);

  const [settings, setSettings] = useState<StoreSettings>(initialSettings);
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [customOptions, setCustomOptions] = useState<CustomOrderOption[]>(initialCustomOptions);
  const [ingredients, setIngredients] = useState<Ingredient[]>(initialIngredients);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [inventorySessions, setInventorySessions] = useState<InventorySession[]>([]);
  const [shoppingList, setShoppingList] = useState<ShoppingListItem[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [partnerEvents, setPartnerEvents] = useState<PartnerCalendarEvent[]>([]);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>(initialTransactions);
  const [financialPlan, setFinancialPlan] = useState<FinancialPlan>(DEFAULT_FINANCIAL_PLAN);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [productionTasks, setProductionTasks] = useState<ProductionTask[]>(initialProductionTasks);
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhoto[]>([]);
  const autoSentLoyaltyIdsRef = useRef<Set<string>>(new Set());

  // Carrinho e Modais
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartCheckoutStep, setCartCheckoutStep] = useState<'cart' | 'details' | 'payment'>('cart');
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);

  // Sincronização Planilha Parceiro (OneDrive)
  const [deletedOrderIds, setDeletedOrderIds] = useState<string[]>([]);
  const [hiddenPartnerOrdersCount, setHiddenPartnerOrdersCount] = useState<number>(0);
  const [isSyncingPartnerSpreadsheet, setIsSyncingPartnerSpreadsheet] = useState<boolean>(false);
  const [lastSpreadsheetSync, setLastSpreadsheetSync] = useState<Date | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const deletedPartnerSignaturesRef = useRef<Record<string, string>>({});

  // Sincronização Completa em Nuvem (Supabase `store_state` + `site_orders`)
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>(
    isSupabaseConfigured ? 'idle' : 'offline'
  );
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<Date | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);

const DIRTY_KEYS_STORAGE = 'ana_melo_dirty_keys_v1';
const DIRTY_ORDERS_STORAGE = 'ana_melo_dirty_orders_v1';

function readStorageStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeStorageStringArray(key: string, values: Iterable<string>) {
  try {
    const arr = Array.from(new Set(values));
    if (arr.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(arr));
    }
  } catch {}
}

  // Filas de escrita com retry (nunca descarta gravações se a internet oscilar ou se der F5 antes de confirmar)
  const dirtyKeysRef = useRef<Set<StoreStateKey>>(new Set());
  const persistedDirtyKeysRef = useRef<Set<StoreStateKey>>(new Set());
  const pendingWritesRef = useRef<Map<StoreStateKey, unknown>>(new Map());
  const pendingOrderUpsertsRef = useRef<Map<string, Order>>(new Map());
  const pendingOrderDeletesRef = useRef<Set<string>>(new Set());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFlushingRef = useRef<boolean>(false);
  const activeFlushPromiseRef = useRef<Promise<boolean> | null>(null);

  // Timestamps das últimas escritas locais (protege edições recentes contra sobrescrita por fetch atrasado)
  const lastLocalWriteByKeyRef = useRef<Partial<Record<StoreStateKey, number>>>({});
  const lastLocalOrderWriteRef = useRef<Record<string, number>>({});
  const partnerOverridesRef = useRef<Record<string, PartnerOrderOverride>>({});
  const isPullingCloudRef = useRef<boolean>(false);

  const latestStateRef = useRef({
    settings,
    categories,
    products,
    customOptions,
    ingredients,
    stockMovements,
    inventorySessions,
    shoppingList,
    recipes,
    orders,
    partnerEvents,
    transactions,
    financialPlan,
    quotes,
    productionTasks,
    customers,
    galleryPhotos,
    deletedOrderIds,
    isAdminRoute,
  });

  latestStateRef.current = {
    settings,
    categories,
    products,
    customOptions,
    ingredients,
    stockMovements,
    inventorySessions,
    shoppingList,
    recipes,
    orders,
    partnerEvents,
    transactions,
    financialPlan,
    quotes,
    productionTasks,
    customers,
    galleryPhotos,
    deletedOrderIds,
    isAdminRoute,
  };

  // Monitora a sessão real do Supabase Auth (garante que Realtime e Sync reiniciem autenticados após login!)
  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) return;
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (active) setAuthUserId(session?.user?.id || null);
      })
      .catch(() => {
        if (active) setAuthUserId(null);
      });

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setAuthUserId(session?.user?.id || null);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const markDirty = (...keys: StoreStateKey[]) => {
    for (const key of keys) {
      dirtyKeysRef.current.add(key);
      persistedDirtyKeysRef.current.add(key);
    }
    writeStorageStringArray(DIRTY_KEYS_STORAGE, persistedDirtyKeysRef.current);
  };

  const clearPersistedDirtyKeys = (keys: StoreStateKey[]) => {
    for (const key of keys) {
      persistedDirtyKeysRef.current.delete(key);
    }
    writeStorageStringArray(DIRTY_KEYS_STORAGE, persistedDirtyKeysRef.current);
  };

  const syncPersistedDirtyOrders = () => {
    writeStorageStringArray(DIRTY_ORDERS_STORAGE, pendingOrderUpsertsRef.current.keys());
  };

  const scheduleRetry = () => {
    if (retryTimerRef.current) return;
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      void flushAllPendingWrites();
    }, 2500);
  };

  const flushAllPendingWrites = async (): Promise<boolean> => {
    if (!isSupabaseConfigured) return false;
    if (isFlushingRef.current && activeFlushPromiseRef.current) {
      return activeFlushPromiseRef.current;
    }

    const hasStateWrites = pendingWritesRef.current.size > 0;
    const hasOrderUpserts = pendingOrderUpsertsRef.current.size > 0;
    const hasOrderDeletes = pendingOrderDeletesRef.current.size > 0;
    if (!hasStateWrites && !hasOrderUpserts && !hasOrderDeletes) return true;

    const run = async (): Promise<boolean> => {
      isFlushingRef.current = true;
      setCloudSyncState('syncing');
      let allSucceeded = true;

      try {
        // 1. Gravar chaves pendentes de `store_state`
        if (pendingWritesRef.current.size > 0) {
          const snapshotEntries = Array.from(pendingWritesRef.current.entries());
          const batch = snapshotEntries.map(([key, data]) => ({ key, data }));
          const result = await upsertStoreStateBatch(batch);

          if (result.ok) {
            // Remove APENAS se não houve nova escrita mais recente para a mesma chave enquanto salvava
            const confirmedKeys: StoreStateKey[] = [];
            for (const [key, sentData] of snapshotEntries) {
              if (pendingWritesRef.current.get(key) === sentData) {
                pendingWritesRef.current.delete(key);
                confirmedKeys.push(key);
              }
            }
            if (confirmedKeys.length > 0) {
              clearPersistedDirtyKeys(confirmedKeys);
            }
          } else if (result.missingTable) {
            allSucceeded = false;
            setCloudSyncState('table_missing');
            setCloudSyncError('Tabela store_state ainda não foi criada no Supabase.');
          } else if (result.error?.includes('não autenticada')) {
            // Ainda não está logado no admin — mantém na fila sem exibir erro falso na vitrine
            allSucceeded = false;
          } else {
            allSucceeded = false;
            setCloudSyncState('error');
            setCloudSyncError(result.error || 'Sem conexão com o banco — tentando salvar novamente...');
            scheduleRetry();
          }
        }

        // 2. Gravar pedidos pendentes em `site_orders`
        if (pendingOrderUpsertsRef.current.size > 0) {
          const orderEntries = Array.from(pendingOrderUpsertsRef.current.entries());
          const ordersToSave = orderEntries.map(([, ord]) => ord);
          const orderRes =
            ordersToSave.length === 1
              ? await upsertOrderInSupabase(ordersToSave[0])
              : await upsertOrdersBatchInSupabase(ordersToSave);

          if (orderRes.ok) {
            for (const [id, sentOrder] of orderEntries) {
              if (pendingOrderUpsertsRef.current.get(id) === sentOrder) {
                pendingOrderUpsertsRef.current.delete(id);
              }
            }
            syncPersistedDirtyOrders();
          } else if (!orderRes.error?.includes('não autenticada')) {
            allSucceeded = false;
            setCloudSyncState('error');
            setCloudSyncError(orderRes.error || 'Erro ao salvar encomenda no banco — tentando novamente...');
            scheduleRetry();
          } else {
            allSucceeded = false;
          }
        }

        // 3. Processar exclusões pendentes em `site_orders`
        if (pendingOrderDeletesRef.current.size > 0) {
          const deleteIds = Array.from(pendingOrderDeletesRef.current);
          for (const id of deleteIds) {
            const delRes = await deleteOrderFromSupabase(id);
            if (delRes.ok) {
              pendingOrderDeletesRef.current.delete(id);
            } else if (!delRes.error?.includes('não autenticada')) {
              allSucceeded = false;
              setCloudSyncState('error');
              setCloudSyncError(delRes.error || 'Erro ao excluir encomenda no banco — tentando novamente...');
              scheduleRetry();
            } else {
              allSucceeded = false;
            }
          }
        }

        if (allSucceeded) {
          setCloudSyncState('synced');
          setLastCloudSyncAt(new Date());
          setCloudSyncError(null);
        }
      } finally {
        isFlushingRef.current = false;
        activeFlushPromiseRef.current = null;
        // Se chegaram novas escritas durante o flush em voo, dispara imediatamente
        if (
          allSucceeded &&
          (pendingWritesRef.current.size > 0 ||
            pendingOrderUpsertsRef.current.size > 0 ||
            pendingOrderDeletesRef.current.size > 0)
        ) {
          void flushAllPendingWrites();
        }
      }

      return allSucceeded;
    };

    activeFlushPromiseRef.current = run();
    return activeFlushPromiseRef.current;
  };

  const scheduleCloudWrite = (key: StoreStateKey, data: unknown) => {
    if (!isSupabaseConfigured) return;
    lastLocalWriteByKeyRef.current[key] = Date.now();
    pendingWritesRef.current.set(key, data);

    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
    }
    // Micro-batch de 20ms: agrupa settings + public_settings no mesmo request e salva instantaneamente!
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      void flushAllPendingWrites();
    }, 20);
  };

  const queueOrderUpsert = (order: Order) => {
    if (!isSupabaseConfigured) return;
    lastLocalOrderWriteRef.current[order.id] = Date.now();
    pendingOrderDeletesRef.current.delete(order.id);
    pendingOrderUpsertsRef.current.set(order.id, order);
    syncPersistedDirtyOrders();

    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
    }
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      void flushAllPendingWrites();
    }, 20);
  };

  const queueOrderDelete = (orderId: string) => {
    if (!isSupabaseConfigured) return;
    lastLocalOrderWriteRef.current[orderId] = Date.now();
    pendingOrderUpsertsRef.current.delete(orderId);
    pendingOrderDeletesRef.current.add(orderId);
    syncPersistedDirtyOrders();

    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
    }
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      void flushAllPendingWrites();
    }, 20);
  };

  // Carregamento inicial do localStorage (cache rápido instantâneo)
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
          if (isExcelPartnerOrder(o) && isNonOrderCalendarEvent(rawLabel)) {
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
              isExcelPartnerOrder(o) &&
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
            isExcelPartnerOrder(o) && !o.paymentConfirmedByUser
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

      const savedCustomers = localStorage.getItem('ana_melo_customers_v1');
      if (savedCustomers) {
        const parsedCust = JSON.parse(savedCustomers);
        if (Array.isArray(parsedCust)) {
          setCustomers(parsedCust);
        }
      }

      const savedGallery = localStorage.getItem('ana_melo_gallery_v1');
      if (savedGallery) {
        const parsedGallery = JSON.parse(savedGallery);
        if (Array.isArray(parsedGallery)) {
          setGalleryPhotos(parsedGallery);
        }
      }

      const savedStockMovements = localStorage.getItem('ana_melo_stock_movements_v1');
      if (savedStockMovements) {
        const parsedMov = JSON.parse(savedStockMovements);
        if (Array.isArray(parsedMov)) {
          setStockMovements(parsedMov);
        }
      }

      const savedInventorySessions = localStorage.getItem('ana_melo_inventory_sessions_v1');
      if (savedInventorySessions) {
        const parsedInv = JSON.parse(savedInventorySessions);
        if (Array.isArray(parsedInv)) {
          setInventorySessions(parsedInv);
        }
      }

      const savedShoppingList = localStorage.getItem('ana_melo_shopping_list_v1');
      if (savedShoppingList) {
        const parsedShop = JSON.parse(savedShoppingList);
        if (Array.isArray(parsedShop)) {
          setShoppingList(parsedShop);
        }
      }

      const savedFinancialPlan = localStorage.getItem('ana_melo_financial_plan_v1');
      if (savedFinancialPlan) {
        const parsedPlan = JSON.parse(savedFinancialPlan);
        if (parsedPlan && typeof parsedPlan === 'object') {
          setFinancialPlan({
            ...DEFAULT_FINANCIAL_PLAN,
            ...parsedPlan,
            investments: Array.isArray(parsedPlan.investments) ? parsedPlan.investments : [],
          });
        }
      }

      const savedQuotes = localStorage.getItem('ana_melo_quotes_v1');
      if (savedQuotes) {
        const parsedQuotes = JSON.parse(savedQuotes);
        if (Array.isArray(parsedQuotes)) {
          setQuotes(parsedQuotes);
        }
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

      const savedPartnerSigs = localStorage.getItem('ana_melo_deleted_partner_sigs_v1');
      if (savedPartnerSigs) {
        const parsedSigs = JSON.parse(savedPartnerSigs);
        if (parsedSigs && typeof parsedSigs === 'object') {
          deletedPartnerSignaturesRef.current = parsedSigs;
        }
      }

      // Recupera eventuais gravações locais que ainda não tinham confirmado no Supabase antes de um F5 / fechamento de aba
      const persistedDirtyKeys = readStorageStringArray(DIRTY_KEYS_STORAGE) as StoreStateKey[];
      for (const k of persistedDirtyKeys) {
        persistedDirtyKeysRef.current.add(k);
        dirtyKeysRef.current.add(k);
      }

      const persistedDirtyOrderIds = readStorageStringArray(DIRTY_ORDERS_STORAGE);
      if (persistedDirtyOrderIds.length > 0 && savedOrders) {
        try {
          const parsedOrdersForRetry: Order[] = JSON.parse(savedOrders);
          const dirtySet = new Set(persistedDirtyOrderIds);
          for (const ord of parsedOrdersForRetry) {
            if (dirtySet.has(ord.id) && !isExcelPartnerOrder(ord)) {
              pendingOrderUpsertsRef.current.set(ord.id, ord);
              lastLocalOrderWriteRef.current[ord.id] = Date.now();
            }
          }
        } catch {}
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
    try {
      localStorage.setItem('ana_melo_products_v6', JSON.stringify(products));
    } catch {
      // Evita erro caso muitas fotos em base64 ultrapassem o limite do localStorage; nuvem continua intacta
    }
    if (dirtyKeysRef.current.has('products')) {
      dirtyKeysRef.current.delete('products');
      scheduleCloudWrite('products', products);
    }
  }, [products, isClient]);

  useEffect(() => {
    if (!isClient) return;
    try {
      localStorage.setItem('ana_melo_gallery_v1', JSON.stringify(galleryPhotos));
    } catch {}
    if (dirtyKeysRef.current.has('gallery')) {
      dirtyKeysRef.current.delete('gallery');
      scheduleCloudWrite('gallery', galleryPhotos);
    }
  }, [galleryPhotos, isClient]);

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
    try {
      localStorage.setItem('ana_melo_stock_movements_v1', JSON.stringify(stockMovements));
    } catch {}
    if (dirtyKeysRef.current.has('stock_movements')) {
      dirtyKeysRef.current.delete('stock_movements');
      scheduleCloudWrite('stock_movements', stockMovements);
    }
  }, [stockMovements, isClient]);

  useEffect(() => {
    if (!isClient) return;
    try {
      localStorage.setItem('ana_melo_inventory_sessions_v1', JSON.stringify(inventorySessions));
    } catch {}
    if (dirtyKeysRef.current.has('inventory_sessions')) {
      dirtyKeysRef.current.delete('inventory_sessions');
      scheduleCloudWrite('inventory_sessions', inventorySessions);
    }
  }, [inventorySessions, isClient]);

  useEffect(() => {
    if (!isClient) return;
    try {
      localStorage.setItem('ana_melo_shopping_list_v1', JSON.stringify(shoppingList));
    } catch {}
    if (dirtyKeysRef.current.has('shopping_list')) {
      dirtyKeysRef.current.delete('shopping_list');
      scheduleCloudWrite('shopping_list', shoppingList);
    }
  }, [shoppingList, isClient]);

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
      const payload = collectPartnerOverrides(
        orders,
        partnerOverridesRef.current,
        deletedOrderIds,
        deletedPartnerSignaturesRef.current
      );
      partnerOverridesRef.current = payload.overrides;
      deletedPartnerSignaturesRef.current = payload.deletedPartnerSignatures || {};
      try {
        localStorage.setItem('ana_melo_partner_overrides_v1', JSON.stringify(payload.overrides));
        localStorage.setItem(
          'ana_melo_deleted_partner_sigs_v1',
          JSON.stringify(deletedPartnerSignaturesRef.current)
        );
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
    try {
      localStorage.setItem('ana_melo_transactions_v5', JSON.stringify(transactions));
    } catch {}
    if (dirtyKeysRef.current.has('transactions')) {
      dirtyKeysRef.current.delete('transactions');
      scheduleCloudWrite('transactions', transactions);
    }
  }, [transactions, isClient]);

  useEffect(() => {
    if (!isClient) return;
    try {
      localStorage.setItem('ana_melo_financial_plan_v1', JSON.stringify(financialPlan));
    } catch {}
    if (dirtyKeysRef.current.has('financial_plan')) {
      dirtyKeysRef.current.delete('financial_plan');
      scheduleCloudWrite('financial_plan', financialPlan);
    }
  }, [financialPlan, isClient]);

  useEffect(() => {
    if (!isClient) return;
    try {
      localStorage.setItem('ana_melo_quotes_v1', JSON.stringify(quotes));
    } catch {}
    if (dirtyKeysRef.current.has('quotes')) {
      dirtyKeysRef.current.delete('quotes');
      scheduleCloudWrite('quotes', quotes);
    }
  }, [quotes, isClient]);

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
    localStorage.setItem('ana_melo_customers_v1', JSON.stringify(customers));
    if (dirtyKeysRef.current.has('customers')) {
      dirtyKeysRef.current.delete('customers');
      scheduleCloudWrite('customers', customers);
    }
  }, [customers, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_cart', JSON.stringify(cart));
  }, [cart, isClient]);

  // Evita sobrescrever com cache antigo logo após uma escrita local (< 6s) ou enquanto houver gravação pendente
  const canHydrateKey = (key: StoreStateKey) => {
    if (
      pendingWritesRef.current.has(key) ||
      dirtyKeysRef.current.has(key) ||
      persistedDirtyKeysRef.current.has(key)
    ) {
      return false;
    }
    const lastWrite = lastLocalWriteByKeyRef.current[key] || 0;
    return Date.now() - lastWrite > 6000;
  };

  const canHydrateOrder = (orderId: string) => {
    if (pendingOrderUpsertsRef.current.has(orderId) || pendingOrderDeletesRef.current.has(orderId)) {
      return false;
    }
    const lastWrite = lastLocalOrderWriteRef.current[orderId] || 0;
    return Date.now() - lastWrite > 8000;
  };

  // Sincronização pública (Vitrine da loja)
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
    if (rows.gallery?.data && Array.isArray(rows.gallery.data) && canHydrateKey('gallery')) {
      setGalleryPhotos(rows.gallery.data as GalleryPhoto[]);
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

  // Sincronização completa (Admin autenticado)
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
          message: 'Tabela store_state ainda não criada no Supabase.',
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

      if (pubRows.categories?.data && Array.isArray(pubRows.categories.data)) {
        if (canHydrateKey('categories')) setCategories(pubRows.categories.data as Category[]);
      } else if (safeJsonDiff(snapshot.categories, initialCategories)) {
        keysToAutoSeed.push({ key: 'categories', data: snapshot.categories });
      }

      if (pubRows.products?.data && Array.isArray(pubRows.products.data)) {
        if (canHydrateKey('products')) setProducts(pubRows.products.data as Product[]);
      } else if (safeJsonDiff(snapshot.products, initialProducts)) {
        keysToAutoSeed.push({ key: 'products', data: snapshot.products });
      }

      if (pubRows.gallery?.data && Array.isArray(pubRows.gallery.data)) {
        if (canHydrateKey('gallery')) setGalleryPhotos(pubRows.gallery.data as GalleryPhoto[]);
      } else if (snapshot.galleryPhotos.length > 0) {
        keysToAutoSeed.push({ key: 'gallery', data: snapshot.galleryPhotos });
      }

      if (pubRows.custom_options?.data && Array.isArray(pubRows.custom_options.data)) {
        if (canHydrateKey('custom_options')) setCustomOptions(pubRows.custom_options.data as CustomOrderOption[]);
      } else if (safeJsonDiff(snapshot.customOptions, initialCustomOptions)) {
        keysToAutoSeed.push({ key: 'custom_options', data: snapshot.customOptions });
      }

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

      if (privRows.ingredients?.data && Array.isArray(privRows.ingredients.data)) {
        if (canHydrateKey('ingredients')) setIngredients(privRows.ingredients.data as Ingredient[]);
      } else if (safeJsonDiff(snapshot.ingredients, initialIngredients)) {
        keysToAutoSeed.push({ key: 'ingredients', data: snapshot.ingredients });
      }

      if (privRows.stock_movements?.data && Array.isArray(privRows.stock_movements.data)) {
        if (canHydrateKey('stock_movements')) {
          setStockMovements(privRows.stock_movements.data as StockMovement[]);
        }
      } else if (snapshot.stockMovements.length > 0) {
        keysToAutoSeed.push({ key: 'stock_movements', data: snapshot.stockMovements });
      }

      if (privRows.inventory_sessions?.data && Array.isArray(privRows.inventory_sessions.data)) {
        if (canHydrateKey('inventory_sessions')) {
          setInventorySessions(privRows.inventory_sessions.data as InventorySession[]);
        }
      } else if (snapshot.inventorySessions.length > 0) {
        keysToAutoSeed.push({ key: 'inventory_sessions', data: snapshot.inventorySessions });
      }

      if (privRows.shopping_list?.data && Array.isArray(privRows.shopping_list.data)) {
        if (canHydrateKey('shopping_list')) {
          setShoppingList(privRows.shopping_list.data as ShoppingListItem[]);
        }
      } else if (snapshot.shoppingList.length > 0) {
        keysToAutoSeed.push({ key: 'shopping_list', data: snapshot.shoppingList });
      }

      if (privRows.recipes?.data && Array.isArray(privRows.recipes.data)) {
        if (canHydrateKey('recipes')) setRecipes(privRows.recipes.data as Recipe[]);
      } else if (snapshot.recipes.length > 0) {
        keysToAutoSeed.push({ key: 'recipes', data: snapshot.recipes });
      }

      if (privRows.transactions?.data && Array.isArray(privRows.transactions.data)) {
        if (canHydrateKey('transactions')) setTransactions(privRows.transactions.data as FinancialTransaction[]);
      } else if (safeJsonDiff(snapshot.transactions, initialTransactions)) {
        keysToAutoSeed.push({ key: 'transactions', data: snapshot.transactions });
      }

      if (privRows.financial_plan?.data && typeof privRows.financial_plan.data === 'object') {
        if (canHydrateKey('financial_plan')) {
          const remotePlan = privRows.financial_plan.data as Partial<FinancialPlan>;
          setFinancialPlan({
            ...DEFAULT_FINANCIAL_PLAN,
            ...remotePlan,
            investments: Array.isArray(remotePlan.investments) ? remotePlan.investments : [],
          });
        }
      } else if (safeJsonDiff(snapshot.financialPlan, DEFAULT_FINANCIAL_PLAN)) {
        keysToAutoSeed.push({ key: 'financial_plan', data: snapshot.financialPlan });
      }

      if (privRows.quotes?.data && Array.isArray(privRows.quotes.data)) {
        if (canHydrateKey('quotes')) setQuotes(privRows.quotes.data as Quote[]);
      } else if (snapshot.quotes.length > 0) {
        keysToAutoSeed.push({ key: 'quotes', data: snapshot.quotes });
      }

      if (privRows.production_tasks?.data && Array.isArray(privRows.production_tasks.data)) {
        if (canHydrateKey('production_tasks')) setProductionTasks(privRows.production_tasks.data as ProductionTask[]);
      } else if (safeJsonDiff(snapshot.productionTasks, initialProductionTasks)) {
        keysToAutoSeed.push({ key: 'production_tasks', data: snapshot.productionTasks });
      }

      if (privRows.customers?.data && Array.isArray(privRows.customers.data)) {
        if (canHydrateKey('customers')) setCustomers(privRows.customers.data as CustomerProfile[]);
      } else if (snapshot.customers.length > 0) {
        keysToAutoSeed.push({ key: 'customers', data: snapshot.customers });
      }

      if (privRows.partner_events?.data && Array.isArray(privRows.partner_events.data)) {
        if (canHydrateKey('partner_events')) setPartnerEvents(privRows.partner_events.data as PartnerCalendarEvent[]);
      } else if (snapshot.partnerEvents.length > 0) {
        keysToAutoSeed.push({ key: 'partner_events', data: snapshot.partnerEvents });
      }

      if (privRows.partner_overrides?.data && typeof privRows.partner_overrides.data === 'object') {
        if (canHydrateKey('partner_overrides')) {
          const remotePayload = privRows.partner_overrides.data as PartnerOverridesPayload;
          const remoteOverrides = remotePayload.overrides || {};
          const remoteDeleted = Array.isArray(remotePayload.deletedOrderIds)
            ? remotePayload.deletedOrderIds
            : [];
          const remoteSigs =
            remotePayload.deletedPartnerSignatures && typeof remotePayload.deletedPartnerSignatures === 'object'
              ? remotePayload.deletedPartnerSignatures
              : {};

          partnerOverridesRef.current = remoteOverrides;
          deletedPartnerSignaturesRef.current = remoteSigs;
          try {
            localStorage.setItem('ana_melo_partner_overrides_v1', JSON.stringify(remoteOverrides));
            localStorage.setItem('ana_melo_deleted_order_ids_v1', JSON.stringify(remoteDeleted));
            localStorage.setItem('ana_melo_deleted_partner_sigs_v1', JSON.stringify(remoteSigs));
          } catch {}

          setDeletedOrderIds(remoteDeleted);
          const deletedSet = new Set(remoteDeleted);
          setOrders((prev) =>
            prev
              .filter((o) => {
                if (!deletedSet.has(o.id)) return true;
                // Para pedidos da planilha, só mantém oculto se tiver assinatura correspondente
                if (isExcelPartnerOrder(o)) {
                  const sig = remoteSigs[o.id];
                  return !(sig && sig === getPartnerOrderSignature(o));
                }
                return false;
              })
              .map((o) =>
                isExcelPartnerOrder(o) ? applyPartnerOverrideToOrder(o, remoteOverrides[o.id]) : o
              )
          );
        }
      } else {
        const localPayload = collectPartnerOverrides(
          snapshot.orders,
          partnerOverridesRef.current,
          snapshot.deletedOrderIds,
          deletedPartnerSignaturesRef.current
        );
        if (
          Object.keys(localPayload.overrides).length > 0 ||
          localPayload.deletedOrderIds.length > 0
        ) {
          keysToAutoSeed.push({ key: 'partner_overrides', data: localPayload });
        }
      }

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
        message: 'Todos os dados estão sincronizados com a nuvem.',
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
      snap.deletedOrderIds,
      deletedPartnerSignaturesRef.current
    );
    partnerOverridesRef.current = partnerPayload.overrides;

    const batch: Array<{ key: StoreStateKey; data: unknown }> = [
      { key: 'categories', data: snap.categories },
      { key: 'products', data: snap.products },
      { key: 'gallery', data: snap.galleryPhotos },
      { key: 'custom_options', data: snap.customOptions },
      { key: 'settings', data: snap.settings },
      { key: 'public_settings', data: buildPublicSettings(snap.settings) },
      { key: 'ingredients', data: snap.ingredients },
      { key: 'stock_movements', data: snap.stockMovements },
      { key: 'inventory_sessions', data: snap.inventorySessions },
      { key: 'shopping_list', data: snap.shoppingList },
      { key: 'recipes', data: snap.recipes },
      { key: 'transactions', data: snap.transactions },
      { key: 'financial_plan', data: snap.financialPlan },
      { key: 'quotes', data: snap.quotes },
      { key: 'production_tasks', data: snap.productionTasks },
      { key: 'customers', data: snap.customers },
      { key: 'partner_overrides', data: partnerPayload },
      { key: 'partner_events', data: snap.partnerEvents },
    ];

    const now = Date.now();
    for (const item of batch) {
      lastLocalWriteByKeyRef.current[item.key] = now;
    }

    const res = await upsertStoreStateBatch(batch);

    // Também garante envio de encomendas manuais não-Excel para `site_orders`
    const manualOrdersToPush = snap.orders.filter(
      (o) => !isExcelPartnerOrder(o) && !INITIAL_MOCK_ORDER_IDS.has(o.id)
    );
    if (manualOrdersToPush.length > 0) {
      await upsertOrdersBatchInSupabase(manualOrdersToPush);
    }

    if (res.ok) {
      setCloudSyncState('synced');
      setLastCloudSyncAt(new Date());
      setCloudSyncError(null);
      return {
        success: true,
        message: 'Todos os dados foram salvos na nuvem!',
      };
    }

    setCloudSyncState(res.missingTable ? 'table_missing' : 'error');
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

  // Salvamento imediato e aguardado na nuvem (retorna sucesso real ou motivo exato do erro)
  const saveSettingsNow = async (
    newSettings: Partial<StoreSettings>
  ): Promise<{ ok: boolean; error?: string }> => {
    const nextSettings: StoreSettings = {
      ...latestStateRef.current.settings,
      ...newSettings,
    };

    const nowTs = Date.now();
    latestStateRef.current.settings = nextSettings;
    lastLocalWriteByKeyRef.current['settings'] = nowTs;
    lastLocalWriteByKeyRef.current['public_settings'] = nowTs;
    dirtyKeysRef.current.delete('settings');
    dirtyKeysRef.current.delete('public_settings');
    pendingWritesRef.current.delete('settings');
    pendingWritesRef.current.delete('public_settings');

    try {
      localStorage.setItem('ana_melo_settings_v7', JSON.stringify(nextSettings));
    } catch {}

    setSettings(nextSettings);

    if (!isSupabaseConfigured) {
      return { ok: true };
    }

    // Marca como pendente em disco até o Supabase confirmar (protege contra F5 durante o envio)
    markDirty('settings', 'public_settings');
    dirtyKeysRef.current.delete('settings');
    dirtyKeysRef.current.delete('public_settings');
    setCloudSyncState('syncing');

    const res = await upsertStoreStateBatch([
      { key: 'settings', data: nextSettings },
      { key: 'public_settings', data: buildPublicSettings(nextSettings) },
    ]);

    if (res.ok) {
      const doneTs = Date.now();
      lastLocalWriteByKeyRef.current['settings'] = doneTs;
      lastLocalWriteByKeyRef.current['public_settings'] = doneTs;
      clearPersistedDirtyKeys(['settings', 'public_settings']);
      setCloudSyncState('synced');
      setLastCloudSyncAt(new Date());
      setCloudSyncError(null);
      return { ok: true };
    }

    // Falhou: recoloca na fila de retry automático e devolve o erro real para a tela
    scheduleCloudWrite('settings', nextSettings);
    scheduleCloudWrite('public_settings', buildPublicSettings(nextSettings));
    if (!res.error?.includes('não autenticada')) {
      setCloudSyncState(res.missingTable ? 'table_missing' : 'error');
      setCloudSyncError(res.error || 'Erro ao salvar configurações na nuvem.');
    }
    return { ok: false, error: res.error || 'Não foi possível confirmar o salvamento na nuvem.' };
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

  // Funções da Galeria de Fotos
  const addGalleryPhoto = (photo: Omit<GalleryPhoto, 'id' | 'createdAt'>) => {
    const newPhoto: GalleryPhoto = {
      ...photo,
      isVisible: photo.isVisible ?? true,
      id: `gal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    markDirty('gallery');
    setGalleryPhotos((prev) => [newPhoto, ...prev]);
  };

  const addGalleryPhotosBulk = (photos: Array<Omit<GalleryPhoto, 'id' | 'createdAt'>>) => {
    if (!photos.length) return;
    const now = Date.now();
    const nowIso = new Date().toISOString();
    const created: GalleryPhoto[] = photos.map((p, idx) => ({
      ...p,
      isVisible: p.isVisible ?? true,
      id: `gal-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: nowIso,
    }));
    markDirty('gallery');
    setGalleryPhotos((prev) => [...created, ...prev]);
  };

  const updateGalleryPhoto = (id: string, updates: Partial<Omit<GalleryPhoto, 'id'>>) => {
    markDirty('gallery');
    setGalleryPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)));
  };

  const deleteGalleryPhoto = (id: string) => {
    markDirty('gallery');
    setGalleryPhotos((prev) => prev.filter((p) => p.id !== id));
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

  const addIngredientsBatch = (items: Array<Omit<Ingredient, 'id' | 'costPerUnit'>>): number => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const normalizeName = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const existingNames = new Set(latestStateRef.current.ingredients.map((i) => normalizeName(i.name)));
    const now = Date.now();
    const toAdd: Ingredient[] = [];

    items.forEach((raw, idx) => {
      const cleanName = (raw.name || '').trim();
      if (!cleanName) return;
      const norm = normalizeName(cleanName);
      if (existingNames.has(norm)) return;
      existingNames.add(norm);
      const pkgQty = Math.max(0.001, Number(raw.packageQuantity) || 1);
      const pkgCost = Math.max(0, Number(raw.packageCost) || 0);
      toAdd.push({
        ...raw,
        name: cleanName,
        packageQuantity: pkgQty,
        packageCost: pkgCost,
        currentStock: Math.max(0, Number(raw.currentStock) || 0),
        minStockAlert: Math.max(0, Number(raw.minStockAlert) || 0),
        id: `ing-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        costPerUnit: pkgQty > 0 ? pkgCost / pkgQty : 0,
      });
    });

    if (toAdd.length === 0) return 0;
    markDirty('ingredients');
    setIngredients((prev) => [...prev, ...toAdd]);
    return toAdd.length;
  };

  // Funções da Lista de Compras (Checklist sincronizado)
  const addShoppingItem = (
    item: Omit<ShoppingListItem, 'id' | 'checked' | 'createdAt' | 'checkedAt'>
  ): ShoppingListItem => {
    const newItem: ShoppingListItem = {
      ...item,
      id: `shop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: item.name.trim(),
      quantityLabel: item.quantityLabel?.trim() || undefined,
      notes: item.notes?.trim() || undefined,
      checked: false,
      createdAt: new Date().toISOString(),
    };
    markDirty('shopping_list');
    setShoppingList((prev) => [newItem, ...prev]);
    return newItem;
  };

  const addShoppingItemsBatch = (
    items: Array<Omit<ShoppingListItem, 'id' | 'checked' | 'createdAt' | 'checkedAt'>>
  ): number => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const normalizeName = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const activeNames = new Set(
      latestStateRef.current.shoppingList
        .filter((s) => !s.checked)
        .map((s) => normalizeName(s.name))
    );
    const activeIngredientIds = new Set(
      latestStateRef.current.shoppingList
        .filter((s) => !s.checked && s.ingredientId)
        .map((s) => s.ingredientId as string)
    );

    const nowIso = new Date().toISOString();
    const nowTs = Date.now();
    const toAdd: ShoppingListItem[] = [];

    items.forEach((raw, idx) => {
      const cleanName = (raw.name || '').trim();
      if (!cleanName) return;
      const norm = normalizeName(cleanName);
      if (activeNames.has(norm)) return;
      if (raw.ingredientId && activeIngredientIds.has(raw.ingredientId)) return;
      activeNames.add(norm);
      if (raw.ingredientId) activeIngredientIds.add(raw.ingredientId);
      toAdd.push({
        ...raw,
        id: `shop-${nowTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        quantityLabel: raw.quantityLabel?.trim() || undefined,
        notes: raw.notes?.trim() || undefined,
        checked: false,
        createdAt: nowIso,
      });
    });

    if (toAdd.length === 0) return 0;
    markDirty('shopping_list');
    setShoppingList((prev) => [...toAdd, ...prev]);
    return toAdd.length;
  };

  const toggleShoppingItem = (id: string) => {
    markDirty('shopping_list');
    setShoppingList((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              checked: !item.checked,
              checkedAt: !item.checked ? new Date().toISOString() : undefined,
            }
          : item
      )
    );
  };

  const updateShoppingItem = (
    id: string,
    updates: Partial<Pick<ShoppingListItem, 'name' | 'quantityLabel' | 'category' | 'notes'>>
  ) => {
    markDirty('shopping_list');
    setShoppingList((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
  };

  const deleteShoppingItem = (id: string) => {
    markDirty('shopping_list');
    setShoppingList((prev) => prev.filter((item) => item.id !== id));
  };

  const clearCheckedShoppingItems = (): number => {
    const count = latestStateRef.current.shoppingList.filter((i) => i.checked).length;
    if (count === 0) return 0;
    markDirty('shopping_list');
    setShoppingList((prev) => prev.filter((item) => !item.checked));
    return count;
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

  const recordStockMovements = (entries: Array<Omit<StockMovement, 'id'>>) => {
    if (!entries || entries.length === 0) return;
    const now = Date.now();
    const created: StockMovement[] = entries.map((e, idx) => ({
      ...e,
      id: `mov-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    }));
    markDirty('stock_movements');
    setStockMovements((prev) => [...created, ...prev].slice(0, 1000));
  };

  const adjustStock = (id: string, deltaQuantity: number, reason: string) => {
    const ing = latestStateRef.current.ingredients.find((i) => i.id === id);
    if (!ing || !Number.isFinite(deltaQuantity) || deltaQuantity === 0) return;
    const nextStock = Math.max(0, Math.round((ing.currentStock + deltaQuantity) * 100) / 100);
    const estimatedCost = Math.round(Math.abs(deltaQuantity) * (Number(ing.costPerUnit) || 0) * 100) / 100;

    markDirty('ingredients');
    setIngredients((prev) =>
      prev.map((i) => (i.id === id ? { ...i, currentStock: nextStock } : i))
    );

    recordStockMovements([
      {
        date: new Date().toISOString(),
        type: deltaQuantity > 0 ? 'manual_in' : 'manual_out',
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        deltaQuantity: Math.round(deltaQuantity * 100) / 100,
        balanceAfter: nextStock,
        estimatedCost,
        reason: reason || (deltaQuantity > 0 ? 'Entrada manual' : 'Baixa manual'),
      },
    ]);

    if (deltaQuantity > 0) {
      addTransaction({
        type: 'expense',
        category: 'Insumos & Reposição',
        description: `Reposição de ${deltaQuantity}${ing.unit} de ${ing.name} (${reason})`,
        amount: estimatedCost,
        date: new Date().toISOString(),
      });
    }
  };

  const consumeStockBatch = (
    items: Array<{ ingredientId: string; quantity: number }>,
    reason = 'Baixa em lote (Simulador / Produção)'
  ) => {
    const totals = new Map<string, number>();
    for (const item of items) {
      if (!item.ingredientId || item.quantity <= 0) continue;
      totals.set(item.ingredientId, (totals.get(item.ingredientId) || 0) + item.quantity);
    }
    if (totals.size === 0) return;

    const nowIso = new Date().toISOString();
    const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];
    const currentIngredients = latestStateRef.current.ingredients;

    const updatedIngredients = currentIngredients.map((ing) => {
      const toConsume = totals.get(ing.id);
      if (!toConsume) return ing;
      const roundedConsume = Math.round(toConsume * 100) / 100;
      const nextStock = Math.max(0, Math.round((ing.currentStock - roundedConsume) * 100) / 100);
      movementsToLog.push({
        date: nowIso,
        type: 'manual_out',
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        deltaQuantity: -roundedConsume,
        balanceAfter: nextStock,
        estimatedCost: Math.round(roundedConsume * (Number(ing.costPerUnit) || 0) * 100) / 100,
        reason,
      });
      return { ...ing, currentStock: nextStock };
    });

    markDirty('ingredients');
    setIngredients(updatedIngredients);
    recordStockMovements(movementsToLog);
  };

  /**
   * Dá entrada no Estoque a partir de uma compra lançada no Financeiro.
   * - Se o insumo já existe: soma `totalQuantity` no `currentStock` e atualiza `packageQuantity`, `packageCost` e `costPerUnit`.
   * - Se for um insumo novo: cadastra automaticamente no Estoque já com o saldo comprado e custo calculado.
   * Não cria transação financeira extra (a própria compra no Financeiro já é o lançamento).
   */
  const applyPurchaseToStock = (items: TransactionStockItem[]): TransactionStockItem[] => {
    if (!Array.isArray(items) || items.length === 0) return [];

    const normalizeName = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const baseList = [...latestStateRef.current.ingredients];
    const resolvedItems: TransactionStockItem[] = [];
    const now = Date.now();
    let createdIdx = 0;

    for (const raw of items) {
      const cleanName = (raw.name || '').trim();
      const totalQty = Math.round((Number(raw.totalQuantity) || 0) * 100) / 100;
      const pkgQty = Math.max(0.001, Number(raw.packageQuantity) || 1);
      const pkgCost = Math.max(0, Math.round((Number(raw.packageCost) || 0) * 100) / 100);
      const totalCost = Math.max(0, Math.round((Number(raw.totalCost) || 0) * 100) / 100);
      if (!cleanName || totalQty <= 0) continue;

      let idx = raw.ingredientId
        ? baseList.findIndex((ing) => ing.id === raw.ingredientId)
        : -1;

      if (idx < 0) {
        const normTarget = normalizeName(cleanName);
        idx = baseList.findIndex((ing) => normalizeName(ing.name) === normTarget);
      }

      if (idx >= 0) {
        const existing = baseList[idx];
        const nextStock = Math.round((existing.currentStock + totalQty) * 100) / 100;
        const nextPkgQty = raw.packageQuantity > 0 ? pkgQty : existing.packageQuantity;
        const nextPkgCost = pkgCost > 0 ? pkgCost : existing.packageCost;
        const nextCostPerUnit = nextPkgQty > 0 ? nextPkgCost / nextPkgQty : existing.costPerUnit;

        baseList[idx] = {
          ...existing,
          currentStock: nextStock,
          packageQuantity: nextPkgQty,
          packageCost: nextPkgCost,
          costPerUnit: nextCostPerUnit,
        };

        resolvedItems.push({
          ...raw,
          ingredientId: existing.id,
          name: existing.name,
          unit: existing.unit,
          packageQuantity: nextPkgQty,
          packageCost: nextPkgCost,
          totalQuantity: totalQty,
          totalCost,
          createdNewIngredient: false,
        });
      } else {
        const newId = `ing-${now}-${createdIdx++}-${Math.random().toString(36).slice(2, 5)}`;
        const costPerUnit = pkgQty > 0 ? pkgCost / pkgQty : 0;
        const defaultMinAlert =
          typeof raw.minStockAlert === 'number' && raw.minStockAlert >= 0
            ? raw.minStockAlert
            : Math.round(pkgQty * 100) / 100;

        const newIngredient: Ingredient = {
          id: newId,
          name: cleanName,
          unit: raw.unit || 'un',
          packageQuantity: pkgQty,
          packageCost: pkgCost,
          currentStock: totalQty,
          minStockAlert: defaultMinAlert,
          costPerUnit,
        };

        baseList.push(newIngredient);
        resolvedItems.push({
          ...raw,
          ingredientId: newId,
          name: cleanName,
          unit: newIngredient.unit,
          packageQuantity: pkgQty,
          packageCost: pkgCost,
          totalQuantity: totalQty,
          totalCost,
          minStockAlert: defaultMinAlert,
          createdNewIngredient: true,
        });
      }
    }

    if (resolvedItems.length > 0) {
      markDirty('ingredients');
      setIngredients(baseList);

      const nowIso = new Date().toISOString();
      const byId = new Map(baseList.map((b) => [b.id, b]));
      recordStockMovements(
        resolvedItems
          .filter((r) => r.ingredientId && r.totalQuantity > 0)
          .map((r) => {
            const ing = byId.get(r.ingredientId!);
            return {
              date: nowIso,
              type: 'purchase' as StockMovementType,
              ingredientId: r.ingredientId!,
              ingredientName: r.name,
              unit: r.unit,
              deltaQuantity: Math.round(r.totalQuantity * 100) / 100,
              balanceAfter: ing ? ing.currentStock : r.totalQuantity,
              estimatedCost: Math.round((Number(r.totalCost) || 0) * 100) / 100,
              reason: `Compra lançada no Financeiro (${r.packagesCount}x ${r.packageQuantity}${r.unit})`,
            };
          })
      );
    }

    return resolvedItems;
  };

  /**
   * Reconcilia o Estoque ao EDITAR os itens/quantidades de uma compra no Financeiro:
   * - Estorna exatamente as quantidades anteriores e aplica as novas (somente o delta real!),
   * - Cadastra automaticamente qualquer novo insumo incluído durante a edição,
   * - Atualiza custo unitário na Ficha Técnica se o preço/embalagem foi corrigido.
   */
  const reconcilePurchaseStockEdit = (
    previousItems: TransactionStockItem[],
    nextItems: TransactionStockItem[]
  ): TransactionStockItem[] => {
    const normalizeName = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const baseList = latestStateRef.current.ingredients.map((ing) => ({ ...ing }));

    // 1. Subtrai exatamente as quantidades que haviam entrado antes nessa compra
    for (const prev of previousItems || []) {
      const prevQty = Math.round((Number(prev.totalQuantity) || 0) * 100) / 100;
      if (prevQty <= 0) continue;
      let idx = prev.ingredientId ? baseList.findIndex((i) => i.id === prev.ingredientId) : -1;
      if (idx < 0 && prev.name) {
        const norm = normalizeName(prev.name);
        idx = baseList.findIndex((i) => normalizeName(i.name) === norm);
      }
      if (idx >= 0) {
        baseList[idx] = {
          ...baseList[idx],
          currentStock: Math.max(0, Math.round((baseList[idx].currentStock - prevQty) * 100) / 100),
        };
      }
    }

    // 2. Aplica as novas quantidades, preços e eventuais insumos novos adicionados na edição
    const resolvedItems: TransactionStockItem[] = [];
    const now = Date.now();
    let createdIdx = 0;

    for (const raw of nextItems || []) {
      const cleanName = (raw.name || '').trim();
      const totalQty = Math.round((Number(raw.totalQuantity) || 0) * 100) / 100;
      const pkgQty = Math.max(0.001, Number(raw.packageQuantity) || 1);
      const pkgCost = Math.max(0, Math.round((Number(raw.packageCost) || 0) * 100) / 100);
      const totalCost = Math.max(0, Math.round((Number(raw.totalCost) || 0) * 100) / 100);
      if (!cleanName || totalQty <= 0) continue;

      let idx = raw.ingredientId ? baseList.findIndex((ing) => ing.id === raw.ingredientId) : -1;
      if (idx < 0) {
        const normTarget = normalizeName(cleanName);
        idx = baseList.findIndex((ing) => normalizeName(ing.name) === normTarget);
      }

      if (idx >= 0) {
        const existing = baseList[idx];
        const nextStock = Math.round((existing.currentStock + totalQty) * 100) / 100;
        const nextPkgQty = raw.packageQuantity > 0 ? pkgQty : existing.packageQuantity;
        const nextPkgCost = pkgCost > 0 ? pkgCost : existing.packageCost;
        const nextCostPerUnit = nextPkgQty > 0 ? nextPkgCost / nextPkgQty : existing.costPerUnit;

        baseList[idx] = {
          ...existing,
          currentStock: nextStock,
          packageQuantity: nextPkgQty,
          packageCost: nextPkgCost,
          costPerUnit: nextCostPerUnit,
        };

        resolvedItems.push({
          ...raw,
          ingredientId: existing.id,
          name: existing.name,
          unit: existing.unit,
          packageQuantity: nextPkgQty,
          packageCost: nextPkgCost,
          totalQuantity: totalQty,
          totalCost,
          createdNewIngredient: false,
        });
      } else {
        const newId = `ing-${now}-${createdIdx++}-${Math.random().toString(36).slice(2, 5)}`;
        const costPerUnit = pkgQty > 0 ? pkgCost / pkgQty : 0;
        const defaultMinAlert =
          typeof raw.minStockAlert === 'number' && raw.minStockAlert >= 0
            ? raw.minStockAlert
            : Math.round(pkgQty * 100) / 100;

        const newIngredient: Ingredient = {
          id: newId,
          name: cleanName,
          unit: raw.unit || 'un',
          packageQuantity: pkgQty,
          packageCost: pkgCost,
          currentStock: totalQty,
          minStockAlert: defaultMinAlert,
          costPerUnit,
        };

        baseList.push(newIngredient);
        resolvedItems.push({
          ...raw,
          ingredientId: newId,
          name: cleanName,
          unit: newIngredient.unit,
          packageQuantity: pkgQty,
          packageCost: pkgCost,
          totalQuantity: totalQty,
          totalCost,
          minStockAlert: defaultMinAlert,
          createdNewIngredient: true,
        });
      }
    }

    if ((previousItems && previousItems.length > 0) || resolvedItems.length > 0) {
      markDirty('ingredients');
      setIngredients(baseList);
    }

    return resolvedItems;
  };

  /**
   * Estorna do Estoque as quantidades de uma compra excluída no Financeiro (quando o usuário confirmar).
   */
  const revertPurchaseFromStock = (items: TransactionStockItem[]) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const totals = new Map<string, number>();
    for (const item of items) {
      if (!item.ingredientId || item.totalQuantity <= 0) continue;
      totals.set(item.ingredientId, (totals.get(item.ingredientId) || 0) + item.totalQuantity);
    }
    if (totals.size === 0) return;

    const nowIso = new Date().toISOString();
    const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];
    const nextIngredients = latestStateRef.current.ingredients.map((ing) => {
      const delta = totals.get(ing.id);
      if (!delta) return ing;
      const roundedDelta = Math.round(delta * 100) / 100;
      const nextStock = Math.max(0, Math.round((ing.currentStock - roundedDelta) * 100) / 100);
      movementsToLog.push({
        date: nowIso,
        type: 'order_reversal',
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        deltaQuantity: -roundedDelta,
        balanceAfter: nextStock,
        estimatedCost: Math.round(roundedDelta * (Number(ing.costPerUnit) || 0) * 100) / 100,
        reason: 'Estorno de compra excluída no Financeiro',
      });
      return { ...ing, currentStock: nextStock };
    });

    markDirty('ingredients');
    setIngredients(nextIngredients);
    recordStockMovements(movementsToLog);
  };

  /**
   * Cenário B — Mini-Estoque de Pronta Entrega:
   * Registra um lote produzido para venda imediata (ex: 50 Pães de Mel),
   * soma na vitrine (product.stock) e dá baixa proporcional dos insumos da receita no Estoque!
   */
  const registerReadyProductionBatch = (
    productId: string,
    producedQuantity: number,
    options?: { recipeId?: string; deductIngredients?: boolean; notes?: string }
  ) => {
    const qty = Math.max(1, Math.round(Number(producedQuantity) || 0));
    const snap = latestStateRef.current;
    const product = snap.products.find((p) => p.id === productId);
    if (!product || qty <= 0) {
      return { newProductStock: product?.stock || 0, deductedItems: [], totalEstimatedCost: 0 };
    }

    const newProductStock = (Number(product.stock) || 0) + qty;
    markDirty('products');
    setProducts((prev) =>
      prev.map((p) => (p.id === productId ? { ...p, stock: newProductStock, isAvailable: true } : p))
    );

    let deductedItems: OrderStockDeductionItem[] = [];
    let totalEstimatedCost = 0;

    if (options?.deductIngredients !== false) {
      const recipe = options?.recipeId
        ? snap.recipes.find((r) => r.id === options.recipeId)
        : findRecipeForProduct(product, snap.recipes, snap.customOptions);

      if (recipe) {
        const calc = calculateIngredientsForSingleRecipe(recipe, qty, snap.ingredients);
        deductedItems = calc.deductions;
        totalEstimatedCost = calc.totalEstimatedCost;

        if (deductedItems.length > 0) {
          const deductMap = new Map(deductedItems.map((d) => [d.ingredientId, d]));
          const nowIso = new Date().toISOString();
          const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];

          const nextIngredients = snap.ingredients.map((ing) => {
            const d = deductMap.get(ing.id);
            if (!d) return ing;
            const nextStock = Math.max(0, Math.round((ing.currentStock - d.quantity) * 100) / 100);
            movementsToLog.push({
              date: nowIso,
              type: 'ready_production',
              ingredientId: ing.id,
              ingredientName: ing.name,
              unit: ing.unit,
              deltaQuantity: -d.quantity,
              balanceAfter: nextStock,
              estimatedCost: d.estimatedCost,
              reason: `Produção pronta entrega: ${qty}x ${product.name}${options?.notes ? ` (${options.notes})` : ''}`,
              relatedProductId: product.id,
              relatedProductName: product.name,
              relatedRecipeId: recipe.id,
            });
            return { ...ing, currentStock: nextStock };
          });

          markDirty('ingredients');
          setIngredients(nextIngredients);
          recordStockMovements(movementsToLog);
        }
      }
    }

    return { newProductStock, deductedItems, totalEstimatedCost };
  };

  /**
   * Registro estruturado de Desperdícios / Perdas (Insumo direto, Receita perdida ou Produto de Pronta Entrega).
   */
  const registerStockWaste = (params: {
    mode: 'ingredient' | 'recipe' | 'ready_product';
    ingredientId?: string;
    recipeId?: string;
    productId?: string;
    quantity: number;
    wasteReason: WasteReason;
    notes?: string;
    alsoDeductReadyStock?: boolean;
  }) => {
    const qty = Math.max(0, Number(params.quantity) || 0);
    if (qty <= 0) return { affectedIngredientsCount: 0, totalEstimatedCost: 0 };

    const snap = latestStateRef.current;
    const nowIso = new Date().toISOString();
    const reasonLabel = WASTE_REASON_LABELS[params.wasteReason] || 'Desperdício';
    const noteSuffix = params.notes?.trim() ? ` — ${params.notes.trim()}` : '';

    if (params.mode === 'ingredient' && params.ingredientId) {
      const ing = snap.ingredients.find((i) => i.id === params.ingredientId);
      if (!ing) return { affectedIngredientsCount: 0, totalEstimatedCost: 0 };
      const roundedQty = Math.round(qty * 100) / 100;
      const nextStock = Math.max(0, Math.round((ing.currentStock - roundedQty) * 100) / 100);
      const estimatedCost = Math.round(roundedQty * (Number(ing.costPerUnit) || 0) * 100) / 100;

      markDirty('ingredients');
      setIngredients((prev) =>
        prev.map((i) => (i.id === ing.id ? { ...i, currentStock: nextStock } : i))
      );

      recordStockMovements([
        {
          date: nowIso,
          type: 'waste',
          ingredientId: ing.id,
          ingredientName: ing.name,
          unit: ing.unit,
          deltaQuantity: -roundedQty,
          balanceAfter: nextStock,
          estimatedCost,
          reason: `${reasonLabel}${noteSuffix}`,
          wasteReason: params.wasteReason,
        },
      ]);

      return { affectedIngredientsCount: 1, totalEstimatedCost: estimatedCost };
    }

    // Modo Receita ou Produto Pronta Entrega
    let targetRecipe: Recipe | undefined;
    let targetProduct: Product | undefined;

    if (params.mode === 'ready_product' && params.productId) {
      targetProduct = snap.products.find((p) => p.id === params.productId);
      if (targetProduct) {
        if (params.alsoDeductReadyStock !== false) {
          const nextProdStock = Math.max(0, (Number(targetProduct.stock) || 0) - Math.round(qty));
          markDirty('products');
          setProducts((prev) =>
            prev.map((p) => (p.id === targetProduct!.id ? { ...p, stock: nextProdStock } : p))
          );
        }
        targetRecipe = params.recipeId
          ? snap.recipes.find((r) => r.id === params.recipeId)
          : findRecipeForProduct(targetProduct, snap.recipes, snap.customOptions);
      }
    } else if (params.recipeId) {
      targetRecipe = snap.recipes.find((r) => r.id === params.recipeId);
    }

    if (!targetRecipe) {
      // Produto pronto sem receita vinculada — registra perda simbólica no histórico se houver produto
      if (targetProduct) {
        recordStockMovements([
          {
            date: nowIso,
            type: 'waste',
            ingredientId: `product:${targetProduct.id}`,
            ingredientName: `${targetProduct.name} (vitrine)`,
            unit: 'un',
            deltaQuantity: -Math.round(qty),
            balanceAfter: Math.max(0, (Number(targetProduct.stock) || 0) - Math.round(qty)),
            estimatedCost: Math.round(Math.round(qty) * (Number(targetProduct.price) || 0) * 100) / 100,
            reason: `${reasonLabel} (${Math.round(qty)}x vitrine)${noteSuffix}`,
            wasteReason: params.wasteReason,
            relatedProductId: targetProduct.id,
            relatedProductName: targetProduct.name,
          },
        ]);
        return {
          affectedIngredientsCount: 1,
          totalEstimatedCost: Math.round(Math.round(qty) * (Number(targetProduct.price) || 0) * 100) / 100,
        };
      }
      return { affectedIngredientsCount: 0, totalEstimatedCost: 0 };
    }

    const calc = calculateIngredientsForSingleRecipe(targetRecipe, qty, snap.ingredients);
    if (calc.deductions.length === 0) {
      return { affectedIngredientsCount: 0, totalEstimatedCost: 0 };
    }

    // Se foi perda da vitrine pronta entrega, os insumos crus JÁ saíram quando o lote foi produzido!
    // Portanto, para `ready_product` com `alsoDeductReadyStock`, não baixamos os insumos crus duas vezes —
    // apenas registramos o desperdício do produto pronto (com o custo real da receita!).
    if (params.mode === 'ready_product' && targetProduct && params.alsoDeductReadyStock !== false) {
      recordStockMovements([
        {
          date: nowIso,
          type: 'waste',
          ingredientId: `product:${targetProduct.id}`,
          ingredientName: `${targetProduct.name} (pronta entrega)`,
          unit: 'un',
          deltaQuantity: -Math.round(qty),
          balanceAfter: Math.max(0, (Number(targetProduct.stock) || 0) - Math.round(qty)),
          estimatedCost: calc.totalEstimatedCost,
          reason: `${reasonLabel} — ${Math.round(qty)}x da vitrine${noteSuffix}`,
          wasteReason: params.wasteReason,
          relatedProductId: targetProduct.id,
          relatedProductName: targetProduct.name,
          relatedRecipeId: targetRecipe.id,
        },
      ]);
      return {
        affectedIngredientsCount: 1,
        totalEstimatedCost: calc.totalEstimatedCost,
      };
    }

    // Desperdício durante preparo de receita (ex: massa queimou, lote de doces perdeu ponto): desconta os insumos crus!
    const deductMap = new Map(calc.deductions.map((d) => [d.ingredientId, d]));
    const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];

    const nextIngredients = snap.ingredients.map((ing) => {
      const d = deductMap.get(ing.id);
      if (!d) return ing;
      const nextStock = Math.max(0, Math.round((ing.currentStock - d.quantity) * 100) / 100);
      movementsToLog.push({
        date: nowIso,
        type: 'waste',
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        deltaQuantity: -d.quantity,
        balanceAfter: nextStock,
        estimatedCost: d.estimatedCost,
        reason: `${reasonLabel} (${qty} ${targetRecipe!.yieldUnit} de ${targetRecipe!.name})${noteSuffix}`,
        wasteReason: params.wasteReason,
        relatedRecipeId: targetRecipe!.id,
      });
      return { ...ing, currentStock: nextStock };
    });

    markDirty('ingredients');
    setIngredients(nextIngredients);
    recordStockMovements(movementsToLog);

    return {
      affectedIngredientsCount: calc.deductions.length,
      totalEstimatedCost: calc.totalEstimatedCost,
    };
  };

  /**
   * Estorna uma movimentação (ex: desperdício ou ajuste lançado por engano).
   */
  const revertStockMovement = (movementId: string): boolean => {
    const snap = latestStateRef.current;
    const mov = snap.stockMovements.find((m) => m.id === movementId);
    if (!mov || mov.reverted) return false;

    const reverseDelta = Math.round(-mov.deltaQuantity * 100) / 100;

    if (mov.ingredientId.startsWith('product:') && mov.relatedProductId) {
      markDirty('products');
      setProducts((prev) =>
        prev.map((p) =>
          p.id === mov.relatedProductId
            ? { ...p, stock: Math.max(0, Math.round((Number(p.stock) || 0) + reverseDelta)) }
            : p
        )
      );
    } else {
      const targetIng = snap.ingredients.find((i) => i.id === mov.ingredientId);
      if (targetIng) {
        const nextStock = Math.max(0, Math.round((targetIng.currentStock + reverseDelta) * 100) / 100);
        markDirty('ingredients');
        setIngredients((prev) =>
          prev.map((i) => (i.id === targetIng.id ? { ...i, currentStock: nextStock } : i))
        );
      }
    }

    markDirty('stock_movements');
    setStockMovements((prev) =>
      prev.map((m) => (m.id === movementId ? { ...m, reverted: true } : m))
    );
    return true;
  };

  /**
   * Inventário / Balanço Físico:
   * Aplica a contagem real de vários insumos de uma só vez, gera movimentações para divergências
   * e grava o histórico da sessão de inventário na nuvem.
   */
  const applyInventoryCount = (
    countedByIngredientId: Record<string, number>,
    notes?: string
  ): InventorySession | null => {
    const snap = latestStateRef.current;
    const entries = Object.entries(countedByIngredientId);
    if (entries.length === 0) return null;

    const nowIso = new Date().toISOString();
    const sessionId = `inv-${Date.now()}`;
    const sessionItems: InventorySessionItem[] = [];
    const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];
    let divergentCount = 0;
    let netCostImpact = 0;

    const nextIngredients = snap.ingredients.map((ing) => {
      if (!(ing.id in countedByIngredientId)) return ing;
      const counted = Math.max(0, Math.round((Number(countedByIngredientId[ing.id]) || 0) * 100) / 100);
      const systemQty = Math.round((Number(ing.currentStock) || 0) * 100) / 100;
      const delta = Math.round((counted - systemQty) * 100) / 100;
      const costImpact = Math.round(delta * (Number(ing.costPerUnit) || 0) * 100) / 100;

      sessionItems.push({
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        systemQuantity: systemQty,
        countedQuantity: counted,
        deltaQuantity: delta,
        costImpact,
      });

      if (Math.abs(delta) >= 0.01) {
        divergentCount += 1;
        netCostImpact = Math.round((netCostImpact + costImpact) * 100) / 100;
        movementsToLog.push({
          date: nowIso,
          type: 'inventory_adjustment',
          ingredientId: ing.id,
          ingredientName: ing.name,
          unit: ing.unit,
          deltaQuantity: delta,
          balanceAfter: counted,
          estimatedCost: Math.abs(costImpact),
          reason: `Inventário físico (${delta > 0 ? 'sobra' : 'falta'} de ${Math.abs(delta)}${ing.unit})${
            notes?.trim() ? ` — ${notes.trim()}` : ''
          }`,
          relatedInventoryId: sessionId,
        });
        return { ...ing, currentStock: counted };
      }

      return ing;
    });

    if (sessionItems.length === 0) return null;

    const session: InventorySession = {
      id: sessionId,
      date: nowIso,
      notes: notes?.trim() || undefined,
      totalItemsCounted: sessionItems.length,
      divergentItemsCount: divergentCount,
      netCostImpact,
      items: sessionItems,
    };

    if (divergentCount > 0) {
      markDirty('ingredients');
      setIngredients(nextIngredients);
      recordStockMovements(movementsToLog);
    }

    markDirty('inventory_sessions');
    setInventorySessions((prev) => [session, ...prev].slice(0, 100));

    return session;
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

  // Funções de Pedidos (Agenda, Pronta Entrega e Financeiro)
  const addOrder = (
    orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt'>,
    loyaltyOptions?: { eventLabel?: string; eventType?: CustomerEventType }
  ): Order => {
    const currentOrders = latestStateRef.current.orders;
    const nextNumber =
      currentOrders.length > 0
        ? Math.max(...currentOrders.map((o) => parseInt(o.orderNumber.replace(/\D/g, '') || '100', 10))) + 1
        : 101;
    const newOrder: Order = {
      ...orderData,
      id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      orderNumber: `#${nextNumber}`,
      isPreOrder: orderData.isPreOrder ?? true,
      editedManually: true,
      createdAt: new Date().toISOString(),
    };

    setOrders((prev) => [newOrder, ...prev]);
    // Todo pedido criado manualmente (inclusive se marcado como Parceiro) salva direto em `site_orders` com retry garantido!
    queueOrderUpsert(newOrder);

    // Cenário B (Pronta Entrega): abate imediatamente do Mini-Estoque da vitrine (product.stock)
    if (isImmediateOrder(newOrder) && newOrder.orderStatus !== 'cancelled' && newOrder.items.length > 0) {
      const qtyByProductId = new Map<string, number>();
      for (const item of newOrder.items) {
        if (!item.productId || item.quantity <= 0) continue;
        qtyByProductId.set(
          item.productId,
          (qtyByProductId.get(item.productId) || 0) + Math.round(item.quantity)
        );
      }
      if (qtyByProductId.size > 0) {
        markDirty('products');
        setProducts((prev) =>
          prev.map((p) => {
            const sold = qtyByProductId.get(p.id);
            if (!sold) return p;
            return { ...p, stock: Math.max(0, (Number(p.stock) || 0) - sold) };
          })
        );
      }
    }

    // Captura automática para a Base de Clientes & Fidelidade (apenas diretos/site/indicação — ignora parceiro)
    if (isEligibleLoyaltyOrder(newOrder)) {
      markDirty('customers');
      setCustomers((prev) =>
        mergeOrderIntoCustomers(
          prev,
          newOrder,
          loyaltyOptions?.eventLabel,
          loyaltyOptions?.eventType || 'other'
        )
      );
    }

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
    const existing = latestStateRef.current.orders.find((o) => o.id === id);
    const excelOrder = existing ? isExcelPartnerOrder(existing) : isExcelPartnerOrder({ id });
    if (excelOrder) {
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
        if (!isExcelPartnerOrder(updated)) {
          queueOrderUpsert(updated);
        }
        return updated;
      })
    );
  };

  const updateOrderStatus = (id: string, status: OrderStatus) => {
    const snap = latestStateRef.current;
    const targetOrder = snap.orders.find((o) => o.id === id);
    const excelOrder = targetOrder ? isExcelPartnerOrder(targetOrder) : isExcelPartnerOrder({ id });
    if (excelOrder) {
      markDirty('partner_overrides');
    }

    let stockDeductedCount = 0;
    let stockRevertedCount = 0;
    let missingRecipes: string[] = [];
    let estimatedCost = 0;
    let orderStockPatch: Partial<Order> = {};

    if (targetOrder) {
      const prevStatus = targetOrder.orderStatus;

      // Cenário A — Encomendas Agendadas: baixa automática por receita ao marcar como Entregue (finished)
      // e estorno automático se voltar para outro status ou cancelar!
      if (isScheduledOrder(targetOrder)) {
        if (status === 'finished' && !targetOrder.stockDeducted) {
          const demands = extractRecipeDemandsFromOrder(
            targetOrder,
            snap.recipes,
            snap.customOptions,
            snap.settings.partnerPackageComposition
          );
          const calc = calculateIngredientsForRecipeDemands(demands, snap.ingredients);
          missingRecipes = calc.missingRecipes;
          estimatedCost = calc.totalEstimatedCost;

          if (calc.deductions.length > 0) {
            const deductMap = new Map(calc.deductions.map((d) => [d.ingredientId, d]));
            const nowIso = new Date().toISOString();
            const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];

            const nextIngredients = snap.ingredients.map((ing) => {
              const d = deductMap.get(ing.id);
              if (!d) return ing;
              const nextStock = Math.max(0, Math.round((ing.currentStock - d.quantity) * 100) / 100);
              movementsToLog.push({
                date: nowIso,
                type: 'order_delivery',
                ingredientId: ing.id,
                ingredientName: ing.name,
                unit: ing.unit,
                deltaQuantity: -d.quantity,
                balanceAfter: nextStock,
                estimatedCost: d.estimatedCost,
                reason: `Encomenda ${targetOrder.orderNumber} (${targetOrder.customerName}) entregue`,
                relatedOrderId: targetOrder.id,
                relatedOrderNumber: targetOrder.orderNumber,
              });
              return { ...ing, currentStock: nextStock };
            });

            markDirty('ingredients');
            setIngredients(nextIngredients);
            recordStockMovements(movementsToLog);
            stockDeductedCount = calc.deductions.length;

            orderStockPatch = {
              stockDeducted: true,
              stockDeductedAt: nowIso,
              stockDeductedItems: calc.deductions,
              stockMissingRecipes: missingRecipes.length > 0 ? missingRecipes : undefined,
            };
          } else if (missingRecipes.length > 0) {
            orderStockPatch = {
              stockDeducted: false,
              stockMissingRecipes: missingRecipes,
            };
          }
        } else if (
          status !== 'finished' &&
          targetOrder.stockDeducted &&
          targetOrder.stockDeductedItems &&
          targetOrder.stockDeductedItems.length > 0
        ) {
          const revertMap = new Map(
            targetOrder.stockDeductedItems.map((d) => [d.ingredientId, d])
          );
          const nowIso = new Date().toISOString();
          const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];

          const nextIngredients = snap.ingredients.map((ing) => {
            const d = revertMap.get(ing.id);
            if (!d) return ing;
            const nextStock = Math.round((ing.currentStock + d.quantity) * 100) / 100;
            movementsToLog.push({
              date: nowIso,
              type: 'order_reversal',
              ingredientId: ing.id,
              ingredientName: ing.name,
              unit: ing.unit,
              deltaQuantity: d.quantity,
              balanceAfter: nextStock,
              estimatedCost: d.estimatedCost,
              reason: `Estorno: encomenda ${targetOrder.orderNumber} (${targetOrder.customerName}) reaberta/cancelada`,
              relatedOrderId: targetOrder.id,
              relatedOrderNumber: targetOrder.orderNumber,
            });
            return { ...ing, currentStock: nextStock };
          });

          markDirty('ingredients');
          setIngredients(nextIngredients);
          recordStockMovements(movementsToLog);
          stockRevertedCount = targetOrder.stockDeductedItems.length;

          orderStockPatch = {
            stockDeducted: false,
            stockDeductedAt: undefined,
            stockDeductedItems: undefined,
            stockMissingRecipes: undefined,
          };
        }
      } else if (isImmediateOrder(targetOrder)) {
        // Cenário B — Pronta Entrega: cancelar devolve ao Mini-Estoque da vitrine; reativar abate novamente
        if (prevStatus !== 'cancelled' && status === 'cancelled') {
          const qtyByProd = new Map<string, number>();
          for (const item of targetOrder.items) {
            if (!item.productId || item.quantity <= 0) continue;
            qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + Math.round(item.quantity));
          }
          if (qtyByProd.size > 0) {
            markDirty('products');
            setProducts((prev) =>
              prev.map((p) => {
                const returned = qtyByProd.get(p.id);
                if (!returned) return p;
                return { ...p, stock: (Number(p.stock) || 0) + returned };
              })
            );
          }
        } else if (prevStatus === 'cancelled' && status !== 'cancelled') {
          const qtyByProd = new Map<string, number>();
          for (const item of targetOrder.items) {
            if (!item.productId || item.quantity <= 0) continue;
            qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + Math.round(item.quantity));
          }
          if (qtyByProd.size > 0) {
            markDirty('products');
            setProducts((prev) =>
              prev.map((p) => {
                const sold = qtyByProd.get(p.id);
                if (!sold) return p;
                return { ...p, stock: Math.max(0, (Number(p.stock) || 0) - sold) };
              })
            );
          }
        }
      }
    }

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        let updated: Order;
        if (status === 'finished' && o.source === 'storefront') {
          updated = {
            ...o,
            ...orderStockPatch,
            orderStatus: status,
            paymentStatus: 'paid',
            depositPaid: o.paymentScheme === 'half_deposit' ? true : o.depositPaid,
            remainingPaid: o.paymentScheme === 'half_deposit' ? true : o.remainingPaid,
            paidAt: o.paidAt || getLocalDateString(),
          };
        } else {
          updated = { ...o, ...orderStockPatch, orderStatus: status };
        }
        if (!isExcelPartnerOrder(updated)) {
          queueOrderUpsert(updated);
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

    return {
      stockDeductedCount,
      stockRevertedCount,
      missingRecipes,
      estimatedCost,
    };
  };

  const deleteOrder = (id: string) => {
    const snap = latestStateRef.current;
    const target = snap.orders.find((o) => o.id === id);

    // Se a encomenda excluída já havia dado baixa no Estoque, estorna automaticamente os insumos!
    if (target && target.stockDeducted && target.stockDeductedItems && target.stockDeductedItems.length > 0) {
      const revertMap = new Map(target.stockDeductedItems.map((d) => [d.ingredientId, d]));
      const nowIso = new Date().toISOString();
      const movementsToLog: Array<Omit<StockMovement, 'id'>> = [];

      const nextIngredients = snap.ingredients.map((ing) => {
        const d = revertMap.get(ing.id);
        if (!d) return ing;
        const nextStock = Math.round((ing.currentStock + d.quantity) * 100) / 100;
        movementsToLog.push({
          date: nowIso,
          type: 'order_reversal',
          ingredientId: ing.id,
          ingredientName: ing.name,
          unit: ing.unit,
          deltaQuantity: d.quantity,
          balanceAfter: nextStock,
          estimatedCost: d.estimatedCost,
          reason: `Estorno: encomenda ${target.orderNumber} (${target.customerName}) excluída`,
          relatedOrderId: target.id,
          relatedOrderNumber: target.orderNumber,
        });
        return { ...ing, currentStock: nextStock };
      });

      markDirty('ingredients');
      setIngredients(nextIngredients);
      recordStockMovements(movementsToLog);
    }

    markDirty('partner_overrides');
    setOrders((prev) => prev.filter((o) => o.id !== id));

    if (target && isExcelPartnerOrder(target)) {
      const sig = getPartnerOrderSignature(target);
      if (sig) {
        deletedPartnerSignaturesRef.current = {
          ...deletedPartnerSignaturesRef.current,
          [id]: sig,
        };
        try {
          localStorage.setItem(
            'ana_melo_deleted_partner_sigs_v1',
            JSON.stringify(deletedPartnerSignaturesRef.current)
          );
        } catch {}
      }
    }

    // Remove também eventual cópia em site_orders (inclui legados)
    queueOrderDelete(id);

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
    const target = latestStateRef.current.orders.find((o) => o.id === id);
    const excelOrder = target ? isExcelPartnerOrder(target) : isExcelPartnerOrder({ id });
    if (excelOrder) {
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
                partnerPayoutId: undefined,
                partnerPayoutLabel: undefined,
                depositPaid: false,
                remainingPaid: false,
              };
        if (!isExcelPartnerOrder(updated)) {
          queueOrderUpsert(updated);
        }
        return updated;
      })
    );
  };

  const markOrderDepositPaid = (id: string, depositPaid: boolean) => {
    const target = latestStateRef.current.orders.find((o) => o.id === id);
    const excelOrder = target ? isExcelPartnerOrder(target) : isExcelPartnerOrder({ id });
    if (excelOrder) {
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
        if (!isExcelPartnerOrder(updated)) {
          queueOrderUpsert(updated);
        }
        return updated;
      })
    );
  };

  const markOrderRemainingPaid = (id: string, remainingPaid: boolean) => {
    const target = latestStateRef.current.orders.find((o) => o.id === id);
    const excelOrder = target ? isExcelPartnerOrder(target) : isExcelPartnerOrder({ id });
    if (excelOrder) {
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
        if (!isExcelPartnerOrder(updated)) {
          queueOrderUpsert(updated);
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
        const updated: Order = {
          ...o,
          paymentStatus: paid ? 'paid' : 'pending',
          paymentConfirmedByUser: paid,
          paidAt: paid ? todayLocal : undefined,
        };
        if (!isExcelPartnerOrder(updated)) {
          queueOrderUpsert(updated);
        }
        return updated;
      })
    );

    return affectedCount;
  };

  /**
   * Registra (ou desfaz) um saque sob demanda do parceiro selecionando exatamente
   * quais encomendas pendentes entraram naquele saque.
   */
  const settlePartnerOrders = (
    orderIds: string[],
    options: { paid: boolean; paidAt?: string; payoutId?: string; payoutLabel?: string }
  ): number => {
    const idSet = new Set(orderIds);
    if (idSet.size === 0) return 0;

    const paidDate = options.paidAt || getLocalDateString();
    const payoutId = options.paid
      ? options.payoutId || `saque-${Date.now()}`
      : undefined;
    const payoutLabel = options.paid
      ? options.payoutLabel?.trim() || `Saque ${paidDate.split('-').reverse().join('/')}`
      : undefined;

    let affectedCount = 0;
    let hasExcelPartner = false;

    for (const o of latestStateRef.current.orders) {
      if (idSet.has(o.id) && isExcelPartnerOrder(o)) {
        hasExcelPartner = true;
        break;
      }
    }
    if (hasExcelPartner) {
      markDirty('partner_overrides');
    }

    setOrders((prev) =>
      prev.map((o) => {
        if (!idSet.has(o.id) || o.orderStatus === 'cancelled') return o;
        if ((options.paid && o.paymentStatus === 'paid') || (!options.paid && o.paymentStatus !== 'paid')) {
          return o;
        }

        affectedCount += 1;
        const updated: Order = {
          ...o,
          paymentStatus: options.paid ? 'paid' : 'pending',
          paymentConfirmedByUser: options.paid,
          paidAt: options.paid ? paidDate : undefined,
          partnerPayoutId: payoutId,
          partnerPayoutLabel: payoutLabel,
        };
        if (!isExcelPartnerOrder(updated)) {
          queueOrderUpsert(updated);
        }
        return updated;
      })
    );

    return affectedCount;
  };

  const addBlockedDate = (date: string, reason?: string, ignorePartnerOrders?: boolean) => {
    const newBlocked: BlockedDate = {
      id: `blk-${Date.now()}`,
      date,
      reason: reason?.trim() || 'Capacidade Esgotada',
      ...(typeof ignorePartnerOrders === 'boolean' ? { ignorePartnerOrders } : {}),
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

  // Mantém a agenda e o financeiro livres de encomendas da planilha em períodos de férias/recesso bloqueados
  const prevPartnerIgnoredDatesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isClient) return;
    const ignoredDates = getPartnerIgnoredDatesSet(settings.blockedDates);

    if (ignoredDates.size > 0) {
      setOrders((prev) => {
        const hasAnyToHide = prev.some(
          (o) => isExcelPartnerOrder(o) && o.scheduledDate && ignoredDates.has(o.scheduledDate)
        );
        if (!hasAnyToHide) return prev;
        return prev.filter(
          (o) => !(isExcelPartnerOrder(o) && o.scheduledDate && ignoredDates.has(o.scheduledDate))
        );
      });
    }

    // Se o usuário removeu alguma data de férias anteriormente bloqueada, re-sincroniza a planilha automaticamente
    let removedAnyIgnoredDate = false;
    for (const prevDate of prevPartnerIgnoredDatesRef.current) {
      if (!ignoredDates.has(prevDate)) {
        removedAnyIgnoredDate = true;
        break;
      }
    }
    prevPartnerIgnoredDatesRef.current = ignoredDates;

    if (removedAnyIgnoredDate && isAdminRoute && authUserId) {
      void syncPartnerSpreadsheet();
    }
  }, [settings.blockedDates, isClient, isAdminRoute, authUserId]);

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
        const deletedSigs = deletedPartnerSignaturesRef.current;
        const cloudOverrides = partnerOverridesRef.current;

        // Só mantém oculta uma encomenda da planilha se ela foi excluída COM A MESMA assinatura de texto
        // OU se cair em uma data de férias/recesso configurada para ignorar a planilha.
        const autoRestoredIds: string[] = [];
        let hiddenCount = 0;
        let vacationSkippedCount = 0;
        const vacationIgnoredDates = getPartnerIgnoredDatesSet(
          latestStateRef.current.settings.blockedDates
        );

        const activeLive = liveOrders.filter((liveOrd) => {
          if (liveOrd.scheduledDate && vacationIgnoredDates.has(liveOrd.scheduledDate)) {
            vacationSkippedCount += 1;
            return false;
          }
          if (!deletedSet.has(liveOrd.id)) return true;
          const savedSig = deletedSigs[liveOrd.id];
          const liveSig = getPartnerOrderSignature(liveOrd);
          if (savedSig && savedSig === liveSig) {
            hiddenCount += 1;
            return false;
          }
          autoRestoredIds.push(liveOrd.id);
          return true;
        });

        setHiddenPartnerOrdersCount(hiddenCount);

        if (autoRestoredIds.length > 0) {
          const restoredSet = new Set(autoRestoredIds);
          const cleanedDeleted = currentDeleted.filter((id) => !restoredSet.has(id));
          for (const id of autoRestoredIds) {
            delete deletedPartnerSignaturesRef.current[id];
          }
          try {
            localStorage.setItem('ana_melo_deleted_order_ids_v1', JSON.stringify(cleanedDeleted));
            localStorage.setItem(
              'ana_melo_deleted_partner_sigs_v1',
              JSON.stringify(deletedPartnerSignaturesRef.current)
            );
          } catch {}
          markDirty('partner_overrides');
          setDeletedOrderIds(cleanedDeleted);
        }

        const hasLegacyExcelStateToMigrate = activeLive.some((liveOrd) => {
          if (cloudOverrides[liveOrd.id]) return false;
          const existing = latestStateRef.current.orders.find((p) => p.id === liveOrd.id);
          if (!existing) return false;
          return Boolean(
            existing.editedManually ||
              existing.paymentConfirmedByUser ||
              existing.orderStatus !== liveOrd.orderStatus ||
              existing.partnerPayoutId
          );
        });
        if (hasLegacyExcelStateToMigrate) {
          markDirty('partner_overrides');
        }

        setOrders((prev) => {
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
                partnerPayoutId: existing.partnerPayoutId,
                partnerPayoutLabel: existing.partnerPayoutLabel,
                notes: liveOrd.notes || existing.notes,
              };
            }
            return liveOrd;
          });

          // PRESERVA 100% de todas as encomendas que NÃO vieram do Excel (inclusive encomendas manuais com source='partner_excel'!)
          const preservedOrders = prev.filter(
            (o) => !liveIds.has(o.id) && !isExcelPartnerOrder(o)
          );
          return [...mergedLive, ...preservedOrders];
        });

        setLastSpreadsheetSync(new Date());

        const details: string[] = [];
        if (autoRestoredIds.length > 0) {
          details.push(`${autoRestoredIds.length} restaurada(s)`);
        }
        if (vacationSkippedCount > 0) {
          details.push(`${vacationSkippedCount} oculta(s) por férias/recesso`);
        }

        return {
          success: true,
          count: activeLive.length,
          message:
            details.length > 0
              ? `${activeLive.length} encomendas sincronizadas (${details.join(' · ')})!`
              : `${activeLive.length} encomendas sincronizadas diretamente da planilha do OneDrive!`,
        };
      }

      if (data?.error) {
        console.warn('[syncPartnerSpreadsheet] API retornou erro:', res.status, data.error);
        return {
          success: false,
          count: 0,
          message: String(data.error),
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

  const restoreHiddenPartnerOrders = async (): Promise<void> => {
    const cleaned = latestStateRef.current.deletedOrderIds.filter(
      (id) => !isExcelPartnerOrder({ id })
    );
    deletedPartnerSignaturesRef.current = {};
    try {
      localStorage.setItem('ana_melo_deleted_order_ids_v1', JSON.stringify(cleaned));
      localStorage.removeItem('ana_melo_deleted_partner_sigs_v1');
    } catch {}
    markDirty('partner_overrides');
    setDeletedOrderIds(cleaned);
    setHiddenPartnerOrdersCount(0);
    await syncPartnerSpreadsheet();
  };

  // Sincroniza pedidos do site e manuais salvos no Supabase (`site_orders`)
  const syncSupabaseOrders = async () => {
    const remoteOrders = await fetchOrdersFromSupabase();
    if (!remoteOrders) return;

    let currentDeleted = latestStateRef.current.deletedOrderIds;
    try {
      const s = localStorage.getItem('ana_melo_deleted_order_ids_v1');
      if (s) currentDeleted = JSON.parse(s);
    } catch {}
    const deletedSet = new Set(currentDeleted);

    const vacationIgnoredDates = getPartnerIgnoredDatesSet(
      latestStateRef.current.settings.blockedDates
    );
    const activeRemote = remoteOrders.filter(
      (o) =>
        !deletedSet.has(o.id) &&
        !(isExcelPartnerOrder(o) && o.scheduledDate && vacationIgnoredDates.has(o.scheduledDate))
    );
    const remoteMap = new Map(activeRemote.map((o) => [o.id, o]));

    // Identifica encomendas reais criadas localmente que ainda não estão no Supabase (ex: criadas antes/offline)
    const unsyncedLocalOrders: Order[] = [];

    setOrders((prev) => {
      const prevMap = new Map(prev.map((o) => [o.id, o]));
      const cloudOverrides = partnerOverridesRef.current;
      const mergedRemote = activeRemote.map((remoteOrd) => {
        const localOrd = prevMap.get(remoteOrd.id);
        // Para pedidos legados da planilha salvos anteriormente em site_orders, nunca sobrescreve dados frescos do Excel nem partner_overrides
        if (isExcelPartnerOrder(remoteOrd)) {
          const override = cloudOverrides[remoteOrd.id];
          if (localOrd) {
            return override ? applyPartnerOverrideToOrder(localOrd, override) : localOrd;
          }
          return override ? applyPartnerOverrideToOrder(remoteOrd, override) : remoteOrd;
        }
        // Protege edições feitas nos últimos 8s contra sobrescrita por resposta atrasada
        if (localOrd && !canHydrateOrder(remoteOrd.id)) {
          return localOrd;
        }
        return remoteOrd;
      });

      const localOnly = prev.filter((o) => {
        if (deletedSet.has(o.id)) return false;
        if (remoteMap.has(o.id)) return false;
        // Se for pedido real criado manualmente (não Excel e não mock inicial), sobe automaticamente pro Supabase!
        if (!isExcelPartnerOrder(o) && !INITIAL_MOCK_ORDER_IDS.has(o.id)) {
          unsyncedLocalOrders.push(o);
        }
        return true;
      });

      return [...mergedRemote, ...localOnly];
    });

    if (unsyncedLocalOrders.length > 0) {
      for (const ord of unsyncedLocalOrders) {
        pendingOrderUpsertsRef.current.set(ord.id, ord);
      }
      void flushAllPendingWrites();
    }

    // Auto-captura novos pedidos elegíveis vindos do site/nuvem + contas registradas na loja para Clientes & Fidelidade
    if (latestStateRef.current.isAdminRoute) {
      const currentCustomers = latestStateRef.current.customers;
      let nextCustomers = currentCustomers;

      if (activeRemote.length > 0) {
        const knownOrderIds = new Set<string>();
        for (const c of nextCustomers) {
          for (const ev of c.events) {
            if (ev.lastOrderId) knownOrderIds.add(ev.lastOrderId);
          }
        }
        const newEligible = activeRemote.filter(
          (o) => !INITIAL_MOCK_ORDER_IDS.has(o.id) && !knownOrderIds.has(o.id) && isEligibleLoyaltyOrder(o)
        );
        if (newEligible.length > 0) {
          nextCustomers = backfillCustomersFromOrders(nextCustomers, newEligible);
        }
      }

      const registeredAccounts = await fetchRegisteredCustomerAccountsForAdmin();
      if (registeredAccounts.length > 0) {
        nextCustomers = mergeRegisteredAccountsIntoCustomers(nextCustomers, registeredAccounts);
      }

      if (safeJsonDiff(nextCustomers, currentCustomers)) {
        markDirty('customers');
        setCustomers(nextCustomers);
      }
    }
  };

  // Motor principal de sincronização + Realtime — reage imediatamente a mudança de rota (`/admin`) e login (`authUserId`)!
  useEffect(() => {
    if (!isClient) return;

    const runSync = async () => {
      if (isAdminRoute && authUserId) {
        // Ordem estrita sem corrida:
        // 1) envia pendentes locais -> 2) baixa nuvem (inclui partner_overrides) -> 3) baixa site_orders -> 4) planilha OneDrive
        await flushAllPendingWrites();
        await pullFromCloud();
        await syncSupabaseOrders();
        void syncPartnerSpreadsheet();
      } else if (!isAdminRoute) {
        await syncPublicCloudState();
      }
    };

    const initialTimer = setTimeout(() => {
      void runSync();
    }, 150);

    const interval = setInterval(() => {
      if (isAdminRoute && authUserId) {
        void runSync();
      }
    }, 30000);

    const handleFocus = () => {
      void runSync();
    };
    const handleOnline = () => {
      void flushAllPendingWrites().then(() => runSync());
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runSync();
      } else {
        void flushAllPendingWrites();
      }
    };
    const handlePageHide = () => {
      void flushAllPendingWrites();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibility);

    // Sincronização em TEMPO REAL (Supabase Realtime) — sempre recriada com o JWT autenticado correto!
    const applyRealtimeStateRow = (key: StoreStateKey, data: unknown) => {
      if (!canHydrateKey(key) || data === undefined || data === null) return;
      switch (key) {
        case 'categories':
          if (Array.isArray(data)) setCategories(data as Category[]);
          break;
        case 'products':
          if (Array.isArray(data)) setProducts(data as Product[]);
          break;
        case 'gallery':
          if (Array.isArray(data)) setGalleryPhotos(data as GalleryPhoto[]);
          break;
        case 'custom_options':
          if (Array.isArray(data)) setCustomOptions(data as CustomOrderOption[]);
          break;
        case 'public_settings':
          if (!isAdminRoute && typeof data === 'object') {
            const pub = data as Partial<PublicStoreSettings>;
            setSettings((prev) => ({
              ...prev,
              ...pub,
              blockedDates: pub.blockedDates ?? prev.blockedDates,
            }));
          }
          break;
        case 'settings':
          if (isAdminRoute && typeof data === 'object') {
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
          if (isAdminRoute && Array.isArray(data)) setIngredients(data as Ingredient[]);
          break;
        case 'stock_movements':
          if (isAdminRoute && Array.isArray(data)) setStockMovements(data as StockMovement[]);
          break;
        case 'inventory_sessions':
          if (isAdminRoute && Array.isArray(data)) setInventorySessions(data as InventorySession[]);
          break;
        case 'shopping_list':
          if (isAdminRoute && Array.isArray(data)) setShoppingList(data as ShoppingListItem[]);
          break;
        case 'recipes':
          if (isAdminRoute && Array.isArray(data)) setRecipes(data as Recipe[]);
          break;
        case 'transactions':
          if (isAdminRoute && Array.isArray(data)) setTransactions(data as FinancialTransaction[]);
          break;
        case 'financial_plan':
          if (isAdminRoute && data && typeof data === 'object') {
            const remotePlan = data as Partial<FinancialPlan>;
            setFinancialPlan({
              ...DEFAULT_FINANCIAL_PLAN,
              ...remotePlan,
              investments: Array.isArray(remotePlan.investments) ? remotePlan.investments : [],
            });
          }
          break;
        case 'quotes':
          if (isAdminRoute && Array.isArray(data)) setQuotes(data as Quote[]);
          break;
        case 'production_tasks':
          if (isAdminRoute && Array.isArray(data)) setProductionTasks(data as ProductionTask[]);
          break;
        case 'customers':
          if (isAdminRoute && Array.isArray(data)) setCustomers(data as CustomerProfile[]);
          break;
        case 'partner_events':
          if (isAdminRoute && Array.isArray(data)) setPartnerEvents(data as PartnerCalendarEvent[]);
          break;
        case 'partner_overrides':
          if (isAdminRoute && typeof data === 'object') {
            const remotePayload = data as PartnerOverridesPayload;
            const remoteOverrides = remotePayload.overrides || {};
            const remoteDeleted = Array.isArray(remotePayload.deletedOrderIds)
              ? remotePayload.deletedOrderIds
              : [];
            const remoteSigs =
              remotePayload.deletedPartnerSignatures && typeof remotePayload.deletedPartnerSignatures === 'object'
                ? remotePayload.deletedPartnerSignatures
                : {};
            partnerOverridesRef.current = remoteOverrides;
            deletedPartnerSignaturesRef.current = remoteSigs;
            try {
              localStorage.setItem('ana_melo_partner_overrides_v1', JSON.stringify(remoteOverrides));
              localStorage.setItem('ana_melo_deleted_order_ids_v1', JSON.stringify(remoteDeleted));
              localStorage.setItem('ana_melo_deleted_partner_sigs_v1', JSON.stringify(remoteSigs));
            } catch {}
            setDeletedOrderIds(remoteDeleted);
            const deletedSet = new Set(remoteDeleted);
            setOrders((prev) =>
              prev
                .filter((o) => {
                  if (!deletedSet.has(o.id)) return true;
                  if (isExcelPartnerOrder(o)) {
                    const sig = remoteSigs[o.id];
                    return !(sig && sig === getPartnerOrderSignature(o));
                  }
                  return false;
                })
                .map((o) =>
                  isExcelPartnerOrder(o) ? applyPartnerOverrideToOrder(o, remoteOverrides[o.id]) : o
                )
            );
          }
          break;
      }
      setLastCloudSyncAt(new Date());
      setCloudSyncState('synced');
    };

    const client = supabase;
    const channelName = isAdminRoute && authUserId
      ? `ana-melo-admin-sync-${authUserId.slice(0, 8)}`
      : 'ana-melo-public-sync';

    const realtimeChannel =
      client && isSupabaseConfigured
        ? client
            .channel(channelName)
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
              (payload) => {
                if (!isAdminRoute || !authUserId) return;
                if (payload.eventType === 'DELETE') {
                  const deletedId = (payload.old as { id?: string } | undefined)?.id;
                  if (deletedId && canHydrateOrder(deletedId)) {
                    setOrders((prev) => prev.filter((o) => o.id !== deletedId));
                  }
                  return;
                }
                const row = payload.new as { id?: string; order_data?: Order } | undefined;
                if (row?.order_data && row.order_data.id && canHydrateOrder(row.order_data.id)) {
                  const incoming = row.order_data;
                  setOrders((prev) => {
                    const exists = prev.some((o) => o.id === incoming.id);
                    return exists
                      ? prev.map((o) => (o.id === incoming.id ? incoming : o))
                      : [incoming, ...prev];
                  });
                } else {
                  void syncSupabaseOrders();
                }
              }
            )
            .subscribe()
        : null;

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (client && realtimeChannel) {
        void client.removeChannel(realtimeChannel);
      }
    };
  }, [isClient, isAdminRoute, authUserId, settings.partnerSpreadsheetUrl]);

  // Funções de Transações Financeiras
  const addTransaction = (tx: Omit<FinancialTransaction, 'id'>) => {
    const newTx: FinancialTransaction = {
      ...tx,
      id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    };
    markDirty('transactions');
    setTransactions((prev) => [newTx, ...prev]);
  };

  const addTransactionsBatch = (
    txs: Array<Omit<FinancialTransaction, 'id'>>
  ): FinancialTransaction[] => {
    if (!Array.isArray(txs) || txs.length === 0) return [];
    const now = Date.now();
    const created: FinancialTransaction[] = txs.map((tx, idx) => ({
      ...tx,
      id: `tr-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    }));
    markDirty('transactions');
    setTransactions((prev) => [...created, ...prev]);
    return created;
  };

  const updateTransaction = (id: string, updates: Partial<Omit<FinancialTransaction, 'id'>>) => {
    markDirty('transactions');
    setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));
  };

  const settleTransactions = (
    ids: string[],
    options: { paid: boolean; paidAt?: string }
  ): number => {
    const idSet = new Set(ids);
    if (idSet.size === 0) return 0;
    const paidDate = options.paidAt || getLocalDateString();
    let affected = 0;

    for (const t of latestStateRef.current.transactions) {
      if (!idSet.has(t.id)) continue;
      const isCurrentlyPending = t.status === 'pending';
      if ((options.paid && isCurrentlyPending) || (!options.paid && !isCurrentlyPending)) {
        affected += 1;
      }
    }

    if (affected === 0) return 0;

    markDirty('transactions');
    setTransactions((prev) =>
      prev.map((t) => {
        if (!idSet.has(t.id)) return t;
        if (options.paid) {
          return {
            ...t,
            status: 'paid',
            paidAt: paidDate,
          };
        }
        return {
          ...t,
          status: 'pending',
          paidAt: undefined,
        };
      })
    );

    return affected;
  };

  const deleteTransaction = (id: string) => {
    markDirty('transactions');
    setTransactions((prev) => prev.filter((t) => t.id !== id));
  };

  const deleteTransactionsBatch = (ids: string[]) => {
    const idSet = new Set(ids);
    if (idSet.size === 0) return;
    markDirty('transactions');
    setTransactions((prev) => prev.filter((t) => !idSet.has(t.id)));
  };

  // Planejamento Estratégico, Potes & Investimentos
  const updateFinancialPlan = (updates: Partial<FinancialPlan>) => {
    markDirty('financial_plan');
    setFinancialPlan((prev) => ({
      ...prev,
      ...updates,
    }));
  };

  const addInvestmentGoal = (goal: Omit<InvestmentGoal, 'id' | 'createdAt' | 'status'>) => {
    const created: InvestmentGoal = {
      ...goal,
      id: `invg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      status: 'planned',
      createdAt: new Date().toISOString(),
    };
    markDirty('financial_plan');
    setFinancialPlan((prev) => ({
      ...prev,
      investments: [created, ...prev.investments],
    }));
  };

  const updateInvestmentGoal = (id: string, updates: Partial<Omit<InvestmentGoal, 'id'>>) => {
    markDirty('financial_plan');
    setFinancialPlan((prev) => ({
      ...prev,
      investments: prev.investments.map((g) => (g.id === id ? { ...g, ...updates } : g)),
    }));
  };

  const deleteInvestmentGoal = (id: string) => {
    markDirty('financial_plan');
    setFinancialPlan((prev) => ({
      ...prev,
      investments: prev.investments.filter((g) => g.id !== id),
    }));
  };

  // Orçamentos & Propostas CRM
  const addQuote = (
    quote: Omit<Quote, 'id' | 'quoteNumber' | 'publicToken' | 'createdAt' | 'updatedAt'> & {
      quoteNumber?: string;
      publicToken?: string;
    }
  ): Quote => {
    const nowIso = new Date().toISOString();
    const created: Quote = {
      ...quote,
      id: `orc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      quoteNumber: quote.quoteNumber || generateQuoteNumber(latestStateRef.current.quotes),
      publicToken: quote.publicToken || generateQuoteToken(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    markDirty('quotes');
    setQuotes((prev) => [created, ...prev]);
    return created;
  };

  const updateQuote = (id: string, updates: Partial<Omit<Quote, 'id' | 'createdAt'>>) => {
    markDirty('quotes');
    const nowIso = new Date().toISOString();
    setQuotes((prev) =>
      prev.map((q) => (q.id === id ? { ...q, ...updates, updatedAt: nowIso } : q))
    );
  };

  const deleteQuote = (id: string) => {
    markDirty('quotes');
    setQuotes((prev) => prev.filter((q) => q.id !== id));
  };

  const duplicateQuote = (id: string): Quote | null => {
    const original = latestStateRef.current.quotes.find((q) => q.id === id);
    if (!original) return null;
    const nowIso = new Date().toISOString();
    const copy: Quote = {
      ...original,
      id: `orc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      quoteNumber: generateQuoteNumber(latestStateRef.current.quotes),
      publicToken: generateQuoteToken(),
      status: 'draft',
      sentAt: undefined,
      approvedAt: undefined,
      convertedOrderId: undefined,
      convertedOrderNumber: undefined,
      items: original.items.map((it, idx) => ({
        ...it,
        id: `qi-${Date.now()}-${idx}`,
      })),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    markDirty('quotes');
    setQuotes((prev) => [copy, ...prev]);
    return copy;
  };

  const convertQuoteToOrder = (id: string): Order | null => {
    const quote = latestStateRef.current.quotes.find((q) => q.id === id);
    if (!quote) return null;
    const payload = buildOrderPayloadFromQuote(quote);
    const createdOrder = addOrder(
      {
        ...payload,
        orderStatus: 'received',
      },
      quote.eventLabel?.trim()
        ? {
            eventLabel: quote.eventLabel.trim(),
            eventType: quote.eventType || 'birthday_kids',
          }
        : undefined
    );
    const nowIso = new Date().toISOString();
    markDirty('quotes');
    setQuotes((prev) =>
      prev.map((q) =>
        q.id === id
          ? {
              ...q,
              status: 'approved',
              approvedAt: q.approvedAt || nowIso,
              convertedOrderId: createdOrder.id,
              convertedOrderNumber: createdOrder.orderNumber,
              updatedAt: nowIso,
            }
          : q
      )
    );
    return createdOrder;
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

  // ==================== BASE DE CLIENTES & FIDELIDADE ====================
  const addCustomer = (data: {
    name: string;
    phone: string;
    notes?: string;
    initialEvent?: Omit<CustomerAnniversaryEvent, 'id'>;
  }): CustomerProfile => {
    const nowIso = new Date().toISOString();
    const digits = normalizePhoneDigits(data.phone);
    const events: CustomerAnniversaryEvent[] = data.initialEvent
      ? [
          {
            ...data.initialEvent,
            id: `cevt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          },
        ]
      : [];

    const newCustomer: CustomerProfile = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: data.name.trim(),
      phone: data.phone.trim(),
      phoneDigits: digits,
      notes: data.notes?.trim() || undefined,
      optOut: false,
      totalOrdersCount: 0,
      totalSpent: 0,
      events,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    markDirty('customers');
    setCustomers((prev) => [newCustomer, ...prev]);
    return newCustomer;
  };

  const updateCustomer = (id: string, updates: Partial<Omit<CustomerProfile, 'id'>>) => {
    markDirty('customers');
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const nextPhone = updates.phone !== undefined ? updates.phone.trim() : c.phone;
        return {
          ...c,
          ...updates,
          phone: nextPhone,
          phoneDigits: updates.phone !== undefined ? normalizePhoneDigits(nextPhone) : c.phoneDigits,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  const deleteCustomer = (id: string) => {
    markDirty('customers');
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  };

  const addCustomerEvent = (customerId: string, event: Omit<CustomerAnniversaryEvent, 'id'>) => {
    const newEvt: CustomerAnniversaryEvent = {
      ...event,
      id: `cevt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    };
    markDirty('customers');
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === customerId
          ? { ...c, events: [...c.events, newEvt], updatedAt: new Date().toISOString() }
          : c
      )
    );
  };

  const updateCustomerEvent = (
    customerId: string,
    eventId: string,
    updates: Partial<Omit<CustomerAnniversaryEvent, 'id'>>
  ) => {
    markDirty('customers');
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        return {
          ...c,
          events: c.events.map((ev) => (ev.id === eventId ? { ...ev, ...updates } : ev)),
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  const deleteCustomerEvent = (customerId: string, eventId: string) => {
    markDirty('customers');
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        return {
          ...c,
          events: c.events.filter((ev) => ev.id !== eventId),
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  const markCustomerEventStatus = (
    customerId: string,
    eventId: string,
    status: CustomerEventStatus,
    targetYear: number,
    channel?: 'baileys' | 'whatsapp_manual'
  ) => {
    markDirty('customers');
    const nowIso = new Date().toISOString();
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        return {
          ...c,
          events: c.events.map((ev) => {
            if (ev.id !== eventId) return ev;
            return {
              ...ev,
              status,
              statusYear: targetYear,
              ...(status === 'contacted'
                ? {
                    lastContactedYear: targetYear,
                    lastContactedAt: nowIso,
                    lastContactChannel: channel || ev.lastContactChannel,
                  }
                : {}),
            };
          }),
          updatedAt: nowIso,
        };
      })
    );
  };

  const importCustomersFromOrdersHistory = (): number => {
    const snap = latestStateRef.current;
    const merged = backfillCustomersFromOrders(snap.customers, snap.orders);
    if (safeJsonDiff(merged, snap.customers)) {
      markDirty('customers');
      setCustomers(merged);
    }
    return merged.length;
  };

  const sendLoyaltyReminderViaBaileys = async (
    customer: CustomerProfile,
    event: CustomerAnniversaryEvent,
    targetYear: number,
    customMessage?: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (!hasValidPhone(customer.phone)) {
      return { success: false, error: 'Este cliente não possui WhatsApp válido cadastrado.' };
    }

    const message =
      customMessage?.trim() ||
      buildLoyaltyWhatsAppMessage(customer, event, latestStateRef.current.settings);

    try {
      const authHeaders = await getAdminAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/whatsapp/send-loyalty', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          phone: customer.phone,
          message,
          customerName: customer.name,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        return {
          success: false,
          error: data?.error || 'Não foi possível enviar pelo Baileys agora.',
        };
      }

      markCustomerEventStatus(customer.id, event.id, 'contacted', targetYear, 'baileys');
      return { success: true };
    } catch {
      return { success: false, error: 'Falha de conexão ao enviar via WhatsApp Baileys.' };
    }
  };

  // Disparo automático via Baileys (apenas se habilitado nas configurações, em horário comercial 08h-20h)
  useEffect(() => {
    if (!isClient || !isAdminRoute || !authUserId) return;
    if (!settings.loyaltyAutoSendBaileys) return;

    let cancelled = false;

    const runAutoLoyaltyDispatch = async () => {
      const now = new Date();
      const hour = now.getHours();
      if (hour < 8 || hour >= 20) return; // Respeita horário comercial

      const todayLocal = getLocalDateString(now);
      const leadDays = settings.loyaltyReminderDaysBefore ?? DEFAULT_LOYALTY_REMINDER_DAYS;
      const dueList: Array<{ customer: CustomerProfile; event: CustomerAnniversaryEvent; targetYear: number }> = [];

      for (const customer of latestStateRef.current.customers) {
        if (customer.optOut || !hasValidPhone(customer.phone)) continue;
        for (const ev of customer.events) {
          const info = getEventUpcomingInfo(ev, todayLocal, leadDays, Boolean(customer.optOut));
          const key = `${customer.id}:${ev.id}:${info.targetYear}`;
          if (info.isDueNow && !autoSentLoyaltyIdsRef.current.has(key)) {
            dueList.push({ customer, event: ev, targetYear: info.targetYear });
          }
        }
      }

      if (dueList.length === 0) return;

      // Confirma que o Baileys está conectado antes de tentar disparar
      try {
        const authHeaders = await getAdminAuthHeaders();
        const statusRes = await fetch('/api/whatsapp/status', { headers: authHeaders, cache: 'no-store' });
        const statusData = await statusRes.json();
        if (!statusRes.ok || statusData?.status !== 'connected') return;
      } catch {
        return;
      }

      // Envia no máximo 2 lembretes por ciclo com pausa segura para evitar bloqueio de WhatsApp
      for (const item of dueList.slice(0, 2)) {
        if (cancelled) break;
        const key = `${item.customer.id}:${item.event.id}:${item.targetYear}`;
        autoSentLoyaltyIdsRef.current.add(key);
        const res = await sendLoyaltyReminderViaBaileys(item.customer, item.event, item.targetYear);
        if (!res.success) {
          autoSentLoyaltyIdsRef.current.delete(key);
          break;
        }
        await new Promise((r) => setTimeout(r, 3500));
      }
    };

    const timer = setTimeout(() => {
      void runAutoLoyaltyDispatch();
    }, 4000);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isClient,
    isAdminRoute,
    authUserId,
    settings.loyaltyAutoSendBaileys,
    settings.loyaltyReminderDaysBefore,
    customers.length,
  ]);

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
        saveSettingsNow,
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
        stockMovements,
        inventorySessions,
        shoppingList,
        addIngredient,
        addIngredientsBatch,
        updateIngredient,
        deleteIngredient,
        adjustStock,
        consumeStockBatch,
        applyPurchaseToStock,
        reconcilePurchaseStockEdit,
        revertPurchaseFromStock,
        registerReadyProductionBatch,
        registerStockWaste,
        revertStockMovement,
        applyInventoryCount,
        addShoppingItem,
        addShoppingItemsBatch,
        toggleShoppingItem,
        updateShoppingItem,
        deleteShoppingItem,
        clearCheckedShoppingItems,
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
        settlePartnerOrders,
        syncPartnerSpreadsheet,
        isSyncingPartnerSpreadsheet,
        lastSpreadsheetSync,
        hiddenPartnerOrdersCount,
        restoreHiddenPartnerOrders,
        cloudSyncState,
        lastCloudSyncAt,
        cloudSyncError,
        pullFromCloud,
        pushAllLocalToCloud,
        addBlockedDate,
        removeBlockedDate,
        transactions,
        addTransaction,
        addTransactionsBatch,
        updateTransaction,
        settleTransactions,
        deleteTransaction,
        deleteTransactionsBatch,
        financialPlan,
        updateFinancialPlan,
        addInvestmentGoal,
        updateInvestmentGoal,
        deleteInvestmentGoal,
        quotes,
        addQuote,
        updateQuote,
        deleteQuote,
        duplicateQuote,
        convertQuoteToOrder,
        productionTasks,
        addProductionTask,
        addProductionTasksBulk,
        toggleProductionTask,
        updateProductionTask,
        deleteProductionTask,
        clearCompletedProductionTasks,
        customers,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        addCustomerEvent,
        updateCustomerEvent,
        deleteCustomerEvent,
        markCustomerEventStatus,
        importCustomersFromOrdersHistory,
        sendLoyaltyReminderViaBaileys,
        galleryPhotos,
        addGalleryPhoto,
        addGalleryPhotosBulk,
        updateGalleryPhoto,
        deleteGalleryPhoto,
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
