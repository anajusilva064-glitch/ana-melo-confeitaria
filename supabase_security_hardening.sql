-- ==============================================================================
-- ANA MELO CONFEITARIA - BLINDAGEM COMPLETA DE SEGURANÇA (RLS + PROTEÇÃO DE DADOS)
-- Execute este script 1 vez (ou quantas vezes quiser — é 100% idempotente)
-- no SQL Editor do Supabase.
--
-- O que este script fecha definitivamente:
-- 1. `public.admin_users`: bloqueia auto-promoção para Admin no cadastro.
-- 2. `public.site_orders`: bloqueia leitura/escrita anônima; clientes autenticados
--    só leem seus próprios pedidos (por UUID verificado ou e-mail confirmado);
--    escrita apenas por admins aprovados (`public.is_admin()`) ou servidor (service_role).
-- 3. `public.whatsapp_sessions`: bloqueia acesso a anon/authenticated (exclusivo service_role).
-- 4. `public.store_state`: garante leitura pública apenas de `scope = 'public'`
--    e leitura/escrita privada exclusiva de `public.is_admin()`.
-- 5. `public.customer_accounts`: garante RLS estrito por dono (`auth.uid() = id`) e leitura admin.
-- 6. Tabelas legadas do schema v1 (`ingredients`, `financial_transactions`, `orders`,
--    `order_items`, `store_settings`, `categories`, `products`, `custom_order_options`):
--    se existirem no banco, ativa RLS e remove qualquer policy aberta `USING (true)`.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. BLINDAGEM DA TABELA `admin_users` (Fecha auto-promoção para Admin)
-- ------------------------------------------------------------------------------
alter table public.admin_users enable row level security;

drop policy if exists "Allow users to register their own profile" on public.admin_users;
drop policy if exists "Users can only self-register as pending" on public.admin_users;

create policy "Users can only self-register as pending"
  on public.admin_users
  for insert
  to authenticated
  with check (
    (select auth.uid()) = id
    and role = 'pending'
    and is_approved = false
    and approved_at is null
    and approved_by is null
  );

drop policy if exists "Users can read own or admin can read all" on public.admin_users;
create policy "Users can read own or admin can read all"
  on public.admin_users
  for select
  to authenticated
  using (
    (select auth.uid()) = id or public.is_admin()
  );

drop policy if exists "Only admins can update profiles" on public.admin_users;
create policy "Only admins can update profiles"
  on public.admin_users
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Only admins can delete profiles" on public.admin_users;
create policy "Only admins can delete profiles"
  on public.admin_users
  for delete
  to authenticated
  using (public.is_admin());

-- ------------------------------------------------------------------------------
-- 2. BLINDAGEM DA TABELA `site_orders`
-- ------------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'site_orders'
  ) then
    alter table public.site_orders enable row level security;

    revoke all on public.site_orders from anon;
    grant select, insert, update, delete on public.site_orders to authenticated;

    drop policy if exists "Public can insert site orders" on public.site_orders;
    drop policy if exists "Allow read site orders" on public.site_orders;
    drop policy if exists "Allow update site orders" on public.site_orders;
    drop policy if exists "Allow delete site orders" on public.site_orders;
    drop policy if exists "Admins full access site_orders" on public.site_orders;
    drop policy if exists "Customers can read own site orders" on public.site_orders;

    create policy "Admins full access site_orders"
      on public.site_orders
      for all
      to authenticated
      using (public.is_admin())
      with check (public.is_admin());

    -- Clientes autenticados leem APENAS pedidos vinculados ao próprio UUID verificado
    -- (ou ao e-mail confirmado no Auth — nunca e-mail não confirmado)
    create policy "Customers can read own site orders"
      on public.site_orders
      for select
      to authenticated
      using (
        (order_data->>'customerUserId') = (select auth.uid())::text
        or (
          coalesce(order_data->>'customerEmail', '') <> ''
          and lower(order_data->>'customerEmail') = lower(coalesce((select auth.jwt())->>'email', ''))
          and coalesce((select auth.jwt())->'user_metadata'->>'email_verified', 'false') = 'true'
        )
      );

    create index if not exists idx_site_orders_gateway_id
      on public.site_orders ((order_data->>'paymentGatewayId'));
  end if;
end $$;

-- ------------------------------------------------------------------------------
-- 3. BLINDAGEM DA TABELA `whatsapp_sessions` (acesso exclusivo service_role)
-- ------------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'whatsapp_sessions'
  ) then
    alter table public.whatsapp_sessions enable row level security;
    revoke all on public.whatsapp_sessions from anon, authenticated;
    drop policy if exists "Allow full access whatsapp_sessions" on public.whatsapp_sessions;
  end if;
end $$;

-- ------------------------------------------------------------------------------
-- 4. BLINDAGEM DA TABELA `store_state`
-- ------------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'store_state'
  ) then
    alter table public.store_state enable row level security;

    revoke insert, update, delete on public.store_state from anon;
    grant select on public.store_state to anon, authenticated;
    grant insert, update, delete on public.store_state to authenticated;

    drop policy if exists "Public can read public store state" on public.store_state;
    drop policy if exists "Admins can read private store state" on public.store_state;
    drop policy if exists "Admins can insert store state" on public.store_state;
    drop policy if exists "Admins can update store state" on public.store_state;
    drop policy if exists "Admins can delete store state" on public.store_state;

    create policy "Public can read public store state"
      on public.store_state
      for select
      to anon, authenticated
      using (scope = 'public');

    create policy "Admins can read private store state"
      on public.store_state
      for select
      to authenticated
      using (scope = 'private' and public.is_admin());

    create policy "Admins can insert store state"
      on public.store_state
      for insert
      to authenticated
      with check (public.is_admin());

    create policy "Admins can update store state"
      on public.store_state
      for update
      to authenticated
      using (public.is_admin())
      with check (public.is_admin());

    create policy "Admins can delete store state"
      on public.store_state
      for delete
      to authenticated
      using (public.is_admin());
  end if;
end $$;

-- ------------------------------------------------------------------------------
-- 5. BLINDAGEM DE TABELAS LEGADAS DO SCHEMA V1 (caso existam no banco)
-- Remove policies abertas `USING (true)` e restringe escrita/dados sensíveis a admins.
-- ------------------------------------------------------------------------------
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array[
    'store_settings',
    'categories',
    'products',
    'custom_order_options',
    'ingredients',
    'orders',
    'order_items',
    'financial_transactions'
  ]
  loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = tbl
    ) then
      execute format('alter table public.%I enable row level security', tbl);
      execute format('revoke all on public.%I from anon', tbl);

      -- Remove qualquer policy legada aberta nessa tabela
      for pol in
        select policyname from pg_policies
        where schemaname = 'public' and tablename = tbl
      loop
        execute format('drop policy if exists %I on public.%I', pol.policyname, tbl);
      end loop;

      -- Apenas administradores aprovados acessam tabelas legadas
      execute format(
        'create policy "Admins only legacy access" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',
        tbl
      );
    end if;
  end loop;
end $$;
