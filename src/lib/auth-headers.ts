'use client';

import { supabase, isSupabaseConfigured } from '@/lib/supabase';

/**
 * Retorna os headers com o JWT real do administrador logado no Supabase
 * para autenticar chamadas às rotas protegidas de `/api/*`.
 */
export async function getAdminAuthHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };

  if (supabase && isSupabaseConfigured) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`;
      }
    } catch {
      // ignora erro silenciosamente — o servidor responderá 401
    }
  }

  return headers;
}
