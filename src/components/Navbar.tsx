'use client';

import React from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { useStore } from '@/context/StoreContext';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { sanitizeHttpUrl } from '@/lib/url-safety';
import { ShoppingBag, ArrowUpRight, User } from 'lucide-react';
import { InstagramIcon } from '@/components/InstagramIcon';
import { APPLE_SPRING, RollingCurrency } from '@/components/ui/MotionPrimitives';

export default function Navbar() {
  const { settings, cart, cartTotal, setIsCartOpen, setCartCheckoutStep } = useStore();
  const { customerAccount, openAccountModal } = useCustomerAuth();
  const totalItems = cart.reduce((acc, item) => acc + item.quantity, 0);
  const firstName = customerAccount?.fullName?.trim().split(/\s+/)[0] || '';

  return (
    <header className="sticky top-0 z-40 w-full apple-glass border-b border-[#2E1609]/[0.07]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Marca */}
        <Link href="/" className="group flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full overflow-hidden ring-1 ring-[#2E1609]/10 bg-white shrink-0 shadow-[0_1px_3px_rgba(46,22,9,0.08)] group-hover:ring-[#C69255]/50 transition-all">
            <img
              src="/icon.png"
              alt={settings.storeName}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <span className="font-serif text-[17px] sm:text-lg font-semibold tracking-[-0.015em] text-[#241208] block leading-tight truncate">
              {settings.storeName}
            </span>
            <span className="text-[10px] tracking-[0.06em] uppercase text-[#8C6D53] font-medium block leading-none mt-1">
              Umuarama · PR
            </span>
          </div>
        </Link>

        {/* Navegação Desktop */}
        <nav className="hidden md:flex items-center gap-1 text-[13px] font-medium text-[#5E4A3B]">
          <Link
            href="/#cardapio"
            className="px-3.5 py-1.5 rounded-full hover:bg-[#2E1609]/[0.05] hover:text-[#241208] transition-colors"
          >
            Cardápio
          </Link>
          <Link
            href="/galeria"
            className="px-3.5 py-1.5 rounded-full hover:bg-[#2E1609]/[0.05] hover:text-[#241208] transition-colors"
          >
            Galeria
          </Link>
          <Link
            href="/#como-pedir"
            className="px-3.5 py-1.5 rounded-full hover:bg-[#2E1609]/[0.05] hover:text-[#241208] transition-colors"
          >
            Como pedir
          </Link>
          <a
            href={sanitizeHttpUrl(settings.instagramUrl, 'https://instagram.com')}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full hover:bg-[#2E1609]/[0.05] hover:text-[#241208] transition-colors"
          >
            <InstagramIcon className="w-3.5 h-3.5 text-[#B88346]" />
            <span>Instagram</span>
            <ArrowUpRight className="w-3 h-3 opacity-50" />
          </a>
        </nav>

        {/* Ações: Conta + Sacola (Pills estilo Apple) */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openAccountModal(customerAccount ? 'orders' : 'login')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/85 hover:bg-white border border-[#2E1609]/[0.1] text-[#241208] font-medium text-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title={customerAccount ? 'Meus pedidos e datas salvas' : 'Entrar ou criar conta'}
          >
            <User className="w-3.5 h-3.5 text-[#9B6B36]" />
            <span className="max-w-[90px] truncate">
              {customerAccount ? firstName || 'Conta' : 'Entrar'}
            </span>
            {customerAccount && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setCartCheckoutStep('cart');
              setIsCartOpen(true);
            }}
            className="relative flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1D0D] text-white font-medium text-xs transition-all active:scale-[0.97] shadow-[0_2px_10px_rgba(36,18,8,0.18)] cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5 text-[#D8A972]" />
            <span>Sacola</span>
            {totalItems > 0 && (
              <motion.span
                key={totalItems}
                initial={{ scale: 0.65 }}
                animate={{ scale: 1 }}
                transition={APPLE_SPRING}
                className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#C69255] text-white text-[10px] font-bold tabular-nums inline-flex items-center justify-center leading-none"
              >
                {totalItems}
              </motion.span>
            )}
            {cartTotal > 0 && (
              <span className="hidden sm:inline text-[11px] text-[#E6D3BF] tabular-nums pl-2 border-l border-white/15">
                <RollingCurrency value={cartTotal} />
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
