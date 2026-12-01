-- ==============================================================================
-- ANA MELO CONFEITARIA - TABELA DE PEDIDOS DO SITE (SINCRONIZAÇÃO EM TEMPO REAL)
-- Execute este script no SQL Editor do seu painel do Supabase (apenas 1 vez).
-- Isso permite que pedidos feitos no celular de qualquer cliente apareçam
-- automaticamente no painel Admin (Agenda, Pronta Entrega e Financeiro).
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

-- Índice para ordenar rapidamente pelos pedidos mais recentes
create index if not exists idx_site_orders_created_at on public.site_orders (created_at desc);

-- Ativa RLS
alter table public.site_orders enable row level security;

-- Clientes (sem login) podem registrar novos pedidos feitos no site
drop policy if exists "Public can insert site orders" on public.site_orders;
create policy "Public can insert site orders"
  on public.site_orders
  for insert
  to anon, authenticated
  with check (true);

-- Administradores autenticados (e leitura do painel) podem consultar, atualizar e excluir pedidos
drop policy if exists "Allow read site orders" on public.site_orders;
create policy "Allow read site orders"
  on public.site_orders
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Allow update site orders" on public.site_orders;
create policy "Allow update site orders"
  on public.site_orders
  for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Allow delete site orders" on public.site_orders;
create policy "Allow delete site orders"
  on public.site_orders
  for delete
  to authenticated
  using (true);

-- ==============================================================================
-- SESSÃO PERSISTENTE DO WHATSAPP (BAILEYS)
-- Guarda as credenciais do pareamento no banco para a conexão NÃO cair na Vercel
-- nem exigir novo QR Code quando o servidor reiniciar.
-- ==============================================================================
create table if not exists public.whatsapp_sessions (
  id text primary key,
  session_json text not null,
  updated_at timestamp with time zone not null default now()
);

alter table public.whatsapp_sessions enable row level security;

drop policy if exists "Allow full access whatsapp_sessions" on public.whatsapp_sessions;
create policy "Allow full access whatsapp_sessions"
  on public.whatsapp_sessions
  for all
  to anon, authenticated
  using (true)
  with check (true);
