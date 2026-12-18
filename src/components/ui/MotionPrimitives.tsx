'use client';

import React, { useEffect, useId, useState } from 'react';
import { AnimatePresence, motion, useSpring } from 'motion/react';
import { formatCurrency } from '@/lib/utils';

export const APPLE_SPRING = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 34,
  mass: 0.85,
};

export const SOFT_SPRING = {
  type: 'spring' as const,
  stiffness: 320,
  damping: 28,
};

/* ============================================================================
 * 1. SLIDING TABS — Pílula ativa que desliza suavemente com física de mola
 * ============================================================================ */
export type SlidingTabOption<T extends string> = {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
};

export function SlidingTabs<T extends string>({
  options,
  value,
  onChange,
  variant = 'espresso',
  size = 'md',
  fullWidth = false,
  className = '',
  idPrefix,
}: {
  options: readonly SlidingTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  variant?: 'espresso' | 'light';
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
  idPrefix?: string;
}) {
  const autoId = useId();
  const layoutId = `sliding-pill-${idPrefix || autoId}`;

  const trackBg =
    variant === 'espresso'
      ? 'bg-[#EFE8DF]/90 border border-[#2E1609]/[0.06]'
      : 'bg-[#F3EDE4] border border-[#2E1609]/[0.05]';

  const padClass = size === 'sm' ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs';

  return (
    <div
      className={`inline-flex items-center gap-0.5 p-1 rounded-full ${trackBg} ${
        fullWidth ? 'w-full sm:w-fit' : ''
      } ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        const Icon = opt.icon;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`relative ${fullWidth ? 'flex-1 sm:flex-none' : ''} ${padClass} rounded-full font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors duration-200 select-none ${
              active
                ? variant === 'espresso'
                  ? 'text-white'
                  : 'text-[#241208]'
                : 'text-[#6A5545] hover:text-[#241208]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={APPLE_SPRING}
                className={`absolute inset-0 rounded-full ${
                  variant === 'espresso'
                    ? 'bg-[#241208] shadow-[0_2px_8px_rgba(36,18,8,0.22)]'
                    : 'bg-white shadow-[0_1px_4px_rgba(46,22,9,0.1)]'
                }`}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon && (
                <Icon
                  className={`w-3.5 h-3.5 transition-colors duration-200 ${
                    active
                      ? variant === 'espresso'
                        ? 'text-[#DDA96D]'
                        : 'text-[#9B6B36]'
                      : 'text-[#8E7765]'
                  }`}
                />
              )}
              <span>{opt.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * 2. ROLLING CURRENCY / NUMBER — Números que rolam suavemente sem trocar seco
 * ============================================================================ */
export function RollingCurrency({
  value,
  className = '',
}: {
  value: number;
  className?: string;
}) {
  const safeVal = Number.isFinite(value) ? value : 0;
  const spring = useSpring(safeVal, { stiffness: 150, damping: 24, mass: 0.7 });
  const [display, setDisplay] = useState(safeVal);

  useEffect(() => {
    spring.set(safeVal);
  }, [safeVal, spring]);

  useEffect(() => {
    const unsub = spring.on('change', (latest) => {
      setDisplay(Math.abs(latest - safeVal) < 0.01 ? safeVal : latest);
    });
    return unsub;
  }, [spring, safeVal]);

  return <span className={`tabular-nums ${className}`}>{formatCurrency(display)}</span>;
}

export function RollingNumber({
  value,
  decimals = 0,
  suffix = '',
  className = '',
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}) {
  const safeVal = Number.isFinite(value) ? value : 0;
  const spring = useSpring(safeVal, { stiffness: 160, damping: 24, mass: 0.7 });
  const [display, setDisplay] = useState(safeVal);

  useEffect(() => {
    spring.set(safeVal);
  }, [safeVal, spring]);

  useEffect(() => {
    const unsub = spring.on('change', (latest) => {
      setDisplay(Math.abs(latest - safeVal) < 0.05 ? safeVal : latest);
    });
    return unsub;
  }, [spring, safeVal]);

  return (
    <span className={`tabular-nums ${className}`}>
      {decimals > 0 ? display.toFixed(decimals) : Math.round(display)}
      {suffix}
    </span>
  );
}

/* ============================================================================
 * 3. ANIMATED CHECKMARK — Círculo fecha e o certinho se desenha suavemente
 * ============================================================================ */
export function AnimatedCheckmark({
  size = 18,
  className = 'text-[#DDA96D]',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <motion.circle
        cx="12"
        cy="12"
        r="9.5"
        stroke="currentColor"
        strokeWidth="2"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      />
      <motion.path
        d="M8 12.4l2.7 2.7 5.6-6.2"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.28, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

/* ============================================================================
 * 4. ELASTIC SWITCH — Botão de ligar estilo iOS que estica ao clicar
 * ============================================================================ */
export function ElasticSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}) {
  const [pressing, setPressing] = useState(false);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      onPointerDown={() => setPressing(true)}
      onPointerUp={() => setPressing(false)}
      onPointerLeave={() => setPressing(false)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 cursor-pointer ${
        checked ? 'bg-[#241208]' : 'bg-[#DDD2C5]'
      }`}
    >
      <motion.span
        layout
        transition={APPLE_SPRING}
        animate={{
          width: pressing ? 24 : 20,
          x: checked ? (pressing ? 16 : 20) : 0,
        }}
        className={`h-5 rounded-full shadow-[0_1px_4px_rgba(36,18,8,0.28)] ${
          checked ? 'bg-[#DDA96D]' : 'bg-white'
        }`}
      />
    </button>
  );
}

/* ============================================================================
 * 5. SPRING PERCENT SLIDER — Barra com balão de progresso que acompanha o dedo
 * ============================================================================ */
export function SpringPercentSlider({
  label,
  value,
  min = 0,
  max = 70,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="font-semibold text-[#241208]">{label}</label>
        <motion.span
          animate={{ scale: dragging ? 1.08 : 1 }}
          transition={APPLE_SPRING}
          className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums transition-colors ${
            dragging ? 'bg-[#241208] text-[#DDA96D]' : 'text-[#9B6B36]'
          }`}
        >
          {value}%
        </motion.span>
      </div>

      <div className="relative h-6 flex items-center">
        {/* Trilha base */}
        <div className="w-full h-1.5 rounded-full bg-[#E8DDD0] overflow-hidden">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-[#241208] to-[#C69255]"
            animate={{ width: `${pct}%` }}
            transition={{ type: 'spring', stiffness: 520, damping: 38 }}
          />
        </div>

        {/* Balão flutuante que acompanha o polegar durante o arraste */}
        <AnimatePresence>
          {dragging && (
            <motion.div
              initial={{ opacity: 0, y: 4, scale: 0.85 }}
              animate={{ opacity: 1, y: -22, scale: 1 }}
              exit={{ opacity: 0, y: 2, scale: 0.85 }}
              transition={APPLE_SPRING}
              style={{ left: `${pct}%` }}
              className="pointer-events-none absolute -translate-x-1/2 px-2 py-0.5 rounded-lg bg-[#241208] text-[#DDA96D] text-[10px] font-bold tabular-nums shadow-md"
            >
              {value}%
            </motion.div>
          )}
        </AnimatePresence>

        {/* Thumb visual suave */}
        <motion.div
          animate={{
            left: `${pct}%`,
            scale: dragging ? 1.22 : 1,
          }}
          transition={{ type: 'spring', stiffness: 520, damping: 36 }}
          className="pointer-events-none absolute -translate-x-1/2 w-4 h-4 rounded-full bg-white border-2 border-[#241208] shadow-[0_1px_5px_rgba(36,18,8,0.25)]"
        />

        {/* Input range transparente acessível por cima */}
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onBlur={() => setDragging(false)}
          onChange={(e) => onChange(parseInt(e.target.value, 10) || 0)}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
}

/* ============================================================================
 * 6. ANIMATED COLLAPSE — Abre e fecha altura suavemente (sem pular seco!)
 * ============================================================================ */
export function AnimatedCollapse({
  open,
  children,
  className = '',
}: {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className={`overflow-hidden ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
