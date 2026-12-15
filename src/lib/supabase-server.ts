import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
const supabaseServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

export const isServerSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const hasServiceRoleKey = Boolean(supabaseUrl && supabaseServiceRoleKey);

/**
 * Cliente Supabase privilegiado (service_role) — USO EXCLUSIVO NO SERVIDOR.
 * Nunca exponha SUPABASE_SERVICE_ROLE_KEY em código client-side.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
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
    // Apenas fallback se o projeto estiver rodando sem Supabase configurado
    const host = (req.headers.get('host') || '').toLowerCase();
    if (host.startsWith('localhost:') || host.startsWith('127.0.0.1:')) {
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
    // Valida assinatura e validade do JWT diretamente no Supabase Auth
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

    // Verifica aprovação real na tabela admin_users
    // Só usa getSupabaseAdmin() quando SUPABASE_SERVICE_ROLE_KEY existe de fato;
    // sem ela, usa userClient (autenticado com o JWT do admin) para satisfazer a RLS (auth.uid() = id).
    const dbClient = hasServiceRoleKey ? getSupabaseAdmin() || userClient : userClient;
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
