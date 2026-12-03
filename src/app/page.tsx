'use client';

import React, { useState } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import ProductCard from '@/components/ProductCard';
import CartDrawer from '@/components/CartDrawer';
import CustomOrderModal from '@/components/CustomOrderModal';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { Cake, ShoppingBag, ChevronRight } from 'lucide-react';
import { InstagramIcon } from '@/components/InstagramIcon';

export default function Home() {
  const { categories, products, settings, openCustomizer, cart, cartTotal, setIsCartOpen, setCartCheckoutStep } = useStore();
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');

  const availableProducts = products.filter((p) => p.isAvailable);
  const filteredProducts = availableProducts.filter((p) =>
    activeCategoryId === 'all' ? true : p.categoryId === activeCategoryId
  );

  const totalCartItems = cart.reduce((acc, item) => acc + item.quantity, 0);

  const sweetsProduct =
    products.find((p) => p.productType === 'sweets' && p.isCustomOrder) ||
    products.find((p) => p.name.toLowerCase().includes('cento') || p.name.toLowerCase().includes('doce')) ||
    products[0];

  const cakeProduct =
    products.find((p) => p.productType === 'cake' && p.isCustomOrder) ||
    products.find((p) => p.name.toLowerCase().includes('bolo')) ||
    products[1];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F3] text-[#2E1609] selection:bg-[#C69255] selection:text-white">
      <Navbar />

      <main className={`flex-1 ${totalCartItems > 0 ? 'pb-20 sm:pb-0' : ''}`}>
        {/* HERO COMPACTO E DIRETO PARA COMPRA */}
        <section className="pt-7 pb-8 sm:pt-14 sm:pb-14 border-b border-stone-200/70 bg-gradient-to-b from-white to-[#FAF7F3]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-8 space-y-5">
                <div className="space-y-2.5">
                  <h1 className="font-serif text-3xl sm:text-5xl font-bold text-[#2E1609] tracking-tight leading-[1.12]">
                    Doces de festa e bolos sob encomenda.
                  </h1>
                  <p className="text-sm sm:text-base text-stone-600 max-w-xl leading-relaxed">
                    Monte seus sabores na quantidade ideal e agende a retirada no ateliê em Umuarama.
                  </p>
                </div>

                {/* Atalhos principais de montagem (grandes e fáceis no celular) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 max-w-xl">
                  {sweetsProduct && (
                    <button
                      type="button"
                      onClick={() => openCustomizer(sweetsProduct)}
                      className="p-4 rounded-2xl bg-[#2E1609] hover:bg-[#4A2810] text-left text-white transition-all active:scale-[0.99] cursor-pointer flex items-center justify-between gap-3 shadow-sm"
                    >
                      <div>
                        <span className="font-semibold text-sm block">Montar doces</span>
                        <span className="text-[11px] text-[#D8C4B2] block mt-0.5">
                          Tradicional R$ 1,40 · Gourmet R$ 1,80 · Finos R$ 3,50+
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#C69255] shrink-0" />
                    </button>
                  )}

                  {cakeProduct && (
                    <button
                      type="button"
                      onClick={() => openCustomizer(cakeProduct)}
                      className="p-4 rounded-2xl bg-white hover:bg-[#FAF7F3] border border-[#D5BFA8] hover:border-[#C69255] text-left text-[#2E1609] transition-all active:scale-[0.99] cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Cake className="w-5 h-5 text-[#C69255] shrink-0" />
                        <div className="min-w-0">
                          <span className="font-semibold text-sm block">Montar bolo</span>
                          <span className="text-[11px] text-stone-500 block mt-0.5">
                            A partir de R$ 65/kg
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-stone-400 shrink-0" />
                    </button>
                  )}
                </div>
              </div>

              {/* Card compacto do ateliê (visível no desktop para não ocupar espaço no celular) */}
              <div className="hidden lg:block lg:col-span-4">
                <div className="rounded-2xl border border-stone-200 bg-white p-5 flex flex-col items-center text-center space-y-4">
                  <div className="w-28 h-28 rounded-full overflow-hidden border border-stone-200 bg-[#FAF7F3]">
                    <img
                      src="/logo.jpg"
                      alt={settings.storeName}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-serif text-lg font-bold text-[#2E1609]">
                      {settings.storeName}
                    </h2>
                    <p className="text-xs text-stone-500">
                      WhatsApp {settings.whatsapp}
                    </p>
                  </div>
                  <a
                    href={settings.instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#FAF7F3] hover:bg-[#EFE4D8] border border-stone-200 text-xs font-semibold text-[#2E1609] transition-colors"
                  >
                    <InstagramIcon className="w-4 h-4 text-[#C69255]" />
                    <span>{settings.instagram}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CARDÁPIO COM FILTRO FIXO NO CELULAR */}
        <section id="cardapio" className="py-8 sm:py-14">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#2E1609]">
                Cardápio
              </h2>
              <span className="text-xs text-stone-500">
                {filteredProducts.length} opç{filteredProducts.length === 1 ? 'ão' : 'ões'}
              </span>
            </div>

            {/* Abas de categoria fixas abaixo do header ao rolar */}
            <div className="sticky top-16 z-30 -mx-4 px-4 sm:mx-0 sm:px-0 py-2.5 bg-[#FAF7F3]/95 backdrop-blur-sm border-b border-stone-200/60 sm:border-none">
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
                <button
                  type="button"
                  onClick={() => setActiveCategoryId('all')}
                  className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeCategoryId === 'all'
                      ? 'bg-[#2E1609] text-white'
                      : 'bg-white text-stone-600 border border-stone-200 hover:border-[#C69255]'
                  }`}
                >
                  Todos ({availableProducts.length})
                </button>

                {categories.map((cat) => {
                  const count = availableProducts.filter((p) => p.categoryId === cat.id).length;
                  if (count === 0) return null;
                  const isActive = activeCategoryId === cat.id;

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategoryId(cat.id)}
                      className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'bg-[#2E1609] text-white'
                          : 'bg-white text-stone-600 border border-stone-200 hover:border-[#C69255]'
                      }`}
                    >
                      {cat.name} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grade de Produtos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6">
              {filteredProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </div>
        </section>

        {/* COMO PEDIR (COMPACTO) */}
        <section id="como-pedir" className="py-12 sm:py-16 bg-white border-t border-stone-200/70">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#2E1609]">
              Como pedir
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-5 rounded-2xl bg-[#FAF7F3] border border-stone-200/80 space-y-1.5">
                <span className="text-xs font-bold text-[#8A5A2B]">01</span>
                <h3 className="font-semibold text-sm text-[#2E1609]">Monte seu pedido</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Escolha os sabores de doces ou personalize seu bolo direto no cardápio.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-[#FAF7F3] border border-stone-200/80 space-y-1.5">
                <span className="text-xs font-bold text-[#8A5A2B]">02</span>
                <h3 className="font-semibold text-sm text-[#2E1609]">Agende e pague o sinal</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Escolha data e horário na sacola. Encomendas reservam a data com 50% de sinal via Pix.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-[#FAF7F3] border border-stone-200/80 space-y-1.5">
                <span className="text-xs font-bold text-[#8A5A2B]">03</span>
                <h3 className="font-semibold text-sm text-[#2E1609]">Retire no ateliê</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  No dia combinado, sua encomenda estará pronta para retirada em Umuarama - PR.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Barra flutuante da sacola no celular */}
      {totalCartItems > 0 && (
        <div className="fixed bottom-3 left-3 right-3 z-40 sm:hidden">
          <button
            type="button"
            onClick={() => {
              setCartCheckoutStep('cart');
              setIsCartOpen(true);
            }}
            className="w-full px-4 py-3.5 rounded-2xl bg-[#2E1609] text-white shadow-xl flex items-center justify-between active:scale-[0.99] cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-[#C69255] text-white text-xs font-bold flex items-center justify-center tabular-nums">
                {totalCartItems}
              </div>
              <span className="text-sm font-semibold">Ver sacola</span>
            </div>
            <span className="text-sm font-bold tabular-nums">
              {formatCurrency(cartTotal)}
            </span>
          </button>
        </div>
      )}

      <Footer />
      <CartDrawer />
      <CustomOrderModal />
    </div>
  );
}
