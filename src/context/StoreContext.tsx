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
import {
  fetchOrdersFromSupabase,
  upsertOrderInSupabase,
  deleteOrderFromSupabase,
} from '@/lib/orders-db';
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
  // Carregar do localStorage ou usar mock inicial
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

  useEffect(() => {
    setIsClient(true);
    try {
      // Limpeza de cache antigo para garantir que os dados reais da Ana Melo Confeitaria sejam aplicados
      ['ana_melo_settings', 'ana_melo_orders', 'ana_melo_products', 'ana_melo_categories',
       'ana_melo_settings_v3', 'ana_melo_products_v3', 'ana_melo_categories_v3', 'ana_melo_custom_options_v3', 'ana_melo_custom_options_v5',
       'ana_melo_products_v5', 'ana_melo_categories_v5'].forEach(k => {
        try { localStorage.removeItem(k); } catch {}
      });

      const savedSettings = localStorage.getItem('ana_melo_settings_v7') || localStorage.getItem('ana_melo_settings_v6') || localStorage.getItem('ana_melo_settings_v5');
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
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCategories(parsed);
        } else {
          setCategories(initialCategories);
        }
      } else {
        setCategories(initialCategories);
      }

      const savedProducts = localStorage.getItem('ana_melo_products_v6');
      if (savedProducts) {
        const parsed = JSON.parse(savedProducts);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setProducts(parsed);
        } else {
          setProducts(initialProducts);
        }
      } else {
        setProducts(initialProducts);
      }

      const savedCustomOptions = localStorage.getItem('ana_melo_custom_options_v6');
      if (savedCustomOptions) {
        const parsed = JSON.parse(savedCustomOptions);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCustomOptions(parsed);
        } else {
          setCustomOptions(initialCustomOptions);
        }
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
        // Remove automaticamente avisos/acontecimentos (ex: "INICIO FÉRIAS") que possam ter ficado em cache como encomenda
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
            // Regra quinzenal do parceiro: limpa marcação automática antiga de "paid" por data passada
            // quando o acerto não foi confirmado manualmente pelo usuário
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
    } catch (e) {
      console.warn('Erro ao carregar localStorage:', e);
    }
  }, []);

  // Salvar no localStorage sempre que houver alterações
  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_settings_v7', JSON.stringify(settings));
  }, [settings, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_categories_v6', JSON.stringify(categories));
  }, [categories, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_products_v6', JSON.stringify(products));
  }, [products, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_custom_options_v6', JSON.stringify(customOptions));
  }, [customOptions, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_ingredients_v5', JSON.stringify(ingredients));
  }, [ingredients, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_recipes_v1', JSON.stringify(recipes));
  }, [recipes, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_orders_v5', JSON.stringify(orders));
  }, [orders, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_partner_events_v1', JSON.stringify(partnerEvents));
  }, [partnerEvents, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_transactions_v5', JSON.stringify(transactions));
  }, [transactions, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_production_tasks_v1', JSON.stringify(productionTasks));
  }, [productionTasks, isClient]);

  useEffect(() => {
    if (!isClient) return;
    localStorage.setItem('ana_melo_cart', JSON.stringify(cart));
  }, [cart, isClient]);

  // Funções de Settings
  const updateSettings = (newSettings: Partial<StoreSettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
  };

  // Funções de Categorias
  const addCategory = (category: Omit<Category, 'id'>) => {
    const newCat: Category = { ...category, id: `cat-${Date.now()}` };
    setCategories((prev) => [...prev, newCat]);
  };

  const updateCategory = (id: string, updates: Partial<Category>) => {
    setCategories((prev) => prev.map((cat) => (cat.id === id ? { ...cat, ...updates } : cat)));
  };

  const deleteCategory = (id: string) => {
    setCategories((prev) => prev.filter((cat) => cat.id !== id));
  };

  // Funções de Produtos
  const addProduct = (product: Omit<Product, 'id'>) => {
    const newProd: Product = { ...product, id: `prod-${Date.now()}` };
    setProducts((prev) => [newProd, ...prev]);
  };

  const updateProduct = (id: string, updates: Partial<Product>) => {
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, ...updates } : p)));
  };

  const deleteProduct = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  // Funções de Opções de Encomenda
  const addCustomOption = (opt: Omit<CustomOrderOption, 'id'>) => {
    const newOpt: CustomOrderOption = { ...opt, id: `opt-${Date.now()}` };
    setCustomOptions((prev) => [...prev, newOpt]);
  };

  const updateCustomOption = (id: string, updates: Partial<CustomOrderOption>) => {
    setCustomOptions((prev) => prev.map((o) => (o.id === id ? { ...o, ...updates } : o)));
  };

  const deleteCustomOption = (id: string) => {
    setCustomOptions((prev) => prev.filter((o) => o.id !== id));
  };

  // Funções de Insumos & Estoque
  const addIngredient = (ing: Omit<Ingredient, 'id' | 'costPerUnit'>) => {
    const costPerUnit = ing.packageQuantity > 0 ? ing.packageCost / ing.packageQuantity : 0;
    const newIng: Ingredient = { ...ing, id: `ing-${Date.now()}`, costPerUnit };
    setIngredients((prev) => [...prev, newIng]);
  };

  const updateIngredient = (id: string, updates: Partial<Ingredient>) => {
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
    setIngredients((prev) => prev.filter((i) => i.id !== id));
  };

  const adjustStock = (id: string, deltaQuantity: number, reason: string) => {
    setIngredients((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const newStock = Math.max(0, i.currentStock + deltaQuantity);
        return { ...i, currentStock: newStock };
      })
    );

    // Se for compra de reposição (delta positivo), registra despesa financeira automática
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
    setRecipes((prev) => {
      const exists = prev.some((r) => r.id === normalized.id);
      if (exists) {
        return prev.map((r) => (r.id === normalized.id ? normalized : r));
      }
      return [...prev, normalized];
    });
  };

  const deleteRecipe = (id: string) => {
    setRecipes((prev) => prev.filter((r) => r.id !== id));
  };

  // Funções de Pedidos (Kanban)
  const addOrder = (orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt'>): Order => {
    const nextNumber = orders.length > 0 ? Math.max(...orders.map((o) => parseInt(o.orderNumber.replace(/\D/g, '') || '100', 10))) + 1 : 101;
    const newOrder: Order = {
      ...orderData,
      id: `ord-${Date.now()}`,
      orderNumber: `#${nextNumber}`,
      isPreOrder: orderData.isPreOrder ?? true,
      createdAt: new Date().toISOString(),
    };

    setOrders((prev) => [newOrder, ...prev]);

    // Salva pedido no Supabase para sincronizar entre o celular do cliente e o painel Admin
    upsertOrderInSupabase(newOrder);

    // Registrar no financeiro se já estiver pago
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

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        let updated: Order;
        // Pedidos feitos pelo SITE: ao marcar como Entregue ('finished'), detecta automaticamente o pagamento do restante
        // Pedidos do PARCEIRO: entregar NÃO altera pagamento (só entra no caixa quando o acerto quinzenal for registrado)
        // Pedidos MANUAIS (WhatsApp / Boca a Boca): pagamento controlado manualmente pelo usuário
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

    // Se a automação de WhatsApp estiver ativada, envia notificação automática via API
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
    const todayLocal = getLocalDateString();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const depositAmount = o.depositAmount ?? Math.round((o.totalAmount / 2) * 100) / 100;
        const remainingAmount = o.remainingAmount ?? Math.max(0, Math.round((o.totalAmount - depositAmount) * 100) / 100);
        const bothPaid = depositPaid && (o.remainingPaid ?? false);
        const updated: Order = {
          ...o,
          paymentScheme: 'half_deposit',
          depositAmount,
          remainingAmount,
          depositPaid,
          paymentConfirmedByUser: depositPaid || (o.remainingPaid ?? false),
          paidAt: depositPaid ? (o.paidAt || todayLocal) : o.paidAt,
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
    const todayLocal = getLocalDateString();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const depositAmount = o.depositAmount ?? Math.round((o.totalAmount / 2) * 100) / 100;
        const remainingAmount = o.remainingAmount ?? Math.max(0, Math.round((o.totalAmount - depositAmount) * 100) / 100);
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

  // Acerto Quinzenal do Parceiro: marca todas as encomendas da 1ª quinzena (01–15), 2ª quinzena (16–31) ou mês inteiro como pagas/pendentes
  const settlePartnerFortnight = (
    yearMonth: string,
    fortnight: 1 | 2 | 'all',
    paid: boolean
  ): number => {
    const todayLocal = getLocalDateString();
    let affectedCount = 0;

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
    setSettings((prev) => ({
      ...prev,
      blockedDates: [...(prev.blockedDates || []), newBlocked],
    }));
  };

  const removeBlockedDate = (id: string) => {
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
        body: JSON.stringify({ spreadsheetUrl: settings.partnerSpreadsheetUrl }),
      });
      const data = await res.json();

      if (data.success && Array.isArray(data.orders)) {
        const liveOrders: Order[] = data.orders;
        const liveIds = new Set(liveOrders.map((o) => o.id));
        if (Array.isArray(data.calendarEvents)) {
          setPartnerEvents(data.calendarEvents);
        }

        // Ler lista de deletados do localStorage para sincronia confiável
        let currentDeleted = deletedOrderIds;
        try {
          const s = localStorage.getItem('ana_melo_deleted_order_ids_v1');
          if (s) currentDeleted = JSON.parse(s);
        } catch {}
        const deletedSet = new Set(currentDeleted);

        setOrders((prev) => {
          // Filtrar os pedidos que o usuário excluiu definitivamente
          const activeLive = liveOrders.filter((o) => !deletedSet.has(o.id));

          // Preservar alterações manuais do usuário em pedidos existentes (edição de dados, cancelamento, pagamento, status)
          const mergedLive = activeLive.map((liveOrd) => {
            const existing = prev.find((p) => p.id === liveOrd.id);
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

          // Manter pedidos de outras fontes (loja online oficial e manuais)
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

  // Sincroniza pedidos do site/WhatsApp salvos no Supabase (para que pedidos de qualquer celular caiam no Admin)
  const syncSupabaseOrders = async () => {
    const remoteOrders = await fetchOrdersFromSupabase();
    if (!remoteOrders) return;

    let currentDeleted = deletedOrderIds;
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

  // Auto-sync automático em segundo plano (APENAS nas rotas /admin autenticadas — nunca expõe dados na loja pública)
  useEffect(() => {
    if (!isClient) return;

    const isAdminArea = () =>
      typeof window !== 'undefined' &&
      window.location.pathname.startsWith('/admin') &&
      window.location.pathname !== '/admin/login';

    const runAdminSync = () => {
      if (!isAdminArea()) return;
      syncPartnerSpreadsheet();
      syncSupabaseOrders();
    };

    const initialTimer = setTimeout(runAdminSync, 500);
    const interval = setInterval(runAdminSync, 30000);

    const handleFocus = () => runAdminSync();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') runAdminSync();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isClient, settings.partnerSpreadsheetUrl]);

  // Funções de Transações Financeiras
  const addTransaction = (tx: Omit<FinancialTransaction, 'id'>) => {
    const newTx: FinancialTransaction = { ...tx, id: `tr-${Date.now()}` };
    setTransactions((prev) => [newTx, ...prev]);
  };

  const deleteTransaction = (id: string) => {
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
    setProductionTasks((prev) => [...prev, ...newTasks]);
  };

  const toggleProductionTask = (id: string) => {
    setProductionTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  };

  const updateProductionTask = (id: string, updates: Partial<Omit<ProductionTask, 'id'>>) => {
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
    setProductionTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const clearCompletedProductionTasks = (dates?: string[]) => {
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

  // Funções do Carrinho (bloqueia quantidade <= 0 ou negativa e preços negativos)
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

  // Modal Customizador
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
