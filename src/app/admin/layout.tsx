'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/context/StoreContext';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { logoutAdmin, AdminUserProfile } from '@/lib/supabase-auth';
import { isImmediateOrder, isScheduledOrder, getLocalDateString } from '@/lib/utils';
import { DEFAULT_LOYALTY_REMINDER_DAYS, getEventUpcomingInfo } from '@/lib/loyalty';
import AdminNotificationCenter from '@/components/AdminNotificationCenter';
import {
  LayoutDashboard,
  ClipboardList,
  UtensilsCrossed,
  Cake,
  Boxes,
  Calculator,
  DollarSign,
  Settings,
  Calendar,
  ExternalLink,
  ChevronRight,
  LogOut,
  Menu,
  X,
  Heart,
  Camera,
  FileText,
} from 'lucide-react';

type NavItem = {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeCountKey?: 'readyDelivery' | 'scheduledPreOrder' | 'openQuotes' | 'lowStock' | 'loyaltyDue';
};

const navGroups: { title: string; items: NavItem[] }[] = [
  {
    title: 'Operação',
    items: [
      { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
      { label: 'Pronta Entrega', href: '/admin/pedidos', icon: ClipboardList, badgeCountKey: 'readyDelivery' },
      { label: 'Encomendas', href: '/admin/encomendas-agenda', icon: Calendar, badgeCountKey: 'scheduledPreOrder' },
      { label: 'Orçamentos', href: '/admin/orcamentos', icon: FileText, badgeCountKey: 'openQuotes' },
    ],
  },
  {
    title: 'Catálogo',
    items: [
      { label: 'Cardápio', href: '/admin/cardapio', icon: UtensilsCrossed },
      { label: 'Galeria', href: '/admin/galeria', icon: Camera },
      { label: 'Sabores', href: '/admin/encomendas', icon: Cake },
      { label: 'Estoque', href: '/admin/estoque', icon: Boxes, badgeCountKey: 'lowStock' },
      { label: 'Ficha Técnica', href: '/admin/ficha-tecnica', icon: Calculator },
    ],
  },
  {
    title: 'Gestão',
    items: [
      { label: 'Clientes', href: '/admin/clientes', icon: Heart, badgeCountKey: 'loyaltyDue' },
      { label: 'Financeiro', href: '/admin/financeiro', icon: DollarSign },
      { label: 'Configurações', href: '/admin/configuracoes', icon: Settings },
    ],
  },
];

const allNavItems = navGroups.flatMap((g) => g.items);

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { settings, orders, ingredients, customers, quotes, cloudSyncState, cloudSyncError } = useStore();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [currentUser, setCurrentUser] = useState<AdminUserProfile | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);

  // Fecha o drawer mobile automaticamente ao trocar de tela
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (pathname === '/admin/login') {
      setIsAuthenticated(true);
      return;
    }

    if (typeof window !== 'undefined') {
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      if (hash.includes('type=recovery') || search.includes('type=recovery')) {
        router.push(`/admin/login?mode=reset${hash || search}`);
        return;
      }
    }

    let isMounted = true;

    async function checkAuth() {
      if (supabase && isSupabaseConfigured) {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (!session?.user) {
            if (isMounted) {
              setIsAuthenticated(false);
              router.push('/admin/login');
            }
            return;
          }

          let { data: profile } = await supabase
            .from('admin_users')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();

          if (!profile) {
            const { data: newProfile } = await supabase
              .from('admin_users')
              .insert({
                id: session.user.id,
                email: session.user.email || '',
                full_name: session.user.user_metadata?.full_name || '',
                role: 'pending',
                is_approved: false,
                approved_at: null,
              })
              .select()
              .maybeSingle();

            if (newProfile) {
              profile = newProfile;
            }
          }

          if (profile && profile.is_approved && profile.role === 'admin') {
            if (isMounted) {
              sessionStorage.setItem('ana_melo_admin_auth', 'true');
              sessionStorage.setItem('ana_melo_admin_user', profile.email);
              setCurrentUser(profile as AdminUserProfile);
              setIsAuthenticated(true);
            }
          } else {
            await supabase.auth.signOut();
            if (isMounted) {
              setIsAuthenticated(false);
              router.push('/admin/login');
            }
          }
        } catch {
          if (isMounted) {
            setIsAuthenticated(false);
            router.push('/admin/login');
          }
        }
      } else if (process.env.NODE_ENV !== 'production') {
        // Fallback local permitido ESTRITAMENTE em ambiente de desenvolvimento sem Supabase
        const auth = sessionStorage.getItem('ana_melo_admin_auth');
        if (auth === 'true') {
          setIsAuthenticated(true);
          const email = sessionStorage.getItem('ana_melo_admin_user') || 'Administrador';
          setCurrentUser({
            id: 'local-admin',
            email,
            full_name: 'Administrador Confeitaria',
            role: 'admin',
            is_approved: true,
            approved_by: null,
            approved_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
          });
        } else {
          setIsAuthenticated(false);
          router.push('/admin/login');
        }
      } else {
        // Em produção, nunca libera o painel sem Supabase Auth ativo
        if (isMounted) {
          setIsAuthenticated(false);
          router.push('/admin/login');
        }
      }
    }

    checkAuth();

    let authListener: { subscription: { unsubscribe: () => void } } | null = null;
    if (supabase && isSupabaseConfigured) {
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || !session) {
          if (pathname !== '/admin/login') {
            setIsAuthenticated(false);
            router.push('/admin/login');
          }
        }
      });
      authListener = data;
    }

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [pathname, router]);

  if (pathname === '/admin/login') {
    return <>{children}</>;
  }

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen bg-[#160B05] flex items-center justify-center text-[#D8C4B2] text-xs">
        <div className="flex flex-col items-center gap-3.5">
          <div className="w-7 h-7 rounded-full border-2 border-[#C69255] border-t-transparent animate-spin" />
          <span className="text-[#B8A28E] font-medium">Verificando acesso...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  const handleLogout = async () => {
    await logoutAdmin();
    router.push('/admin/login');
  };

  const readyOrdersCount = orders.filter((o) => isImmediateOrder(o) && o.orderStatus === 'received').length;
  const scheduledOrdersCount = orders.filter((o) => isScheduledOrder(o) && o.orderStatus === 'received').length;
  const openQuotesCount = quotes.filter((q) => q.status === 'sent').length;
  const lowStockCount = ingredients.filter((i) => i.currentStock <= i.minStockAlert).length;
  const loyaltyTodayStr = getLocalDateString();
  const loyaltyLeadDays = settings.loyaltyReminderDaysBefore ?? DEFAULT_LOYALTY_REMINDER_DAYS;
  const dueLoyaltyCount = customers.reduce((acc, c) => {
    if (c.optOut) return acc;
    return (
      acc +
      c.events.filter((ev) => getEventUpcomingInfo(ev, loyaltyTodayStr, loyaltyLeadDays, false).isDueNow)
        .length
    );
  }, 0);

  const currentSectionLabel = allNavItems.find((n) => n.href === pathname)?.label || 'Dashboard';

  const renderSidebarLinks = (onItemClick?: () => void) => (
    <nav className="px-3 py-4 space-y-5">
      {navGroups.map((group) => (
        <div key={group.title} className="space-y-1">
          <span className="px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/30 block mb-1.5">
            {group.title}
          </span>
          {group.items.map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;

            let badge = null;
            if (item.badgeCountKey === 'readyDelivery' && readyOrdersCount > 0) {
              badge = (
                <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold bg-[#C69255] text-[#1A0D06] inline-flex items-center justify-center tabular-nums">
                  {readyOrdersCount}
                </span>
              );
            } else if (item.badgeCountKey === 'scheduledPreOrder' && scheduledOrdersCount > 0) {
              badge = (
                <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold bg-[#C69255]/25 text-[#E8BC84] inline-flex items-center justify-center tabular-nums">
                  {scheduledOrdersCount}
                </span>
              );
            } else if (item.badgeCountKey === 'openQuotes' && openQuotesCount > 0) {
              badge = (
                <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold bg-[#C69255]/25 text-[#E8BC84] inline-flex items-center justify-center tabular-nums">
                  {openQuotesCount}
                </span>
              );
            } else if (item.badgeCountKey === 'lowStock' && lowStockCount > 0) {
              badge = (
                <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 inline-flex items-center justify-center tabular-nums">
                  {lowStockCount}
                </span>
              );
            } else if (item.badgeCountKey === 'loyaltyDue' && dueLoyaltyCount > 0) {
              badge = (
                <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-semibold bg-[#C69255] text-[#1A0D06] inline-flex items-center justify-center tabular-nums">
                  {dueLoyaltyCount}
                </span>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onItemClick}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all ${
                  isActive
                    ? 'bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#B5A08E] hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    isActive ? 'text-[#DDA96D]' : 'text-[#7F6A59]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
                {badge}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2] flex flex-col text-[#241208]">
      {/* Gaveta Lateral Cupertino Quiet Glass (100% escondida quando fechada — abre no ☰ em qualquer tela!) */}
      <div
        className={`fixed inset-0 z-50 transition-opacity duration-300 ${
          isMobileMenuOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          className="fixed inset-0 bg-[#140A05]/45 backdrop-blur-sm transition-opacity duration-300"
          onClick={() => setIsMobileMenuOpen(false)}
        />
        <aside
          className={`fixed top-0 left-0 bottom-0 w-[272px] max-w-[85vw] bg-[#180C06]/95 backdrop-blur-2xl text-[#D8C4B2] flex flex-col justify-between h-full shadow-[0_24px_64px_rgba(0,0,0,0.45)] z-10 border-r border-white/[0.08] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="overflow-y-auto scrollbar-none">
            <div className="px-4 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full overflow-hidden ring-1 ring-[#DDA96D]/30 bg-[#2A150A] shrink-0">
                  <img src="/logo-dark.png" alt={settings.storeName} className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-serif text-[15px] font-semibold text-white tracking-[-0.01em] truncate leading-tight">
                    {settings.storeName}
                  </h2>
                  <span className="text-[10px] text-[#DDA96D] uppercase tracking-[0.14em] font-medium block mt-0.5">
                    Painel de Gestão
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#B5A08E] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                aria-label="Fechar menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {renderSidebarLinks(() => setIsMobileMenuOpen(false))}
          </div>

          <div className="p-3.5 border-t border-white/[0.07] bg-white/[0.02] space-y-1">
            {currentUser && (
              <div className="px-3 py-2 mb-1 rounded-xl bg-white/[0.04] flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-[#C69255]/25 border border-[#DDA96D]/30 text-[#F2D1A4] text-[11px] font-bold flex items-center justify-center shrink-0 uppercase">
                  {(currentUser.full_name || currentUser.email || 'A').charAt(0)}
                </div>
                <div className="min-w-0 leading-tight">
                  <p className="text-xs font-semibold text-white truncate">
                    {currentUser.full_name || 'Administrador'}
                  </p>
                  <p className="text-[10px] text-[#A8927E] truncate">{currentUser.email}</p>
                </div>
              </div>
            )}
            <Link
              href="/"
              target="_blank"
              onClick={() => setIsMobileMenuOpen(false)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-[#C8B4A0] hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <span>Abrir vitrine da loja</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#7F6A59]" />
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#9A8472] hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair da conta</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Área Principal (100% tela limpa — Header Quiet Glass enxuto com ☰) */}
      <main className="flex-1 min-w-0 overflow-x-clip bg-[#FAF7F2]">
        <header className="apple-glass border-b border-[#2E1609]/[0.07] px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="apple-pill-btn w-9 h-9 flex items-center justify-center cursor-pointer shrink-0"
              aria-label="Abrir menu de navegação"
              title="Menu de opções"
            >
              <Menu className="w-4 h-4" />
            </button>

            <Link href="/admin" className="flex items-center gap-2.5 min-w-0 group">
              <div className="w-7 h-7 rounded-full overflow-hidden ring-1 ring-[#2E1609]/12 bg-white shadow-[0_1px_3px_rgba(46,22,9,0.08)] shrink-0">
                <img src="/icon.png" alt="Ana Melo" className="w-full h-full object-cover" />
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[#917B69] truncate">
                <span className="hidden sm:inline font-serif font-semibold text-[#241208] text-[13px] tracking-[-0.01em] group-hover:text-[#9B6B36] transition-colors">
                  {settings.storeName}
                </span>
                <ChevronRight className="w-3.5 h-3.5 hidden sm:inline opacity-40 shrink-0" />
                <span className="font-semibold text-[#241208] sm:text-[#6E5949] text-sm sm:text-[13px] tracking-[-0.01em] truncate">
                  {currentSectionLabel}
                </span>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#2E1609]/[0.04] border border-[#2E1609]/[0.06] text-[11px] font-medium text-[#6A5545]"
              title="Sincronização automática em tempo real com a nuvem"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  cloudSyncState === 'error'
                    ? 'bg-rose-500'
                    : cloudSyncState === 'syncing'
                    ? 'bg-[#C69255] animate-pulse'
                    : 'bg-emerald-500'
                }`}
              />
              <span>
                {cloudSyncState === 'syncing'
                  ? 'Sincronizando'
                  : cloudSyncState === 'error'
                  ? 'Reconectando'
                  : 'Tempo Real'}
              </span>
            </div>

            <AdminNotificationCenter />

            {currentUser && (
              <div className="hidden md:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/80 border border-[#2E1609]/[0.07] text-xs font-medium text-[#5A4435]">
                <span className="max-w-[160px] truncate">
                  {currentUser.full_name || currentUser.email}
                </span>
              </div>
            )}
          </div>
        </header>

        {currentUser && currentUser.role !== 'admin' && (
          <div className="mx-3.5 sm:mx-6 lg:mx-8 mt-4 px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
            Atenção: o usuário <strong>{currentUser.email}</strong> está com perfil <code>{currentUser.role}</code> no Supabase. Para salvar alterações na nuvem, atualize <code>role = &apos;admin&apos;</code> em <code>admin_users</code>.
          </div>
        )}

        {cloudSyncState === 'error' && cloudSyncError && (
          <div className="mx-3.5 sm:mx-6 lg:mx-8 mt-4 px-4 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center justify-between gap-2">
            <span>Atenção: falha temporária ao salvar na nuvem ({cloudSyncError}). Tentando novamente automaticamente...</span>
          </div>
        )}

        <div
          key={pathname}
          className="apple-page-enter px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8 pb-28 md:pb-12 max-w-7xl mx-auto"
        >
          {children}
        </div>
      </main>

      {/* Tab Bar iOS Fixa no Celular */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 apple-glass-white border-t border-[#2E1609]/[0.08] px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1">
        {[
          { label: 'Início', href: '/admin', icon: LayoutDashboard, badge: 0 },
          { label: 'Agenda', href: '/admin/encomendas-agenda', icon: Calendar, badge: scheduledOrdersCount },
          { label: 'Pronta', href: '/admin/pedidos', icon: ClipboardList, badge: readyOrdersCount },
          { label: 'Caixa', href: '/admin/financeiro', icon: DollarSign, badge: 0 },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`relative flex flex-col items-center justify-center py-1 rounded-xl text-[10px] font-medium transition-colors min-w-0 ${
                isActive ? 'text-[#241208] font-semibold' : 'text-[#8C7664]'
              }`}
            >
              <div
                className={`relative px-2.5 py-1 rounded-full transition-colors ${
                  isActive ? 'bg-[#C69255]/15' : ''
                }`}
              >
                <Icon className={`w-[18px] h-[18px] ${isActive ? 'text-[#A66F33]' : 'text-[#8C7664]'}`} />
                {tab.badge > 0 && (
                  <span className="absolute -top-0.5 right-0 min-w-[15px] h-[15px] px-1 rounded-full bg-[#C69255] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </div>
              <span className="mt-0.5 truncate">{tab.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center py-1 rounded-xl text-[10px] font-medium text-[#8C7664] cursor-pointer"
        >
          <div className="px-3 py-0.5">
            <Menu className="w-[18px] h-[18px] text-[#8C7664]" />
          </div>
          <span className="mt-0.5">Menu</span>
        </button>
      </nav>
    </div>
  );
}
