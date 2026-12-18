'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import CartDrawer from '@/components/CartDrawer';
import CustomOrderModal from '@/components/CustomOrderModal';
import { APPLE_SPRING, SlidingTabs } from '@/components/ui/MotionPrimitives';
import { useStore } from '@/context/StoreContext';
import { GalleryCategory, Product } from '@/types';
import { GALLERY_CATEGORY_LABELS, getProductImages } from '@/lib/image-upload';
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  SlidersHorizontal,
  X,
} from 'lucide-react';

type DisplayPhoto = {
  id: string;
  title: string;
  description?: string;
  category: GalleryCategory;
  imageUrl: string;
  linkedProduct?: Product;
  fromGallery: boolean;
};

function inferGalleryCategoryFromProduct(product: Product): GalleryCategory {
  const name = product.name.toLowerCase();
  if (product.productType === 'cake' || name.includes('bolo')) return 'cakes';
  if (name.includes('fino') || name.includes('finos') || name.includes('trufa')) return 'sweets_fine';
  if (name.includes('tradiciona')) return 'sweets_traditional';
  if (name.includes('gourmet') || product.productType === 'sweets') return 'sweets_gourmet';
  return 'events';
}

const CATEGORY_ORDER: GalleryCategory[] = [
  'sweets_gourmet',
  'sweets_traditional',
  'sweets_fine',
  'cakes',
  'events',
];

export default function GaleriaPage() {
  const { galleryPhotos, products, settings, openCustomizer } = useStore();
  const [activeCategory, setActiveCategory] = useState<'all' | GalleryCategory>('all');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Une fotos cadastradas na Galeria + fotos reais dos produtos do Cardápio (sem duplicar URLs)
  const allPhotos: DisplayPhoto[] = useMemo(() => {
    const result: DisplayPhoto[] = [];
    const seenUrls = new Set<string>();

    // 1. Fotos adicionadas diretamente na Galeria (prioridade no topo)
    for (const gp of galleryPhotos) {
      if (gp.isVisible === false) continue;
      const cleanUrl = (gp.imageUrl || '').trim();
      if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
      seenUrls.add(cleanUrl);
      result.push({
        id: gp.id,
        title: gp.title || 'Criação do Ateliê',
        description: gp.description,
        category: gp.category || 'events',
        imageUrl: cleanUrl,
        fromGallery: true,
      });
    }

    // 2. Fotos cadastradas nos produtos disponíveis do Cardápio (roleta + capa)
    for (const prod of products) {
      if (!prod.isAvailable) continue;
      const imgs = getProductImages(prod);
      const inferredCat = inferGalleryCategoryFromProduct(prod);
      imgs.forEach((imgUrl, idx) => {
        if (seenUrls.has(imgUrl)) return;
        seenUrls.add(imgUrl);
        result.push({
          id: `prod-gal-${prod.id}-${idx}`,
          title: imgs.length > 1 ? `${prod.name} (${idx + 1}/${imgs.length})` : prod.name,
          description: prod.description,
          category: inferredCat,
          imageUrl: imgUrl,
          linkedProduct: prod,
          fromGallery: false,
        });
      });
    }

    return result;
  }, [galleryPhotos, products]);

  const filteredPhotos = useMemo(() => {
    if (activeCategory === 'all') return allPhotos;
    return allPhotos.filter((p) => p.category === activeCategory);
  }, [allPhotos, activeCategory]);

  // Navegação por teclado no Lightbox
  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % filteredPhotos.length));
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + filteredPhotos.length) % filteredPhotos.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, filteredPhotos.length]);

  const activeLightboxPhoto =
    lightboxIndex !== null && filteredPhotos[lightboxIndex] ? filteredPhotos[lightboxIndex] : null;

  const sweetsFallback =
    products.find((p) => p.productType === 'sweets' && p.isCustomOrder) || products[0];
  const cakeFallback =
    products.find((p) => p.productType === 'cake' && p.isCustomOrder) || products[1] || products[0];

  const handleOrderFromPhoto = (photo: DisplayPhoto) => {
    setLightboxIndex(null);
    if (photo.linkedProduct?.isCustomOrder) {
      openCustomizer(photo.linkedProduct);
      return;
    }
    if (photo.category === 'cakes' && cakeFallback) {
      openCustomizer(cakeFallback);
      return;
    }
    if (sweetsFallback) {
      openCustomizer(sweetsFallback);
    }
  };

  const whatsappDigits = (settings.whatsapp || '44999739472').replace(/\D/g, '');
  const fullWaNumber = whatsappDigits.startsWith('55') ? whatsappDigits : `55${whatsappDigits}`;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-[#241208] selection:bg-[#C69255]/25 selection:text-[#2E1609]">
      <Navbar />

      <main className="flex-1">
        {/* Cabeçalho Editorial */}
        <section className="pt-8 pb-8 sm:pt-12 sm:pb-12 border-b border-[#2E1609]/[0.06] bg-gradient-to-b from-white via-[#FCF9F5] to-[#FAF7F2]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-5">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7A6353] hover:text-[#241208] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar ao cardápio</span>
            </Link>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] text-[11px] font-semibold">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Vitrine Real do Ateliê</span>
                </div>
                <h1 className="font-serif text-3xl sm:text-[42px] font-semibold text-[#241208] tracking-[-0.025em] leading-[1.1]">
                  Galeria de Doces & Bolos
                </h1>
                <p className="text-xs sm:text-sm text-[#6A5545] leading-relaxed">
                  Veja de perto os acabamentos, texturas, sabores gourmet, doces finos e bolos artesanais
                  preparados sob encomenda no nosso ateliê. Toque em qualquer foto para ampliar.
                </p>
              </div>

              <span className="text-xs font-medium text-[#8C7360] tabular-nums shrink-0">
                {filteredPhotos.length} foto{filteredPhotos.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* Filtros por categoria */}
            <div className="overflow-x-auto scrollbar-none pt-1 pb-0.5">
              <SlidingTabs
                idPrefix="gallery-cats"
                variant="espresso"
                value={activeCategory}
                onChange={setActiveCategory}
                options={[
                  { id: 'all' as const, label: `Todas (${allPhotos.length})` },
                  ...CATEGORY_ORDER.map((cat) => ({
                    id: cat,
                    count: allPhotos.filter((p) => p.category === cat).length,
                  }))
                    .filter((c) => c.count > 0)
                    .map((c) => ({
                      id: c.id,
                      label: `${GALLERY_CATEGORY_LABELS[c.id]} (${c.count})`,
                    })),
                ]}
              />
            </div>
          </div>
        </section>

        {/* Grade de Fotos */}
        <section className="py-8 sm:py-12">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            {filteredPhotos.length === 0 ? (
              <div className="p-12 rounded-[26px] apple-card text-center space-y-3">
                <Camera className="w-8 h-8 text-[#C69255] mx-auto" />
                <h2 className="font-serif text-lg font-semibold text-[#241208]">
                  Em breve novas fotos nesta categoria
                </h2>
                <p className="text-xs text-[#7A6353] max-w-md mx-auto">
                  Estamos atualizando nossa galeria com as produções mais recentes do ateliê.
                </p>
              </div>
            ) : (
              <div
                key={activeCategory}
                className="apple-panel-enter grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5"
              >
                {filteredPhotos.map((photo, idx) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className="group text-left apple-card apple-card-hover rounded-[20px] overflow-hidden flex flex-col cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#C69255]"
                  >
                    <div className="relative aspect-square w-full overflow-hidden bg-[#F4EEE6]">
                      <img
                        src={photo.imageUrl}
                        alt={photo.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-[1.06] transition-transform duration-500 ease-out"
                      />
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-white/90 backdrop-blur-md text-[#241208] ring-1 ring-black/[0.06] shadow-xs">
                        {GALLERY_CATEGORY_LABELS[photo.category]}
                      </span>
                    </div>

                    <div className="p-3 sm:p-3.5 space-y-0.5 flex-1 flex flex-col justify-between">
                      <h3 className="font-serif text-[13px] sm:text-sm font-semibold text-[#241208] group-hover:text-[#8A5A2B] transition-colors line-clamp-2 leading-snug">
                        {photo.title}
                      </h3>
                      {photo.description && (
                        <p className="text-[11px] text-[#7A6353] line-clamp-1 pt-0.5">
                          {photo.description}
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Lightbox em Tela Cheia com transição fluida */}
      <AnimatePresence>
        {activeLightboxPhoto && lightboxIndex !== null && (
          <motion.div
            key="gallery-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#120804]/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
            onClick={() => setLightboxIndex(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={APPLE_SPRING}
              className="relative w-full max-w-4xl bg-white rounded-[26px] overflow-hidden shadow-2xl grid grid-cols-1 md:grid-cols-12 max-h-[92vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Fechar */}
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                aria-label="Fechar visualização"
                className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Foto Ampliada com troca suave de profundidade */}
              <div className="relative md:col-span-7 bg-[#1A0D06] flex items-center justify-center min-h-[280px] sm:min-h-[380px] max-h-[55vh] md:max-h-[82vh] overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.img
                    key={activeLightboxPhoto.id}
                    src={activeLightboxPhoto.imageUrl}
                    alt={activeLightboxPhoto.title}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 1.03 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="w-full h-full object-contain max-h-[55vh] md:max-h-[82vh]"
                  />
                </AnimatePresence>

                {filteredPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxIndex(
                          (lightboxIndex - 1 + filteredPhotos.length) % filteredPhotos.length
                        )
                      }
                      aria-label="Foto anterior"
                      className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/85 hover:bg-white text-[#241208] flex items-center justify-center shadow-lg cursor-pointer active:scale-95 transition-transform"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLightboxIndex((lightboxIndex + 1) % filteredPhotos.length)}
                      aria-label="Próxima foto"
                      className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/85 hover:bg-white text-[#241208] flex items-center justify-center shadow-lg cursor-pointer active:scale-95 transition-transform"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <span className="absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-black/55 text-white text-[11px] font-semibold tabular-nums">
                      {lightboxIndex + 1} / {filteredPhotos.length}
                    </span>
                  </>
                )}
              </div>

              {/* Detalhes e Ação */}
              <div className="md:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-5 overflow-y-auto bg-white">
                <div className="space-y-3">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] text-[11px] font-semibold">
                    {GALLERY_CATEGORY_LABELS[activeLightboxPhoto.category]}
                  </span>
                  <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#241208] leading-snug">
                    {activeLightboxPhoto.title}
                  </h2>
                  {activeLightboxPhoto.description && (
                    <p className="text-xs sm:text-sm text-[#6A5545] leading-relaxed">
                      {activeLightboxPhoto.description}
                    </p>
                  )}
                </div>

                <div className="space-y-2.5 pt-3 border-t border-[#2E1609]/[0.07]">
                  <button
                    type="button"
                    onClick={() => handleOrderFromPhoto(activeLightboxPhoto)}
                    className="w-full py-3 px-4 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 shadow-[0_4px_14px_rgba(36,18,8,0.2)] cursor-pointer"
                  >
                    <SlidersHorizontal className="w-4 h-4 text-[#DDA96D]" />
                    <span>Montar encomenda parecida</span>
                  </button>

                  <a
                    href={`https://wa.me/${fullWaNumber}?text=${encodeURIComponent(
                      `Olá! Vi "${activeLightboxPhoto.title}" na galeria do site e gostaria de fazer um orçamento!`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Perguntar no WhatsApp</span>
                  </a>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <Footer />
      <CartDrawer />
      <CustomOrderModal />
    </div>
  );
}
