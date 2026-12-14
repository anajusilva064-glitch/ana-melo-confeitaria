-- ==============================================================================
-- ANA MELO CONFEITARIA - BLINDAGEM DE SEGURANÇA (RLS + PROTEÇÃO DE DADOS)
-- Execute este script 1 vez (ou quantas vezes quiser — é 100% idempotente)
-- no SQL Editor do Supabase.
--
-- O que este script fecha:
-- 1. Impede qualquer visitante anônimo (anon) de ler pedidos, telefones ou endereços
--    em `public.site_orders` ou de inserir pedidos falsos pagos sem passar pelo servidor.
-- 2. Bloqueia acesso público/anônimo à sessão do WhatsApp (`public.whatsapp_sessions`),
--    quando existir, permitindo acesso apenas pelo servidor com SUPABASE_SERVICE_ROLE_KEY.
-- 3. Fecha a brecha de auto-promoção para Admin no cadastro (`public.admin_users`),
--    garantindo que apenas a trigger do banco (security definer) insira novos perfis.
-- 4. Garante que INSERT/UPDATE/DELETE em `site_orders` exijam `public.is_admin()` (admin aprovado),
--    preservando a leitura apenas dos próprios pedidos para clientes logados.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. BLINDAGEM DA TABELA `admin_users` (Fecha: "Admin no cadastro")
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
-- 2. BLINDAGEM DA TABELA `site_orders` (Fecha: "Abrir banco" e "Fingir Pix pago")
-- ------------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'site_orders'
  ) then
    alter table public.site_orders enable row level security;

    drop policy if exists "Public can insert site orders" on public.site_orders;
    drop policy if exists "Allow read site orders" on public.site_orders;
    drop policy if exists "Allow update site orders" on public.site_orders;
    drop policy if exists "Allow delete site orders" on public.site_orders;
    drop policy if exists "Admins full access site_orders" on public.site_orders;

    create policy "Admins full access site_orders"
      on public.site_orders
      for all
      to authenticated
      using (public.is_admin())
      with check (public.is_admin());

    create index if not exists idx_site_orders_gateway_id
      on public.site_orders ((order_data->>'paymentGatewayId'));
  end if;
end $$;

-- ------------------------------------------------------------------------------
-- 3. BLINDAGEM DA TABELA `whatsapp_sessions` (se existir no banco)
-- ------------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'whatsapp_sessions'
  ) then
    alter table public.whatsapp_sessions enable row level security;
    drop policy if exists "Allow full access whatsapp_sessions" on public.whatsapp_sessions;
  end if;
end $$;
