'use client';

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { APPLE_SPRING } from '@/components/ui/MotionPrimitives';

export type AppleSelectOption = {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
};

export type AppleSelectProps = {
  value: string;
  onChange: (value: string) => void;
  options: readonly AppleSelectOption[];
  placeholder?: string;
  className?: string;
  menuClassName?: string;
  size?: 'xs' | 'sm' | 'md';
  searchable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
};

type MenuCoords = {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
  maxHeight: number;
};

export default function AppleSelect({
  value,
  onChange,
  options,
  placeholder = 'Selecione...',
  className = '',
  menuClassName = '',
  size = 'md',
  searchable,
  disabled = false,
  ariaLabel,
}: AppleSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [mounted, setMounted] = useState(false);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  const showSearch = searchable ?? options.length >= 9;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.hint && opt.hint.toLowerCase().includes(q))
    );
  }, [options, query]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 10;

    const minMenuW = Math.max(rect.width, 190);
    const width = Math.min(minMenuW, viewportW - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, viewportW - width - margin));

    const spaceBelow = viewportH - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const preferredMax = 280;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      120,
      Math.min(preferredMax, (openUpward ? spaceAbove : spaceBelow) - 8)
    );
    const top = openUpward ? rect.top - 6 : rect.bottom + 6;

    setCoords({ top, left, width, openUpward, maxHeight });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, filteredOptions.length]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }

    if (showSearch) {
      const id = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 30);
      return () => window.clearTimeout(id);
    }
  }, [open, showSearch]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleViewportChange = () => {
      updatePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open]);

  const sizeClass =
    size === 'xs'
      ? 'px-2.5 py-1 text-[11px] rounded-full'
      : size === 'sm'
      ? 'px-3 py-1.5 text-xs rounded-xl'
      : 'px-3.5 py-2.5 text-xs rounded-xl';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center justify-between gap-2 text-left bg-white border transition-all duration-150 select-none ${
          disabled
            ? 'opacity-55 cursor-not-allowed border-[#2E1609]/[0.08] bg-[#F7F3ED]'
            : open
            ? 'border-[#241208] ring-2 ring-[#C69255]/25 cursor-pointer'
            : 'border-[#2E1609]/[0.12] hover:border-[#C69255]/75 cursor-pointer'
        } ${sizeClass} ${className}`}
      >
        <span
          className={`truncate ${
            selectedOption ? 'text-[#241208] font-medium' : 'text-[#9A8472] font-normal'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#8E7765] shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#241208]' : ''
          }`}
        />
      </button>

      {mounted &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={menuRef}
                id={listId}
                role="listbox"
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: coords.openUpward ? 6 : -6,
                }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.97,
                  y: coords.openUpward ? 4 : -4,
                }}
                transition={APPLE_SPRING}
                style={{
                  position: 'fixed',
                  left: coords.left,
                  width: coords.width,
                  ...(coords.openUpward
                    ? { bottom: window.innerHeight - coords.top }
                    : { top: coords.top }),
                  transformOrigin: coords.openUpward ? 'bottom center' : 'top center',
                  zIndex: 140,
                }}
                className={`rounded-2xl bg-white/98 backdrop-blur-xl border border-[#2E1609]/[0.1] shadow-[0_18px_44px_-12px_rgba(36,18,8,0.26),0_2px_8px_rgba(36,18,8,0.06)] overflow-hidden flex flex-col ${menuClassName}`}
              >
                {showSearch && (
                  <div className="p-2 border-b border-[#2E1609]/[0.07] bg-[#FAF7F2]/80">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Filtrar opções..."
                        className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-white border border-[#2E1609]/[0.1] text-xs text-[#241208] placeholder:text-[#A38E7C] focus:outline-hidden focus:border-[#C69255]"
                      />
                    </div>
                  </div>
                )}

                <div
                  style={{ maxHeight: coords.maxHeight }}
                  className="overflow-y-auto p-1.5 space-y-0.5"
                >
                  {filteredOptions.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-[#8E7765]">
                      Nenhuma opção encontrada.
                    </div>
                  ) : (
                    filteredOptions.map((opt) => {
                      const isSelected = opt.value === value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onClick={() => {
                            if (opt.disabled) return;
                            onChange(opt.value);
                            setOpen(false);
                          }}
                          className={`w-full px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2.5 text-xs transition-colors ${
                            opt.disabled
                              ? 'opacity-45 cursor-not-allowed text-[#9A8472]'
                              : isSelected
                              ? 'bg-[#FAF2E6] text-[#241208] font-semibold cursor-pointer'
                              : 'text-[#4F3B2C] hover:bg-[#FAF7F2] hover:text-[#241208] cursor-pointer'
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="block truncate leading-snug">{opt.label}</span>
                            {opt.hint && (
                              <span className="block text-[10.5px] text-[#8E7765] truncate mt-0.5">
                                {opt.hint}
                              </span>
                            )}
                          </div>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[#9B6B36] shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
