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
      className="group bg-white rounded-2xl overflow-hidden border border-stone-200/90 hover:border-[#C69255] transition-all flex flex-row sm:flex-col justify-between cursor-pointer active:scale-[0.99]"
    >
      {/* Imagem: compacta à esquerda no celular, topo em destaque no desktop */}
      <div className="relative w-28 sm:w-full sm:aspect-4/3 shrink-0 overflow-hidden bg-[#F7F2EC]">
        <img
          src={product.imageUrl}
          alt={product.name}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
          loading="lazy"
        />

        {product.highlightBadge && (
          <span className="hidden sm:inline-block absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-white/95 text-[#2E1609] shadow-2xs">
            {product.highlightBadge}
          </span>
        )}
      </div>

      {/* Conteúdo */}
      <div className="p-3.5 sm:p-5 flex-1 flex flex-col justify-between gap-3 min-w-0">
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-serif text-sm sm:text-base font-bold text-[#2E1609] group-hover:text-[#8A5A2B] transition-colors line-clamp-2 leading-snug">
              {product.name}
            </h3>
          </div>
          <p className="text-[11px] sm:text-xs text-stone-500 line-clamp-2 leading-relaxed">
            {product.description}
          </p>
        </div>

        {/* Preço + Ação */}
        <div className="pt-2.5 sm:pt-3.5 border-t border-stone-100 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10px] text-stone-400 block leading-none">
              {product.isCustomOrder ? 'A partir de' : 'Pronta entrega'}
            </span>
            <span className="text-sm sm:text-base font-bold text-[#2E1609] tabular-nums block mt-0.5">
              {formatCurrency(product.price)}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleAdd();
            }}
            className={`px-3 sm:px-4 py-2 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
              product.isCustomOrder
                ? 'bg-[#2E1609] hover:bg-[#4A2810] text-white'
                : justAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-[#FAF7F3] hover:bg-[#EFE4D8] text-[#2E1609] border border-[#D5BFA8]'
            }`}
          >
            {product.isCustomOrder ? (
              <>
                <SlidersHorizontal className="w-3.5 h-3.5" />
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
