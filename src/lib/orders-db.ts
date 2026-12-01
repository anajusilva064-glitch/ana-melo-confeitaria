import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { Order } from '@/types';

/**
 * Busca todos os pedidos gravados no Supabase (tabela `site_orders`).
 * Retorna null se o Supabase não estiver configurado ou se a tabela ainda não tiver sido criada.
 */
export async function fetchOrdersFromSupabase(): Promise<Order[] | null> {
  if (!supabase || !isSupabaseConfigured) return null;

  try {
    const { data, error } = await supabase
      .from('site_orders')
      .select('order_data')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      console.warn('[Supabase Orders] Erro ao buscar pedidos:', error.message);
      return null;
    }

    if (!Array.isArray(data)) return [];
    return data
      .map((row: any) => row?.order_data as Order)
      .filter((o): o is Order => Boolean(o && o.id));
  } catch (err) {
    console.warn('[Supabase Orders] Falha de conexão ao buscar pedidos:', err);
    return null;
  }
}

/**
 * Salva ou atualiza um pedido no Supabase (`site_orders`).
 */
export async function upsertOrderInSupabase(order: Order): Promise<boolean> {
  if (!supabase || !isSupabaseConfigured) return false;

  try {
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
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[Supabase Orders] Falha de conexão ao salvar pedido:', err);
    return false;
  }
}

/**
 * Remove definitivamente um pedido do Supabase (`site_orders`).
 */
export async function deleteOrderFromSupabase(orderId: string): Promise<boolean> {
  if (!supabase || !isSupabaseConfigured) return false;

  try {
    const { error } = await supabase
      .from('site_orders')
      .delete()
      .eq('id', orderId);

    if (error) {
      console.warn('[Supabase Orders] Erro ao excluir pedido:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[Supabase Orders] Falha de conexão ao excluir pedido:', err);
    return false;
  }
}
