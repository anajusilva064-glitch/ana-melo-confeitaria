import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  Category,
  CustomOrderOption,
  FinancialTransaction,
  Ingredient,
  Order,
  OrderStatus,
  PartnerCalendarEvent,
  PaymentStatus,
  Product,
  ProductionTask,
  Recipe,
  StoreSettings,
} from '@/types';

export type PublicStateKey =
  | 'categories'
  | 'products'
  | 'custom_options'
  | 'public_settings'
  | 'gallery';

export type PrivateStateKey =
  | 'settings'
  | 'ingredients'
  | 'recipes'
  | 'transactions'
  | 'production_tasks'
  | 'partner_overrides'
  | 'partner_events'
  | 'customers'
  | 'stock_movements'
  | 'inventory_sessions'
  | 'shopping_list'
  | 'financial_plan'
  | 'quotes';

export type StoreStateKey = PublicStateKey | PrivateStateKey;
export type StoreStateScope = 'public' | 'private';

export interface PartnerOrderOverride {
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  paymentConfirmedByUser?: boolean;
  paidAt?: string;
  partnerPayoutId?: string;
  partnerPayoutLabel?: string;
  paymentScheme?: Order['paymentScheme'];
  depositAmount?: number;
  remainingAmount?: number;
  depositPaid?: boolean;
  remainingPaid?: boolean;
  editedManually?: boolean;
  stockDeducted?: boolean;
  stockDeductedAt?: string;
  stockDeductedItems?: Order['stockDeductedItems'];
  stockMissingRecipes?: Order['stockMissingRecipes'];
  /** Snapshot completo quando o pedido do parceiro foi editado manualmente */
  manualOrder?: Order;
}

export interface PartnerOverridesPayload {
  overrides: Record<string, PartnerOrderOverride>;
  deletedOrderIds: string[];
  /** Mapeia orderId -> texto normalizado da célula quando foi excluída (se o parceiro mudar o texto na planilha, volta automaticamente!) */
  deletedPartnerSignatures?: Record<string, string>;
}

export interface StoreStateRow<T = unknown> {
  key: StoreStateKey;
  scope: StoreStateScope;
  data: T;
  updated_at: string;
}

export type CloudSyncState =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'table_missing'
  | 'offline'
  | 'error';

export const STATE_KEY_SCOPE: Record<StoreStateKey, StoreStateScope> = {
  categories: 'public',
  products: 'public',
  custom_options: 'public',
  public_settings: 'public',
  gallery: 'public',
  settings: 'private',
  ingredients: 'private',
  recipes: 'private',
  transactions: 'private',
  production_tasks: 'private',
  partner_overrides: 'private',
  partner_events: 'private',
  customers: 'private',
  stock_movements: 'private',
  inventory_sessions: 'private',
  shopping_list: 'private',
  financial_plan: 'private',
  quotes: 'private',
};

export interface PublicStoreSettings {
  storeName: string;
  tagline: string;
  whatsapp: string;
  instagram: string;
  instagramUrl: string;
  isResidential: boolean;
  showExactAddressPublicly: boolean;
  publicAddressText: string;
  address?: string;
  pixKey: string;
  pixKeyType: StoreSettings['pixKeyType'];
  pixReceiverName: string;
  pixCity?: string;
  enableCardPayment: boolean;
  cardPaymentLink: string;
  passCardFeeToCustomer?: boolean;
  cardFeePercent?: number;
  enableHalfDepositForPreOrders: boolean;
  minNoticeDaysSweets: number;
  minNoticeDaysCakes: number;
  blockedDates: StoreSettings['blockedDates'];
  defaultDeliveryFee: number;
  freeDeliveryMinAmount: number;
  minNoticeHoursReady: number;
  minNoticeHoursCustom: number;
  businessHours: string;
  isOpen: boolean;
}

/**
 * Sanitiza StoreSettings antes de gravar no escopo `public`, garantindo que
 * links privados da planilha do parceiro, credenciais de WhatsApp e endereço
 * residencial privado nunca fiquem acessíveis para visitantes anônimos.
 */
export function buildPublicSettings(settings: StoreSettings): PublicStoreSettings {
  return {
    storeName: settings.storeName,
    tagline: settings.tagline,
    whatsapp: settings.whatsapp,
    instagram: settings.instagram,
    instagramUrl: settings.instagramUrl,
    isResidential: settings.isResidential,
    showExactAddressPublicly: settings.showExactAddressPublicly,
    publicAddressText: settings.publicAddressText,
    ...(settings.showExactAddressPublicly ? { address: settings.address } : {}),
    pixKey: settings.pixKey,
    pixKeyType: settings.pixKeyType,
    pixReceiverName: settings.pixReceiverName,
    pixCity: settings.pixCity,
    enableCardPayment: settings.enableCardPayment,
    cardPaymentLink: settings.cardPaymentLink,
    passCardFeeToCustomer: settings.passCardFeeToCustomer,
    cardFeePercent: settings.cardFeePercent,
    enableHalfDepositForPreOrders: settings.enableHalfDepositForPreOrders,
    minNoticeDaysSweets: settings.minNoticeDaysSweets,
    minNoticeDaysCakes: settings.minNoticeDaysCakes,
    blockedDates: settings.blockedDates || [],
    defaultDeliveryFee: settings.defaultDeliveryFee,
    freeDeliveryMinAmount: settings.freeDeliveryMinAmount,
    minNoticeHoursReady: settings.minNoticeHoursReady,
    minNoticeHoursCustom: settings.minNoticeHoursCustom,
    businessHours: settings.businessHours,
    isOpen: settings.isOpen,
  };
}

export function extractPartnerOverride(order: Order): PartnerOrderOverride {
  if (order.editedManually) {
    return {
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      paymentConfirmedByUser: order.paymentConfirmedByUser,
      paidAt: order.paidAt,
      partnerPayoutId: order.partnerPayoutId,
      partnerPayoutLabel: order.partnerPayoutLabel,
      paymentScheme: order.paymentScheme,
      depositAmount: order.depositAmount,
      remainingAmount: order.remainingAmount,
      depositPaid: order.depositPaid,
      remainingPaid: order.remainingPaid,
      editedManually: true,
      stockDeducted: order.stockDeducted,
      stockDeductedAt: order.stockDeductedAt,
      stockDeductedItems: order.stockDeductedItems,
      stockMissingRecipes: order.stockMissingRecipes,
      manualOrder: order,
    };
  }
  return {
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    paymentConfirmedByUser: order.paymentConfirmedByUser,
    paidAt: order.paidAt,
    partnerPayoutId: order.partnerPayoutId,
    partnerPayoutLabel: order.partnerPayoutLabel,
    paymentScheme: order.paymentScheme,
    depositAmount: order.depositAmount,
    remainingAmount: order.remainingAmount,
    depositPaid: order.depositPaid,
    remainingPaid: order.remainingPaid,
    editedManually: false,
    stockDeducted: order.stockDeducted,
    stockDeductedAt: order.stockDeductedAt,
    stockDeductedItems: order.stockDeductedItems,
    stockMissingRecipes: order.stockMissingRecipes,
  };
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

export interface FetchStateResult {
  ok: boolean;
  missingTable?: boolean;
  error?: string;
  rows: Partial<Record<StoreStateKey, { data: unknown; updatedAt: string }>>;
}

export async function fetchStoreStateByScope(scope: StoreStateScope): Promise<FetchStateResult> {
  if (!supabase || !isSupabaseConfigured) {
    return { ok: false, error: 'Supabase não configurado.', rows: {} };
  }

  try {
    const { data, error } = await supabase
      .from('store_state')
      .select('key, data, updated_at')
      .eq('scope', scope);

    if (error) {
      if (isMissingTableError(error)) {
        return { ok: false, missingTable: true, error: error.message, rows: {} };
      }
      console.warn(`[Supabase State] Erro ao buscar escopo "${scope}":`, error.message);
      return { ok: false, error: error.message, rows: {} };
    }

    const rows: FetchStateResult['rows'] = {};
    if (Array.isArray(data)) {
      for (const row of data) {
        if (row?.key) {
          rows[row.key as StoreStateKey] = {
            data: row.data,
            updatedAt: row.updated_at,
          };
        }
      }
    }

    return { ok: true, rows };
  } catch (err) {
    console.warn(`[Supabase State] Falha de conexão (${scope}):`, err);
    return { ok: false, error: 'Falha de conexão com o Supabase.', rows: {} };
  }
}

export interface UpsertStateResult {
  ok: boolean;
  missingTable?: boolean;
  error?: string;
}

export async function upsertStoreStateBatch(
  entries: Array<{ key: StoreStateKey; data: unknown }>
): Promise<UpsertStateResult> {
  if (!supabase || !isSupabaseConfigured || entries.length === 0) {
    return { ok: false, error: 'Supabase não configurado.' };
  }

  try {
    // Confirma sessão autenticada antes de escrever (evita erros RLS desnecessários na loja pública)
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user) {
      return { ok: false, error: 'Sessão administrativa não autenticada.' };
    }

    const now = new Date().toISOString();
    const payload = entries.map((entry) => ({
      key: entry.key,
      scope: STATE_KEY_SCOPE[entry.key],
      data: entry.data,
      updated_at: now,
      updated_by: session.user.id,
    }));

    const { error } = await supabase
      .from('store_state')
      .upsert(payload, { onConflict: 'key' });

    if (error) {
      if (isMissingTableError(error)) {
        return { ok: false, missingTable: true, error: error.message };
      }
      console.warn('[Supabase State] Erro ao salvar estado:', error.message);
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err) {
    console.warn('[Supabase State] Falha de conexão ao salvar estado:', err);
    return { ok: false, error: 'Falha de conexão ao salvar no Supabase.' };
  }
}

export async function upsertStoreStateKey(
  key: StoreStateKey,
  data: unknown
): Promise<UpsertStateResult> {
  return upsertStoreStateBatch([{ key, data }]);
}

export type HydratedStoreCollections = {
  categories?: Category[];
  products?: Product[];
  customOptions?: CustomOrderOption[];
  publicSettings?: PublicStoreSettings;
  settings?: StoreSettings;
  ingredients?: Ingredient[];
  recipes?: Recipe[];
  transactions?: FinancialTransaction[];
  productionTasks?: ProductionTask[];
  partnerOverrides?: PartnerOverridesPayload;
  partnerEvents?: PartnerCalendarEvent[];
};
