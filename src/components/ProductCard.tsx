'use client';

import React, { useState } from 'react';
import { Product } from '@/types';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { Plus, Check, SlidersHorizontal } from 'lucide-react';

export default function ProductCard({ product }: { product: Product }) {
  const { addToCart, openCustomizer } = useStore();
  const [justAdded, setJustAdded] = useState(false);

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
      className="group h-full apple-card apple-card-hover rounded-[22px] overflow-hidden flex flex-row sm:flex-col justify-between cursor-pointer active:scale-[0.99]"
    >
      {/* Imagem: compacta à esquerda no celular, destaque limpo no desktop */}
      <div className="relative w-24 sm:w-full sm:aspect-4/3 shrink-0 overflow-hidden bg-[#F4EEE6]">
        <img
          src={product.imageUrl}
          alt={product.name}
          className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500 ease-out"
          loading="lazy"
        />

        {product.highlightBadge && (
          <span className="hidden sm:inline-flex items-center absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/90 backdrop-blur-md text-[#241208] ring-1 ring-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.08)]">
            {product.highlightBadge}
          </span>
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
                <Check className="w-3.5 h-3.5" />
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
