-- ==============================================================================
-- ANA MELO CONFEITARIA - CONTAS DE CLIENTES & MEUS PEDIDOS (SUPABASE)
-- ==============================================================================
-- Execute este script 1 vez no SQL Editor do seu painel do Supabase.
--
-- O que este script faz com 100% de segurança:
-- 1. Atualiza a trigger `handle_new_admin_user()` para que cadastros de CLIENTES
--    (account_type = 'customer') NUNCA entrem na tabela `public.admin_users`.
-- 2. Cria a tabela `public.customer_accounts` com RLS estrito (cada cliente
--    acessa apenas o próprio perfil; administradores aprovados podem consultar).
-- 3. Permite que clientes logados leiam APENAS seus próprios pedidos em
--    `public.site_orders` (somente SELECT — nunca INSERT/UPDATE/DELETE).
-- ==============================================================================

-- 1. Impede que contas de clientes entrem em `public.admin_users`
create or replace function public.handle_new_admin_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  user_count int;
begin
  -- Se o cadastro veio da vitrine como cliente, não cria registro em admin_users
  if coalesce(new.raw_user_meta_data->>'account_type', '') = 'customer' then
    return new;
  end if;

  select count(*) into user_count from public.admin_users;

  if user_count = 0 then
    insert into public.admin_users (id, email, full_name, role, is_approved, approved_at)
    values (
      new.id,
      new.email,
      coalesce(new.raw_user_meta_data->>'full_name', 'Administrador Master'),
      'admin',
      true,
      now()
    );
  else
    insert into public.admin_users (id, email, full_name, role, is_approved, approved_at)
    values (
      new.id,
      new.email,
      coalesce(new.raw_user_meta_data->>'full_name', ''),
      'pending',
      false,
      null
    );
  end if;
  return new;
end;
$$;

-- 2. Tabela de contas de clientes da loja
create table if not exists public.customer_accounts (
  id uuid references auth.users(id) on delete cascade primary key,
  email text not null,
  full_name text not null,
  phone text not null default '',
  phone_digits text not null default '',
  saved_events jsonb not null default '[]'::jsonb,
  marketing_opt_in boolean not null default true,
  privacy_accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Caso a tabela já exista de uma versão anterior, garante as colunas de consentimento LGPD
alter table public.customer_accounts
  add column if not exists marketing_opt_in boolean not null default true;
alter table public.customer_accounts
  add column if not exists privacy_accepted_at timestamptz not null default now();

create index if not exists idx_customer_accounts_phone_digits
  on public.customer_accounts (phone_digits);

create index if not exists idx_customer_accounts_email
  on public.customer_accounts (lower(email));

grant select, insert, update, delete on public.customer_accounts to authenticated;

alter table public.customer_accounts enable row level security;

drop policy if exists "Customers can read own account" on public.customer_accounts;
drop policy if exists "Customers can insert own account" on public.customer_accounts;
drop policy if exists "Customers can update own account" on public.customer_accounts;
drop policy if exists "Customers can delete own account" on public.customer_accounts;
drop policy if exists "Admins can read all customer accounts" on public.customer_accounts;

create policy "Customers can read own account"
  on public.customer_accounts
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Customers can insert own account"
  on public.customer_accounts
  for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Customers can update own account"
  on public.customer_accounts
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Direito à eliminação dos dados pelo titular (Art. 18, VI da LGPD)
create policy "Customers can delete own account"
  on public.customer_accounts
  for delete
  to authenticated
  using ((select auth.uid()) = id);

create policy "Admins can read all customer accounts"
  on public.customer_accounts
  for select
  to authenticated
  using (public.is_admin());

-- 3. Permite ao cliente logado ver APENAS os próprios pedidos em `site_orders` (somente leitura)
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'site_orders'
  ) then
    drop policy if exists "Customers can read own site orders" on public.site_orders;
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
  end if;
end $$;
