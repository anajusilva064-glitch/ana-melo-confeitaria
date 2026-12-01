'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/context/StoreContext';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { logoutAdmin, AdminUserProfile } from '@/lib/supabase-auth';
import { isImmediateOrder, isScheduledOrder } from '@/lib/utils';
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
} from 'lucide-react';

const navItems = [
  { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
  { label: 'Pronta Entrega', href: '/admin/pedidos', icon: ClipboardList, badgeCountKey: 'readyDelivery' },
  { label: 'Encomendas', href: '/admin/encomendas-agenda', icon: Calendar, badgeCountKey: 'scheduledPreOrder' },
  { label: 'Cardápio', href: '/admin/cardapio', icon: UtensilsCrossed },
  { label: 'Sabores', href: '/admin/encomendas', icon: Cake },
  { label: 'Estoque', href: '/admin/estoque', icon: Boxes, badgeCountKey: 'lowStock' },
  { label: 'Ficha Técnica', href: '/admin/ficha-tecnica', icon: Calculator },
  { label: 'Financeiro', href: '/admin/financeiro', icon: DollarSign },
  { label: 'Configurações', href: '/admin/configuracoes', icon: Settings },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { settings, orders, ingredients } = useStore();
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
      // 1. Se o Supabase estiver configurado, valida a sessão e se o usuário está aprovado
      if (supabase && isSupabaseConfigured) {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (!session?.user) {
            if (isMounted) {
              setIsAuthenticated(false);
              router.push('/admin/login');
            }
            return;
          }

          // Busca perfil do usuário em admin_users
          let { data: profile } = await supabase
            .from('admin_users')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();

          if (!profile) {
            // Se o perfil ainda não foi gerado pela trigger, verifica se é o primeiro usuário
            const { count } = await supabase
              .from('admin_users')
              .select('*', { count: 'exact', head: true });

            const isFirst = (count ?? 0) === 0;

            const { data: newProfile } = await supabase
              .from('admin_users')
              .insert({
                id: session.user.id,
                email: session.user.email || '',
                full_name: session.user.user_metadata?.full_name || 'Administrador Master',
                role: isFirst ? 'admin' : 'pending',
                is_approved: isFirst,
                approved_at: isFirst ? new Date().toISOString() : null,
              })
              .select()
              .maybeSingle();

            if (newProfile) {
              profile = newProfile;
            }
          }

          // Acesso só é permitido se is_approved for true
          if (profile && profile.is_approved) {
            if (isMounted) {
              sessionStorage.setItem('ana_melo_admin_auth', 'true');
              sessionStorage.setItem('ana_melo_admin_user', profile.email);
              setCurrentUser(profile as AdminUserProfile);
              setIsAuthenticated(true);
            }
          } else {
            // Se o usuário não está aprovado pelo administrador, desconecta imediatamente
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
      } else {
        // Fallback para desenvolvimento local caso o Supabase não esteja ativo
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
      }
    }

    checkAuth();

    // Listener para mudanças de estado de autenticação no Supabase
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

  // Se estiver na tela de login, renderiza apenas o conteúdo de login sem sidebar
  if (pathname === '/admin/login') {
    return <>{children}</>;
  }

  // Enquanto valida autenticação
  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen bg-[#1F1108] flex items-center justify-center text-[#D8C4B2] text-xs">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-[#C69255] border-t-transparent animate-spin" />
          <span>Verificando credenciais e autorização no Supabase...</span>
        </div>
      </div>
    );
  }

  // Se não autenticado
  if (!isAuthenticated) {
    return null;
  }

  const handleLogout = async () => {
    await logoutAdmin();
    router.push('/admin/login');
  };

  // Separação estrita dos contadores:
  // Pedidos de Pronta Entrega para a cozinha agora
  const readyOrdersCount = orders.filter((o) => isImmediateOrder(o) && o.orderStatus === 'received').length;
  // Encomendas Agendadas recebidas
  const scheduledOrdersCount = orders.filter((o) => isScheduledOrder(o) && o.orderStatus === 'received').length;
  const lowStockCount = ingredients.filter((i) => i.currentStock <= i.minStockAlert).length;

  const currentSectionLabel = navItems.find((n) => n.href === pathname)?.label || 'Dashboard';

  const renderSidebarLinks = (onItemClick?: () => void) => (
    <nav className="p-3 space-y-1">
      {navItems.map((item) => {
        const isActive = pathname === item.href;
        const Icon = item.icon;

        let badge = null;
        if (item.badgeCountKey === 'readyDelivery' && readyOrdersCount > 0) {
          badge = (
            <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#C69255] text-white">
              {readyOrdersCount}
            </span>
          );
        } else if (item.badgeCountKey === 'scheduledPreOrder' && scheduledOrdersCount > 0) {
          badge = (
            <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#A67540] text-white">
              {scheduledOrdersCount}
            </span>
          );
        } else if (item.badgeCountKey === 'lowStock' && lowStockCount > 0) {
          badge = (
            <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#7A5A43] text-white">
              {lowStockCount}
            </span>
          );
        }

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onItemClick}
            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
              isActive
                ? 'bg-[#3D1F0D] text-[#C69255] border border-[#5C3317]'
                : 'text-[#B59F8B] hover:text-white hover:bg-[#3D1F0D]/60'
            }`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#C69255]' : 'text-[#8A725E]'}`} />
            <span>{item.label}</span>
            {badge}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F5] flex flex-col md:flex-row text-[#3D1F0D]">
      {/* Sidebar Desktop (fixa à esquerda em telas médias/grandes) */}
      <aside className="hidden md:flex md:w-60 bg-[#2C1407] text-[#D8C4B2] flex-col justify-between shrink-0 border-r border-[#4A2810] sticky top-0 h-screen">
        <div className="overflow-y-auto">
          <div className="p-5 border-b border-[#3D1F0D] flex items-center gap-3">
            <div className="w-9 h-9 rounded-full overflow-hidden border border-[#5C3317] bg-[#3D1F0D] shrink-0">
              <img
                src="/logo-dark.jpg"
                alt={settings.storeName}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-sm font-bold text-white tracking-wide truncate">
                {settings.storeName}
              </h2>
              <span className="text-[10px] text-[#C69255] uppercase tracking-widest font-medium block">
                Painel
              </span>
            </div>
          </div>

          {renderSidebarLinks()}
        </div>

        <div className="p-4 border-t border-[#3D1F0D] space-y-1.5">
          <Link
            href="/"
            target="_blank"
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-[#D8C4B2] hover:bg-[#3D1F0D] transition-colors"
          >
            <span>Abrir loja</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#8A725E]" />
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#8A725E] hover:text-rose-300 hover:bg-rose-950/30 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </aside>

      {/* Drawer Mobile (menu completo deslizante) */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#2C1407] text-[#D8C4B2] flex flex-col justify-between h-full shadow-2xl z-10">
            <div className="overflow-y-auto">
              <div className="p-4 border-b border-[#3D1F0D] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full overflow-hidden border border-[#5C3317] shrink-0">
                    <img src="/logo-dark.jpg" alt={settings.storeName} className="w-full h-full object-cover" />
                  </div>
                  <span className="font-serif text-sm font-bold text-white truncate">
                    {settings.storeName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-[#B59F8B] hover:bg-[#3D1F0D]"
                  aria-label="Fechar menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {renderSidebarLinks(() => setIsMobileMenuOpen(false))}
            </div>

            <div className="p-4 border-t border-[#3D1F0D] space-y-1.5">
              <Link
                href="/"
                target="_blank"
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium text-[#D8C4B2] hover:bg-[#3D1F0D]"
              >
                <span>Abrir loja</span>
                <ExternalLink className="w-3.5 h-3.5 text-[#8A725E]" />
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-medium text-[#8A725E] hover:text-rose-300"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Área Principal */}
      <main className="flex-1 min-w-0 overflow-x-hidden bg-[#FAF8F5]">
        <header className="bg-white/95 backdrop-blur-xs border-b border-stone-200/80 px-4 sm:px-6 py-3 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="md:hidden p-1.5 -ml-1 rounded-lg text-stone-700 hover:bg-stone-100 cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 text-xs text-stone-400 truncate">
              <span className="hidden sm:inline">Painel</span>
              <ChevronRight className="w-3 h-3 hidden sm:inline" />
              <span className="font-semibold text-stone-900 text-sm sm:text-xs truncate">
                {currentSectionLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {currentUser && (
              <span className="hidden sm:inline text-xs font-medium text-stone-600">
                {currentUser.full_name || currentUser.email}
              </span>
            )}

            <div className="w-7 h-7 rounded-full overflow-hidden border border-stone-200">
              <img src="/icon.jpg" alt="Ana Melo" className="w-full h-full object-cover" />
            </div>
          </div>
        </header>

        <div className="p-4 sm:p-8 pb-24 md:pb-8 max-w-7xl mx-auto">{children}</div>
      </main>

      {/* Barra Inferior Fixa no Celular (acesso rápido com o polegar) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-stone-200 px-1 py-1.5 grid grid-cols-5 gap-0.5">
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
              className={`relative flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-medium transition-colors ${
                isActive ? 'text-[#2E1609] font-semibold' : 'text-stone-400'
              }`}
            >
              <div className="relative">
                <Icon className={`w-5 h-5 ${isActive ? 'text-[#C69255]' : 'text-stone-400'}`} />
                {tab.badge > 0 && (
                  <span className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-[#C69255] text-white text-[9px] font-bold flex items-center justify-center">
                    {tab.badge}
                  </span>
                )}
              </div>
              <span className="mt-0.5">{tab.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-medium text-stone-400 cursor-pointer"
        >
          <Menu className="w-5 h-5 text-stone-400" />
          <span className="mt-0.5">Menu</span>
        </button>
      </nav>
    </div>
  );
}
