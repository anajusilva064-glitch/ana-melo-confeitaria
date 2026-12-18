'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import ProductCard from '@/components/ProductCard';
import CartDrawer from '@/components/CartDrawer';
import CustomOrderModal from '@/components/CustomOrderModal';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { sanitizeHttpUrl } from '@/lib/url-safety';
import { GALLERY_CATEGORY_LABELS, getProductImages } from '@/lib/image-upload';
import { Cake, ChevronRight, MapPin, Phone, Candy, Camera, ArrowUpRight } from 'lucide-react';
import { InstagramIcon } from '@/components/InstagramIcon';

export default function Home() {
  const {
    categories,
    products,
    galleryPhotos,
    settings,
    openCustomizer,
    cart,
    cartTotal,
    setIsCartOpen,
    setCartCheckoutStep,
  } = useStore();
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

  // Prévia da Galeria do Ateliê na Home (prioriza fotos em destaque da galeria e completa com fotos do cardápio)
  const showcasePhotos = useMemo(() => {
    const items: Array<{ id: string; title: string; badge: string; imageUrl: string }> = [];
    const seen = new Set<string>();

    const visibleGallery = galleryPhotos
      .filter((g) => g.isVisible !== false && g.imageUrl)
      .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));

    for (const g of visibleGallery) {
      if (seen.has(g.imageUrl)) continue;
      seen.add(g.imageUrl);
      items.push({
        id: g.id,
        title: g.title,
        badge: GALLERY_CATEGORY_LABELS[g.category] || 'Ateliê',
        imageUrl: g.imageUrl,
      });
      if (items.length >= 6) return items;
    }

    for (const p of availableProducts) {
      for (const img of getProductImages(p)) {
        if (seen.has(img)) continue;
        seen.add(img);
        items.push({
          id: `home-gal-${p.id}-${items.length}`,
          title: p.name,
          badge: p.productType === 'cake' ? 'Bolos' : 'Doces',
          imageUrl: img,
        });
        if (items.length >= 6) return items;
      }
    }

    return items;
  }, [galleryPhotos, availableProducts]);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-[#241208] selection:bg-[#C69255]/25 selection:text-[#2E1609]">
      <Navbar />

      <main className={`flex-1 ${totalCartItems > 0 ? 'pb-24 sm:pb-0' : ''}`}>
        {/* HERO EDITORIAL MINIMALISTA */}
        <section className="relative overflow-hidden pt-10 pb-12 sm:pt-16 sm:pb-20 border-b border-[#2E1609]/[0.06] bg-gradient-to-b from-white via-[#FCF9F5] to-[#FAF7F2]">
          {/* Halo quente ultra-sutil */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[680px] h-[340px] rounded-full bg-[#C69255]/[0.07] blur-3xl"
          />

          <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              <div className="lg:col-span-8 space-y-6">
                <div className="space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/90 border border-[#2E1609]/[0.08] shadow-[0_1px_2px_rgba(46,22,9,0.03)] text-[11px] font-medium text-[#7A5D47]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#C69255] shrink-0" />
                    <span>Confeitaria artesanal · Umuarama, PR</span>
                  </div>

                  <h1 className="font-serif text-[32px] sm:text-[48px] font-semibold text-[#241208] tracking-[-0.025em] leading-[1.08] max-w-2xl">
                    Doces de festa e bolos feitos sob encomenda.
                  </h1>

                  <p className="text-[15px] sm:text-[16px] text-[#6A5545] max-w-xl leading-relaxed font-normal">
                    Escolha os sabores na quantidade ideal, agende a data da sua comemoração e retire fresquinho no ateliê.
                  </p>
                </div>

                {/* Atalhos principais de montagem (tamanhos equilibrados e sem aperto) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-2xl items-stretch">
                  {sweetsProduct && (
                    <button
                      type="button"
                      onClick={() => openCustomizer(sweetsProduct)}
                      className="group h-full p-4 rounded-[20px] bg-[#241208] hover:bg-[#351B0C] text-left text-white transition-all duration-200 active:scale-[0.985] cursor-pointer flex items-center justify-between gap-3 shadow-[0_10px_28px_-10px_rgba(36,18,8,0.45)] hover:shadow-[0_16px_34px_-12px_rgba(36,18,8,0.55)]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-white/[0.09] ring-1 ring-white/[0.08] flex items-center justify-center shrink-0">
                          <Candy className="w-5 h-5 text-[#DDA96D]" />
                        </div>
                        <div className="min-w-0">
                          <span className="font-semibold text-[15px] tracking-[-0.01em] block">
                            Montar doces
                          </span>
                          <span className="text-[11px] text-[#D7C3B0] block mt-0.5 leading-snug">
                            Tradicional R$ 1,40 · Gourmet R$ 1,80
                          </span>
                        </div>
                      </div>
                      <span className="w-7 h-7 rounded-full bg-white/10 group-hover:bg-[#C69255] flex items-center justify-center shrink-0 transition-colors">
                        <ChevronRight className="w-4 h-4 text-white" />
                      </span>
                    </button>
                  )}

                  {cakeProduct && (
                    <button
                      type="button"
                      onClick={() => openCustomizer(cakeProduct)}
                      className="group h-full p-4 rounded-[20px] apple-card apple-card-hover text-left text-[#241208] active:scale-[0.985] cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-[#FAF3EA] ring-1 ring-[#C69255]/20 flex items-center justify-center shrink-0">
                          <Cake className="w-5 h-5 text-[#B57D40]" />
                        </div>
                        <div className="min-w-0">
                          <span className="font-semibold text-[15px] tracking-[-0.01em] block">
                            Montar bolo
                          </span>
                          <span className="text-[11px] text-[#7A6353] block mt-0.5 leading-snug">
                            A partir de R$ 65/kg · Massa e recheios
                          </span>
                        </div>
                      </div>
                      <span className="w-7 h-7 rounded-full bg-[#F5EFE7] group-hover:bg-[#241208] group-hover:text-white text-[#7A6353] flex items-center justify-center shrink-0 transition-colors">
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Card refinado do Ateliê (desktop) */}
              <div className="hidden lg:block lg:col-span-4">
                <div className="apple-card rounded-[26px] p-6 flex flex-col items-center text-center space-y-4 relative overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#FAF3EA]/70 to-transparent"
                  />
                  <div className="relative w-24 h-24 rounded-full overflow-hidden ring-4 ring-white shadow-[0_8px_24px_rgba(46,22,9,0.12)] bg-[#FAF7F2]">
                    <img
                      src="/logo.png"
                      alt={settings.storeName}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="font-serif text-lg font-semibold text-[#241208] tracking-[-0.01em]">
                      {settings.storeName}
                    </h2>
                    <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-[#7A6353]">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <MapPin className="w-3.5 h-3.5 text-[#C69255]" />
                        Umuarama - PR
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap">
                        <Phone className="w-3 h-3 text-[#C69255]" />
                        {settings.whatsapp}
                      </span>
                    </div>
                  </div>
                  <a
                    href={sanitizeHttpUrl(settings.instagramUrl, 'https://instagram.com')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#FAF7F2] hover:bg-[#F2EAE0] border border-[#2E1609]/[0.08] text-xs font-semibold text-[#241208] transition-colors truncate"
                  >
                    <InstagramIcon className="w-4 h-4 text-[#B88346] shrink-0" />
                    <span className="truncate">{settings.instagram}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CARDÁPIO COM FILTRO FROSTED */}
        <section id="cardapio" className="py-10 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6 sm:space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl sm:text-[32px] font-semibold text-[#241208] tracking-[-0.02em] leading-tight">
                  Cardápio
                </h2>
                <p className="text-xs sm:text-sm text-[#7A6353] mt-1">
                  Toque em qualquer item para montar ou adicionar à sacola.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Link
                  href="/galeria"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white hover:bg-[#FAF2E6] border border-[#2E1609]/[0.09] text-xs font-medium text-[#241208] transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-[#B57D40]" />
                  <span>Ver galeria</span>
                </Link>
                <span className="text-xs font-medium text-[#8C7360] tabular-nums">
                  {filteredProducts.length} opç{filteredProducts.length === 1 ? 'ão' : 'ões'}
                </span>
              </div>
            </div>

            {/* Abas de categoria: sticky frosted no celular, estática e limpa no desktop (sem sobrepor cards) */}
            <div className="sticky top-16 z-30 -mx-4 px-4 py-3 apple-glass border-b border-[#2E1609]/[0.06] sm:static sm:mx-0 sm:px-0 sm:py-0 sm:bg-transparent sm:backdrop-blur-none sm:border-none">
              <div className="flex items-center gap-2 overflow-x-auto sm:flex-wrap scrollbar-none pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveCategoryId('all')}
                  className={`px-4 py-2 rounded-full text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                    activeCategoryId === 'all'
                      ? 'bg-[#241208] text-white shadow-[0_4px_12px_rgba(36,18,8,0.2)]'
                      : 'bg-white/90 text-[#665141] border border-[#2E1609]/[0.08] hover:border-[#C69255]/50 hover:text-[#241208]'
                  }`}
                >
                  Todos <span className="opacity-65 ml-0.5 tabular-nums">({availableProducts.length})</span>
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
                      className={`px-4 py-2 rounded-full text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'bg-[#241208] text-white shadow-[0_4px_12px_rgba(36,18,8,0.2)]'
                          : 'bg-white/90 text-[#665141] border border-[#2E1609]/[0.08] hover:border-[#C69255]/50 hover:text-[#241208]'
                      }`}
                    >
                      {cat.name} <span className="opacity-65 ml-0.5 tabular-nums">({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grade de Produtos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              {filteredProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </div>
        </section>

        {/* PRÉVIA DA GALERIA DO ATELIÊ */}
        {showcasePhotos.length > 0 && (
          <section className="py-12 sm:py-16 border-t border-[#2E1609]/[0.06] bg-[#FCF9F4]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#B57D40] block">
                    Detalhes reais do ateliê
                  </span>
                  <h2 className="font-serif text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.02em]">
                    Galeria de Doces & Bolos
                  </h2>
                </div>

                <Link
                  href="/galeria"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium transition-colors self-start sm:self-auto shrink-0"
                >
                  <span>Explorar galeria completa</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#DDA96D]" />
                </Link>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
                {showcasePhotos.map((item) => (
                  <Link
                    key={item.id}
                    href="/galeria"
                    className="group relative aspect-square rounded-[20px] overflow-hidden bg-[#F4EEE6] ring-1 ring-[#2E1609]/[0.08] shadow-[0_2px_10px_rgba(46,22,9,0.05)]"
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.07] transition-transform duration-500 ease-out"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/70 via-black/25 to-transparent">
                      <span className="text-[10px] font-medium text-[#F3D3A6] block leading-none">
                        {item.badge}
                      </span>
                      <span className="text-[11px] font-semibold text-white line-clamp-1 mt-0.5">
                        {item.title}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* COMO PEDIR (BENTO LIMPO) */}
        <section id="como-pedir" className="py-14 sm:py-20 bg-white border-t border-[#2E1609]/[0.06]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#B57D40] block">
                Simples e transparente
              </span>
              <h2 className="font-serif text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.02em]">
                Como fazer seu pedido
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
              {[
                {
                  step: '01',
                  title: 'Monte seu pedido',
                  desc: 'Escolha seus sabores favoritos de doces ou personalize massa, recheio e decoração do bolo.',
                },
                {
                  step: '02',
                  title: 'Agende e reserve',
                  desc: 'Selecione a data e horário na sacola. Encomendas reservam a agenda com 50% de sinal via Pix ou cartão.',
                },
                {
                  step: '03',
                  title: 'Retire no ateliê',
                  desc: 'Tudo é preparado próximo ao evento e entregue fresquinho na hora marcada em Umuarama - PR.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="p-6 rounded-[24px] bg-[#FAF7F2] border border-[#2E1609]/[0.06] space-y-3"
                >
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-white border border-[#2E1609]/[0.08] text-[11px] font-semibold text-[#9B6B36] tabular-nums shadow-[0_1px_2px_rgba(46,22,9,0.04)]">
                    {item.step}
                  </span>
                  <h3 className="font-semibold text-[15px] tracking-[-0.01em] text-[#241208]">
                    {item.title}
                  </h3>
                  <p className="text-[13px] text-[#6A5545] leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Cápsula flutuante da sacola no celular */}
      {totalCartItems > 0 && (
        <div className="fixed bottom-4 left-4 right-4 z-40 sm:hidden">
          <button
            type="button"
            onClick={() => {
              setCartCheckoutStep('cart');
              setIsCartOpen(true);
            }}
            className="w-full px-4 py-3.5 rounded-full apple-glass-dark text-white border border-white/10 shadow-[0_14px_32px_rgba(24,10,4,0.4)] flex items-center justify-between active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <span className="min-w-[26px] h-[26px] px-1.5 rounded-full bg-[#C69255] text-white text-xs font-bold flex items-center justify-center tabular-nums">
                {totalCartItems}
              </span>
              <span className="text-sm font-semibold tracking-[-0.01em]">Ver sacola</span>
            </div>
            <span className="text-sm font-semibold tabular-nums pr-1">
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
