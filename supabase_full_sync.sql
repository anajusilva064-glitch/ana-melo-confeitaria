-- ==============================================================================
-- ANA MELO CONFEITARIA - SINCRONIZAÇÃO COMPLETA EM NUVEM (SUPABASE)
-- ==============================================================================
-- Execute este script 1 vez no SQL Editor do seu painel do Supabase.
--
-- O que ele cria:
-- - Tabela `public.store_state` para sincronizar entre todos os PCs e celulares:
--   * Público (leitura na loja, escrita só admin):
--       categories, products, custom_options, public_settings
--   * Privado (leitura e escrita EXCLUSIVAS para admin aprovado):
--       ingredients (Estoque), recipes (Ficha Técnica), transactions (Financeiro),
--       production_tasks (To-Do Semanal), settings (Configurações completas),
--       partner_overrides (Status/pagamentos manuais da planilha), partner_events
-- ==============================================================================

create table if not exists public.store_state (
  key text primary key,
  scope text not null check (scope in ('public', 'private')),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

-- Índice para consultas filtradas por escopo (public vs private)
create index if not exists idx_store_state_scope
  on public.store_state (scope);

-- Garante permissões da Data API (sempre protegidas por RLS abaixo)
grant select on public.store_state to anon, authenticated;
grant insert, update, delete on public.store_state to authenticated;

-- Ativa Row Level Security
alter table public.store_state enable row level security;

-- Limpa políticas antigas caso o script seja executado novamente
drop policy if exists "Public can read public store state" on public.store_state;
drop policy if exists "Admins can read private store state" on public.store_state;
drop policy if exists "Admins can insert store state" on public.store_state;
drop policy if exists "Admins can update store state" on public.store_state;
drop policy if exists "Admins can delete store state" on public.store_state;

-- 1. Visitantes da loja e usuários logados podem ler APENAS dados públicos do cardápio
create policy "Public can read public store state"
  on public.store_state
  for select
  to anon, authenticated
  using (scope = 'public');

-- 2. Apenas administradores APROVADOS podem ler dados privados (estoque, receitas, financeiro, etc.)
create policy "Admins can read private store state"
  on public.store_state
  for select
  to authenticated
  using (scope = 'private' and public.is_admin());

-- 3. Apenas administradores APROVADOS podem criar registros
create policy "Admins can insert store state"
  on public.store_state
  for insert
  to authenticated
  with check (public.is_admin());

-- 4. Apenas administradores APROVADOS podem atualizar registros (USING + WITH CHECK)
create policy "Admins can update store state"
  on public.store_state
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 5. Apenas administradores APROVADOS podem remover registros
create policy "Admins can delete store state"
  on public.store_state
  for delete
  to authenticated
  using (public.is_admin());

-- 6. Ativa Supabase Realtime (atualização instantânea entre PC e celular sem recarregar)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'store_state'
  ) then
    alter publication supabase_realtime add table public.store_state;
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'site_orders'
  ) and not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'site_orders'
  ) then
    alter publication supabase_realtime add table public.site_orders;
  end if;
end $$;
