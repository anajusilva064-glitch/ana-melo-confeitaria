'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Product } from '@/types';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { getProductImages } from '@/lib/image-upload';
import { Plus, SlidersHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import { AnimatedCheckmark } from '@/components/ui/MotionPrimitives';

export default function ProductCard({ product }: { product: Product }) {
  const { addToCart, openCustomizer } = useStore();
  const [justAdded, setJustAdded] = useState(false);

  const images = useMemo(
    () => getProductImages(product),
    [product.imageUrl, product.imageUrls]
  );
  const hasCarousel = images.length > 1;

  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  // Garante índice válido caso o número de fotos diminua em tempo real
  useEffect(() => {
    if (activeIndex >= images.length) {
      setActiveIndex(0);
    }
  }, [images.length, activeIndex]);

  // Roleta automática suave com pequeno delay escalonado por produto (vitrine natural)
  useEffect(() => {
    if (!hasCarousel || isPaused) return;

    let hash = 0;
    for (let i = 0; i < product.id.length; i++) {
      hash = (hash * 31 + product.id.charCodeAt(i)) % 1500;
    }

    let intervalId: ReturnType<typeof setInterval> | null = null;
    const startTimer = setTimeout(() => {
      intervalId = setInterval(() => {
        setActiveIndex((prev) => (prev + 1) % images.length);
      }, 3800);
    }, 600 + hash);

    return () => {
      clearTimeout(startTimer);
      if (intervalId) clearInterval(intervalId);
    };
  }, [hasCarousel, isPaused, images.length, product.id]);

  const handlePrevImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  const handleNextImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIndex((prev) => (prev + 1) % images.length);
  };

  const handleAdd = () => {
    if (product.isCustomOrder) {
      openCustomizer(product);
    } else {
      addToCart({
        productId: product.id,
        productName: product.name,
        quantity: 1,
        unitPrice: product.price,
        totalPrice: product.price,
      });
      setJustAdded(true);
      setTimeout(() => setJustAdded(false), 1200);
    }
  };

  return (
    <div
      onClick={handleAdd}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="group h-full apple-card apple-card-hover rounded-[22px] overflow-hidden flex flex-row sm:flex-col justify-between cursor-pointer active:scale-[0.99]"
    >
      {/* Vitrine de Imagens (Carrossel suave quando há 2+ fotos) */}
      <div className="relative w-28 sm:w-full sm:aspect-4/3 shrink-0 overflow-hidden bg-[#F4EEE6]">
        {images.map((src, idx) => {
          const isCurrent = idx === activeIndex;
          return (
            <img
              key={`${product.id}-img-${idx}`}
              src={src}
              alt={images.length > 1 ? `${product.name} — foto ${idx + 1}` : product.name}
              className={`absolute inset-0 w-full h-full object-cover transition-all duration-700 ease-out ${
                isCurrent
                  ? 'opacity-100 scale-100 group-hover:scale-[1.04] z-[1]'
                  : 'opacity-0 scale-[1.03] z-0 pointer-events-none'
              }`}
              loading={idx === 0 ? 'lazy' : 'eager'}
            />
          );
        })}

        {/* Gradiente sutil na base quando há indicadores */}
        {hasCarousel && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/45 via-black/10 to-transparent z-[2]"
          />
        )}

        {product.highlightBadge && (
          <span className="hidden sm:inline-flex items-center absolute top-3 left-3 z-[3] px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/90 backdrop-blur-md text-[#241208] ring-1 ring-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.08)]">
            {product.highlightBadge}
          </span>
        )}

        {/* Contador discreto no canto superior direito (desktop) */}
        {hasCarousel && (
          <span className="hidden sm:inline-flex items-center absolute top-3 right-3 z-[3] px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums bg-black/45 backdrop-blur-md text-white/95">
            {activeIndex + 1}/{images.length}
          </span>
        )}

        {/* Setas discretas no hover (desktop) */}
        {hasCarousel && (
          <>
            <button
              type="button"
              onClick={handlePrevImage}
              aria-label="Foto anterior"
              className="hidden sm:flex items-center justify-center absolute left-2.5 top-1/2 -translate-y-1/2 z-[3] w-7 h-7 rounded-full bg-white/85 hover:bg-white text-[#241208] shadow-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNextImage}
              aria-label="Próxima foto"
              className="hidden sm:flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 z-[3] w-7 h-7 rounded-full bg-white/85 hover:bg-white text-[#241208] shadow-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {/* Indicadores elegantes (bolinhas estilo vitrine) */}
        {hasCarousel && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-2 inset-x-0 z-[3] flex items-center justify-center gap-1 px-2"
          >
            {images.slice(0, 7).map((_, idx) => {
              const isCurrent = idx === activeIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Ver foto ${idx + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex(idx);
                  }}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    isCurrent ? 'w-4 bg-white shadow-xs' : 'w-1.5 bg-white/55 hover:bg-white/85'
                  }`}
                />
              );
            })}
            {images.length > 7 && (
              <span className="text-[9px] font-semibold text-white/90 ml-0.5">
                +{images.length - 7}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Conteúdo */}
      <div className="p-3.5 sm:p-5 flex-1 flex flex-col justify-between gap-3 min-w-0">
        <div className="space-y-1">
          {product.highlightBadge && (
            <span className="sm:hidden inline-block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#A87236]">
              {product.highlightBadge}
            </span>
          )}
          <h3 className="font-serif text-[15px] sm:text-[17px] font-semibold text-[#241208] group-hover:text-[#8A5A2B] transition-colors line-clamp-2 leading-snug tracking-[-0.01em]">
            {product.name}
          </h3>
          <p className="text-xs text-[#725E4F] line-clamp-2 leading-relaxed">
            {product.description}
          </p>
        </div>

        {/* Preço + Ação */}
        <div className="pt-2.5 sm:pt-3.5 border-t border-[#2E1609]/[0.06] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10px] font-medium text-[#96806D] block leading-none truncate">
              {product.isCustomOrder ? 'A partir de' : 'Pronta entrega'}
            </span>
            <span className="text-sm sm:text-[16px] font-semibold text-[#241208] tabular-nums tracking-[-0.02em] block mt-1 whitespace-nowrap">
              {formatCurrency(product.price)}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleAdd();
            }}
            className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-full font-medium text-xs flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap cursor-pointer ${
              product.isCustomOrder
                ? 'bg-[#241208] hover:bg-[#3A1E0E] text-white shadow-[0_2px_8px_rgba(36,18,8,0.16)]'
                : justAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-[#FAF6F0] hover:bg-[#EFE6DA] text-[#241208] border border-[#2E1609]/[0.1]'
            }`}
          >
            {product.isCustomOrder ? (
              <>
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#DDA96D]" />
                <span>Montar</span>
              </>
            ) : justAdded ? (
              <>
                <AnimatedCheckmark size={15} className="text-white" />
                <span>Adicionado</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
