import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
const supabaseServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

export const isServerSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const hasServiceRoleKey = Boolean(supabaseUrl && supabaseServiceRoleKey);

/**
 * Cliente Supabase privilegiado (service_role) — USO EXCLUSIVO NO SERVIDOR.
 * Nunca faz fallback silencioso para ANON_KEY para evitar falhas silenciosas de escrita/anti-replay.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  if (!supabaseUrl || !supabaseServiceRoleKey) return null;
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/**
 * Cliente somente-leitura para buscar configurações/catálogo públicos (`store_state` scope='public') no servidor.
 * Usa service_role quando disponível ou anonKey para leituras públicas permitidas pela RLS.
 */
export function getSupabasePublicServer(): SupabaseClient | null {
  if (!supabaseUrl) return null;
  const key = supabaseServiceRoleKey || supabaseAnonKey;
  if (!key) return null;
  return createClient(supabaseUrl, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export type AdminAuthVerification =
  | { authorized: true; userId: string; email: string }
  | { authorized: false; status: number; error: string };

/**
 * Valida no servidor se a requisição vem de um Administrador autenticado e APROVADO
 * na tabela `public.admin_users` do Supabase.
 */
export async function verifyAdminRequest(req: Request): Promise<AdminAuthVerification> {
  if (!isServerSupabaseConfigured) {
    // Fallback permitido estritamente em desenvolvimento local sem Supabase
    const host = (req.headers.get('host') || '').toLowerCase();
    if (
      process.env.NODE_ENV !== 'production' &&
      (host.startsWith('localhost:') || host.startsWith('127.0.0.1:'))
    ) {
      return { authorized: true, userId: 'local-dev', email: 'local@dev' };
    }
    return {
      authorized: false,
      status: 401,
      error: 'Autenticação administrativa obrigatória.',
    };
  }

  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    return {
      authorized: false,
      status: 401,
      error: 'Token de autenticação ausente. Faça login no painel administrativo.',
    };
  }

  try {
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData?.user) {
      return {
        authorized: false,
        status: 401,
        error: 'Sessão expirada ou inválida. Faça login novamente.',
      };
    }

    const userId = userData.user.id;
    const email = userData.user.email || '';

    const dbClient = getSupabaseAdmin() || userClient;
    const { data: profile, error: profileError } = await dbClient
      .from('admin_users')
      .select('id, email, role, is_approved')
      .eq('id', userId)
      .maybeSingle();

    if (profileError || !profile || !profile.is_approved || profile.role !== 'admin') {
      return {
        authorized: false,
        status: 403,
        error: 'Acesso restrito a administradores aprovados.',
      };
    }

    return { authorized: true, userId, email };
  } catch (err) {
    console.error('[verifyAdminRequest] Erro ao validar sessão admin:', err);
    return {
      authorized: false,
      status: 401,
      error: 'Falha ao verificar credenciais administrativas.',
    };
  }
}

/**
 * Valida opcionalmente a sessão de um cliente autenticado via header `Authorization: Bearer <jwt>`.
 * Garante que `customerUserId` nunca possa ser forjado pelo navegador no corpo da requisição.
 */
export async function verifyOptionalCustomerRequest(
  req: Request
): Promise<{ userId: string; email?: string } | null> {
  if (!isServerSupabaseConfigured) return null;
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  try {
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await userClient.auth.getUser(token);
    if (error || !data?.user?.id) return null;
    return {
      userId: data.user.id,
      email: data.user.email || undefined,
    };
  } catch {
    return null;
  }
}
