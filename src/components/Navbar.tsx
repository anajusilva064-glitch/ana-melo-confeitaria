'use client';

import React from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { ShoppingBag, ArrowUpRight } from 'lucide-react';
import { InstagramIcon } from '@/components/InstagramIcon';

export default function Navbar() {
  const { settings, cart, cartTotal, setIsCartOpen, setCartCheckoutStep } = useStore();
  const totalItems = cart.reduce((acc, item) => acc + item.quantity, 0);

  return (
    <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-stone-200/80">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Marca */}
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full overflow-hidden border border-stone-200 bg-white shrink-0">
            <img
              src="/icon.jpg"
              alt={settings.storeName}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <span className="font-serif text-base sm:text-lg font-bold tracking-tight text-[#2E1609] block leading-tight truncate">
              {settings.storeName}
            </span>
            <span className="text-[10px] text-[#8C6D53] font-medium block leading-none mt-0.5">
              Umuarama - PR
            </span>
          </div>
        </Link>

        {/* Navegação Desktop */}
        <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-stone-600">
          <Link href="#cardapio" className="hover:text-[#2E1609] transition-colors">
            Cardápio
          </Link>
          <Link href="#como-pedir" className="hover:text-[#2E1609] transition-colors">
            Como pedir
          </Link>
          <a
            href={settings.instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-stone-600 hover:text-[#2E1609] transition-colors"
          >
            <InstagramIcon className="w-3.5 h-3.5 text-[#C69255]" />
            <span>Instagram</span>
            <ArrowUpRight className="w-3 h-3 opacity-60" />
          </a>
        </nav>

        {/* Botão Sacola */}
        <button
          type="button"
          onClick={() => {
            setCartCheckoutStep('cart');
            setIsCartOpen(true);
          }}
          className="relative flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-medium text-xs transition-colors active:scale-98 cursor-pointer shrink-0"
        >
          <ShoppingBag className="w-4 h-4 text-[#C69255]" />
          <span>Sacola</span>
          {totalItems > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#C69255] text-white text-[10px] font-bold tabular-nums leading-none">
              {totalItems}
            </span>
          )}
          {cartTotal > 0 && (
            <span className="hidden sm:inline text-[11px] text-[#E8D5C4] tabular-nums pl-1 border-l border-white/15">
              {formatCurrency(cartTotal)}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
