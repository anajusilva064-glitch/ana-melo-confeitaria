import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { CustomerEventType, Order } from '@/types';
import { normalizePhoneDigits } from '@/lib/loyalty';
import { supabase as adminSupabase, isSupabaseConfigured } from '@/lib/supabase';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

/**
 * Cliente Supabase DEDICADO aos clientes da vitrine.
 * Usa `storageKey` exclusivo para NUNCA colidir nem deslogar a sessão do painel /admin!
 */
export const customerSupabase: SupabaseClient | null =
  isSupabaseConfigured && typeof window !== 'undefined'
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          storageKey: 'ana_melo_customer_auth_v1',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      })
    : isSupabaseConfigured
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      })
    : null;

export type CustomerSavedEvent = {
  id: string;
  label: string;
  eventType: CustomerEventType;
  eventDay: number;
  eventMonth: number;
  originYear: number;
};

export type CustomerAccountProfile = {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  phoneDigits: string;
  savedEvents: CustomerSavedEvent[];
  marketingOptIn: boolean;
  privacyAcceptedAt?: string;
  createdAt?: string;
};

export type CustomerAuthResult = {
  success: boolean;
  message?: string;
  profile?: CustomerAccountProfile | null;
  requiresEmailConfirmation?: boolean;
};

function sanitizeSavedEvents(raw: unknown): CustomerSavedEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || `csevt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
      label: String(item.label || 'Comemoração').slice(0, 80),
      eventType: (item.eventType as CustomerEventType) || 'other',
      eventDay: Math.max(1, Math.min(31, Number(item.eventDay) || 1)),
      eventMonth: Math.max(1, Math.min(12, Number(item.eventMonth) || 1)),
      originYear: Number(item.originYear) || new Date().getFullYear() - 1,
    }));
}

function buildFallbackProfile(user: {
  id: string;
  email?: string;
  created_at?: string;
  user_metadata?: Record<string, unknown>;
}): CustomerAccountProfile {
  const meta = user.user_metadata || {};
  const fullName = String(meta.full_name || meta.name || '').trim();
  const phone = String(meta.phone || '').trim();
  return {
    id: user.id,
    email: user.email || '',
    fullName,
    phone,
    phoneDigits: normalizePhoneDigits(phone),
    savedEvents: sanitizeSavedEvents(meta.saved_events),
    marketingOptIn: meta.marketing_opt_in !== false,
    privacyAcceptedAt: typeof meta.privacy_accepted_at === 'string' ? meta.privacy_accepted_at : user.created_at,
    createdAt: user.created_at,
  };
}

export async function getCurrentCustomerAccount(): Promise<CustomerAccountProfile | null> {
  if (!customerSupabase) return null;
  try {
    const {
      data: { session },
    } = await customerSupabase.auth.getSession();
    if (!session?.user) return null;

    const fallback = buildFallbackProfile(session.user);

    const { data: row, error } = await customerSupabase
      .from('customer_accounts')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle();

    if (error || !row) {
      return fallback;
    }

    return {
      id: row.id,
      email: row.email || fallback.email,
      fullName: row.full_name || fallback.fullName,
      phone: row.phone || fallback.phone,
      phoneDigits: row.phone_digits || normalizePhoneDigits(row.phone || fallback.phone),
      savedEvents: sanitizeSavedEvents(row.saved_events ?? fallback.savedEvents),
      marketingOptIn: row.marketing_opt_in !== undefined ? Boolean(row.marketing_opt_in) : fallback.marketingOptIn,
      privacyAcceptedAt: row.privacy_accepted_at || fallback.privacyAcceptedAt,
      createdAt: row.created_at || fallback.createdAt,
    };
  } catch {
    return null;
  }
}

export async function signUpCustomerAccount(params: {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  marketingOptIn?: boolean;
  initialEvent?: Omit<CustomerSavedEvent, 'id'>;
}): Promise<CustomerAuthResult> {
  if (!customerSupabase) {
    return {
      success: false,
      message: 'Serviço de contas indisponível no momento. Você pode continuar seu pedido normalmente sem senha.',
    };
  }

  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = params.fullName.trim();
  const cleanPhone = params.phone.trim();
  const phoneDigits = normalizePhoneDigits(cleanPhone);

  if (!cleanName || cleanName.length < 2) {
    return { success: false, message: 'Informe seu nome completo.' };
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { success: false, message: 'Informe um e-mail válido.' };
  }
  if (!params.password || params.password.length < 6) {
    return { success: false, message: 'A senha precisa ter pelo menos 6 caracteres.' };
  }

  const initialSavedEvents: CustomerSavedEvent[] = params.initialEvent
    ? [
        {
          id: `csevt-${Date.now()}`,
          ...params.initialEvent,
        },
      ]
    : [];

  const marketingOptIn = params.marketingOptIn !== false;
  const privacyAcceptedAt = new Date().toISOString();

  try {
    const { data, error } = await customerSupabase.auth.signUp({
      email: cleanEmail,
      password: params.password,
      options: {
        data: {
          account_type: 'customer',
          full_name: cleanName,
          phone: cleanPhone,
          saved_events: initialSavedEvents,
          marketing_opt_in: marketingOptIn,
          privacy_accepted_at: privacyAcceptedAt,
        },
      },
    });

    if (error || !data.user) {
      const msg = error?.message || '';
      if (msg.toLowerCase().includes('already registered')) {
        return {
          success: false,
          message: 'Este e-mail já possui conta cadastrada. Clique em "Entrar" para acessar.',
        };
      }
      return {
        success: false,
        message: msg || 'Não foi possível criar sua conta agora.',
      };
    }

    if (data.user.identities && data.user.identities.length === 0) {
      return {
        success: false,
        message: 'Este e-mail já está cadastrado. Tente fazer login ou recuperar a senha.',
      };
    }

    // Se já veio com sessão ativa (confirmação de e-mail desligada), salva na tabela customer_accounts
    if (data.session) {
      await customerSupabase
        .from('customer_accounts')
        .upsert(
          {
            id: data.user.id,
            email: cleanEmail,
            full_name: cleanName,
            phone: cleanPhone,
            phone_digits: phoneDigits,
            saved_events: initialSavedEvents,
            marketing_opt_in: marketingOptIn,
            privacy_accepted_at: privacyAcceptedAt,
            updated_at: privacyAcceptedAt,
          },
          { onConflict: 'id' }
        )
        .then(() => {});

      const profile: CustomerAccountProfile = {
        id: data.user.id,
        email: cleanEmail,
        fullName: cleanName,
        phone: cleanPhone,
        phoneDigits,
        savedEvents: initialSavedEvents,
        marketingOptIn,
        privacyAcceptedAt,
        createdAt: data.user.created_at,
      };

      return {
        success: true,
        profile,
        message: 'Conta criada com sucesso! Seus dados ficarão salvos para os próximos pedidos.',
      };
    }

    // Caso a confirmação por e-mail esteja ativa no Supabase
    return {
      success: true,
      requiresEmailConfirmation: true,
      profile: null,
      message:
        'Conta criada! Enviamos um link de confirmação no seu e-mail — mas você já pode concluir seu pedido agora normalmente.',
    };
  } catch {
    return {
      success: false,
      message: 'Erro de conexão ao criar conta. Tente novamente.',
    };
  }
}

export async function loginCustomerAccount(
  email: string,
  password: string
): Promise<CustomerAuthResult> {
  if (!customerSupabase) {
    return { success: false, message: 'Serviço de contas indisponível no momento.' };
  }

  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { success: false, message: 'Informe seu e-mail e senha.' };
  }

  try {
    const { data, error } = await customerSupabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data.user) {
      const msg = error?.message || '';
      if (msg.toLowerCase().includes('email not confirmed')) {
        return {
          success: false,
          requiresEmailConfirmation: true,
          message: 'Confirme o link enviado ao seu e-mail antes de entrar (verifique também o spam).',
        };
      }
      if (msg.toLowerCase().includes('invalid login credentials')) {
        return {
          success: false,
          message: 'E-mail ou senha incorretos.',
        };
      }
      return { success: false, message: msg || 'Não foi possível entrar agora.' };
    }

    const profile = await getCurrentCustomerAccount();

    // Garante que existe linha em customer_accounts quando o cliente confirma e-mail e entra pela primeira vez
    if (profile) {
      await customerSupabase
        .from('customer_accounts')
        .upsert(
          {
            id: profile.id,
            email: profile.email,
            full_name: profile.fullName || cleanEmail.split('@')[0],
            phone: profile.phone,
            phone_digits: profile.phoneDigits,
            saved_events: profile.savedEvents,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        .then(() => {});
    }

    return {
      success: true,
      profile,
      message: `Bem-vinda de volta${profile?.fullName ? `, ${profile.fullName.split(' ')[0]}` : ''}!`,
    };
  } catch {
    return { success: false, message: 'Falha de conexão ao entrar. Tente novamente.' };
  }
}

export async function logoutCustomerAccount(): Promise<void> {
  if (!customerSupabase) return;
  try {
    await customerSupabase.auth.signOut();
  } catch {}
}

export async function sendCustomerPasswordReset(
  email: string
): Promise<{ success: boolean; message: string }> {
  if (!customerSupabase) {
    return { success: false, message: 'Serviço indisponível.' };
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { success: false, message: 'Digite seu e-mail acima para recuperar a senha.' };
  }
  try {
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { error } = await customerSupabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
    if (error) {
      return { success: false, message: error.message };
    }
    return {
      success: true,
      message: 'Enviamos um link de recuperação de senha para o seu e-mail!',
    };
  } catch {
    return { success: false, message: 'Não foi possível enviar o e-mail de recuperação.' };
  }
}

export async function updateCustomerAccountProfile(updates: {
  fullName?: string;
  phone?: string;
  savedEvents?: CustomerSavedEvent[];
  marketingOptIn?: boolean;
}): Promise<CustomerAuthResult> {
  if (!customerSupabase) {
    return { success: false, message: 'Serviço indisponível.' };
  }

  try {
    const current = await getCurrentCustomerAccount();
    if (!current) {
      return { success: false, message: 'Faça login para atualizar seus dados.' };
    }

    const nextFullName = updates.fullName !== undefined ? updates.fullName.trim() : current.fullName;
    const nextPhone = updates.phone !== undefined ? updates.phone.trim() : current.phone;
    const nextPhoneDigits = normalizePhoneDigits(nextPhone);
    const nextEvents = updates.savedEvents !== undefined ? updates.savedEvents : current.savedEvents;
    const nextMarketingOptIn =
      updates.marketingOptIn !== undefined ? updates.marketingOptIn : current.marketingOptIn;

    await customerSupabase.auth.updateUser({
      data: {
        account_type: 'customer',
        full_name: nextFullName,
        phone: nextPhone,
        saved_events: nextEvents,
        marketing_opt_in: nextMarketingOptIn,
      },
    });

    await customerSupabase
      .from('customer_accounts')
      .upsert(
        {
          id: current.id,
          email: current.email,
          full_name: nextFullName,
          phone: nextPhone,
          phone_digits: nextPhoneDigits,
          saved_events: nextEvents,
          marketing_opt_in: nextMarketingOptIn,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .then(() => {});

    return {
      success: true,
      profile: {
        ...current,
        fullName: nextFullName,
        phone: nextPhone,
        phoneDigits: nextPhoneDigits,
        savedEvents: nextEvents,
        marketingOptIn: nextMarketingOptIn,
      },
      message: 'Dados atualizados com sucesso!',
    };
  } catch {
    return { success: false, message: 'Não foi possível salvar seus dados agora.' };
  }
}

/**
 * Direito à eliminação de dados (Art. 18, VI da LGPD): apaga perfil, datas e opt-in do cliente.
 */
export async function deleteMyCustomerAccountData(): Promise<{ success: boolean; message: string }> {
  if (!customerSupabase) {
    return { success: false, message: 'Serviço indisponível.' };
  }
  try {
    const current = await getCurrentCustomerAccount();
    if (!current) {
      return { success: false, message: 'Você precisa estar logado para remover seus dados.' };
    }

    await customerSupabase
      .from('customer_accounts')
      .delete()
      .eq('id', current.id)
      .then(() => {});

    await customerSupabase.auth.updateUser({
      data: {
        account_type: 'customer',
        full_name: '',
        phone: '',
        saved_events: [],
        marketing_opt_in: false,
      },
    });

    await customerSupabase.auth.signOut();
    return {
      success: true,
      message: 'Seus dados pessoais, datas salvas e autorização de lembretes foram removidos.',
    };
  } catch {
    return { success: false, message: 'Não foi possível concluir a remoção agora.' };
  }
}

export async function fetchMyCustomerOrders(): Promise<Order[]> {
  if (!customerSupabase) return [];
  try {
    const {
      data: { session },
    } = await customerSupabase.auth.getSession();
    if (!session?.user) return [];

    const { data, error } = await customerSupabase
      .from('site_orders')
      .select('order_data')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error || !data) return [];

    return data
      .map((row: { order_data?: Order }) => row.order_data)
      .filter((ord): ord is Order => Boolean(ord && ord.id));
  } catch {
    return [];
  }
}

/**
 * Uso exclusivo do painel Admin: busca contas registradas em `customer_accounts`
 * para sincronizar clientes cadastrados e suas "Minhas Datas" na tela /admin/clientes.
 */
export async function fetchRegisteredCustomerAccountsForAdmin(): Promise<CustomerAccountProfile[]> {
  if (!adminSupabase || !isSupabaseConfigured) return [];
  try {
    const { data, error } = await adminSupabase
      .from('customer_accounts')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(500);

    if (error || !data) return [];

    return data.map((row: Record<string, unknown>) => ({
      id: String(row.id || ''),
      email: String(row.email || ''),
      fullName: String(row.full_name || ''),
      phone: String(row.phone || ''),
      phoneDigits: String(row.phone_digits || ''),
      savedEvents: sanitizeSavedEvents(row.saved_events),
      marketingOptIn: row.marketing_opt_in !== false,
      privacyAcceptedAt: row.privacy_accepted_at ? String(row.privacy_accepted_at) : undefined,
      createdAt: String(row.created_at || ''),
    }));
  } catch {
    return [];
  }
}
