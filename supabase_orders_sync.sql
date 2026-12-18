-- ==============================================================================
-- ANA MELO CONFEITARIA - TABELA DE PEDIDOS DO SITE & SESSÃO WHATSAPP (BLINDADO)
-- Execute este script no SQL Editor do seu painel do Supabase (100% idempotente).
-- Pedidos de clientes são gravados exclusivamente pelo servidor (/api/orders/confirm)
-- usando SUPABASE_SERVICE_ROLE_KEY após validação no Mercado Pago.
-- ==============================================================================

create table if not exists public.site_orders (
  id text primary key,
  order_number text not null,
  customer_name text not null,
  scheduled_date text,
  source text not null default 'storefront',
  order_status text not null default 'received',
  payment_status text not null default 'pending',
  order_data jsonb not null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

create index if not exists idx_site_orders_created_at on public.site_orders (created_at desc);
create index if not exists idx_site_orders_gateway_id on public.site_orders ((order_data->>'paymentGatewayId'));

alter table public.site_orders enable row level security;
revoke all on public.site_orders from anon;
grant select, insert, update, delete on public.site_orders to authenticated;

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

-- ==============================================================================
-- SESSÃO PERSISTENTE DO WHATSAPP (BAILEYS) — ACESSO EXCLUSIVO SERVICE_ROLE
-- ==============================================================================
create table if not exists public.whatsapp_sessions (
  id text primary key,
  session_json text not null,
  updated_at timestamp with time zone not null default now()
);

alter table public.whatsapp_sessions enable row level security;
revoke all on public.whatsapp_sessions from anon, authenticated;
drop policy if exists "Allow full access whatsapp_sessions" on public.whatsapp_sessions;
