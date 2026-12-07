import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { Order } from '@/types';

export interface OrderDbResult {
  ok: boolean;
  error?: string;
}

/**
 * Busca todos os pedidos gravados no Supabase (tabela `site_orders`).
 * Retorna null se o Supabase não estiver configurado, sem sessão ou se houver erro.
 */
export async function fetchOrdersFromSupabase(): Promise<Order[] | null> {
  if (!supabase || !isSupabaseConfigured) return null;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const { data, error } = await supabase
      .from('site_orders')
      .select('order_data')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (error) {
      console.warn('[Supabase Orders] Erro ao buscar pedidos:', error.message);
      return null;
    }

    if (!Array.isArray(data)) return [];
    return data
      .map((row: { order_data?: unknown }) => row?.order_data as Order)
      .filter((o): o is Order => Boolean(o && o.id));
  } catch (err) {
    console.warn('[Supabase Orders] Falha de conexão ao buscar pedidos:', err);
    return null;
  }
}

/**
 * Salva ou atualiza um pedido no Supabase (`site_orders`).
 */
export async function upsertOrderInSupabase(order: Order): Promise<OrderDbResult> {
  if (!supabase || !isSupabaseConfigured) {
    return { ok: false, error: 'Supabase não configurado.' };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      return { ok: false, error: 'Sessão administrativa não autenticada.' };
    }

    const payload = {
      id: order.id,
      order_number: order.orderNumber,
      customer_name: order.customerName,
      scheduled_date: order.scheduledDate || null,
      source: order.source || 'storefront',
      order_status: order.orderStatus,
      payment_status: order.paymentStatus,
      order_data: order,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('site_orders')
      .upsert(payload, { onConflict: 'id' });

    if (error) {
      console.warn('[Supabase Orders] Erro ao salvar pedido:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    console.warn('[Supabase Orders] Falha de conexão ao salvar pedido:', err);
    return { ok: false, error: 'Falha de conexão ao salvar pedido.' };
  }
}

/**
 * Salva um lote de pedidos no Supabase (`site_orders`).
 */
export async function upsertOrdersBatchInSupabase(orders: Order[]): Promise<OrderDbResult> {
  if (!supabase || !isSupabaseConfigured || orders.length === 0) {
    return { ok: false, error: 'Nenhum pedido para enviar.' };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      return { ok: false, error: 'Sessão administrativa não autenticada.' };
    }

    const now = new Date().toISOString();
    const payload = orders.map((order) => ({
      id: order.id,
      order_number: order.orderNumber,
      customer_name: order.customerName,
      scheduled_date: order.scheduledDate || null,
      source: order.source || 'storefront',
      order_status: order.orderStatus,
      payment_status: order.paymentStatus,
      order_data: order,
      updated_at: now,
    }));

    const { error } = await supabase
      .from('site_orders')
      .upsert(payload, { onConflict: 'id' });

    if (error) {
      console.warn('[Supabase Orders] Erro ao salvar lote de pedidos:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    console.warn('[Supabase Orders] Falha de conexão ao salvar lote de pedidos:', err);
    return { ok: false, error: 'Falha de conexão ao salvar pedidos.' };
  }
}

/**
 * Remove definitivamente um pedido do Supabase (`site_orders`).
 */
export async function deleteOrderFromSupabase(orderId: string): Promise<OrderDbResult> {
  if (!supabase || !isSupabaseConfigured) {
    return { ok: false, error: 'Supabase não configurado.' };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      return { ok: false, error: 'Sessão administrativa não autenticada.' };
    }

    const { error } = await supabase
      .from('site_orders')
      .delete()
      .eq('id', orderId);

    if (error) {
      console.warn('[Supabase Orders] Erro ao excluir pedido:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    console.warn('[Supabase Orders] Falha de conexão ao excluir pedido:', err);
    return { ok: false, error: 'Falha de conexão ao excluir pedido.' };
  }
}
