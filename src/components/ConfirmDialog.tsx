'use client';

import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Trash2, X } from 'lucide-react';
import { APPLE_SPRING } from '@/components/ui/MotionPrimitives';

export type ConfirmDialogVariant = 'danger' | 'primary' | 'warning';

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description?: string;
  variant?: ConfirmDialogVariant;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
};

export default function ConfirmDialog({
  open,
  title,
  description,
  variant = 'danger',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  const iconBoxStyle =
    variant === 'danger'
      ? 'bg-rose-50 border-rose-200 text-rose-700'
      : variant === 'warning'
      ? 'bg-[#FAF2E6] border-[#EED9BD] text-[#9B6B36]'
      : 'bg-[#241208] border-[#241208] text-[#DDA96D]';

  const confirmBtnStyle =
    variant === 'danger'
      ? 'bg-rose-700 hover:bg-rose-800 text-white shadow-[0_6px_16px_-4px_rgba(190,18,60,0.38)]'
      : 'bg-[#241208] hover:bg-[#3A1E0E] text-white shadow-[0_6px_16px_-4px_rgba(36,18,8,0.35)]';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="confirm-dialog-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#140A05]/50 backdrop-blur-md"
          onClick={onCancel}
        >
          <motion.div
            key="confirm-dialog-panel"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={APPLE_SPRING}
            className="w-full max-w-md bg-[#FFFDFA] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_72px_rgba(20,10,5,0.36)] border border-[#2E1609]/[0.09] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${iconBoxStyle}`}
                  >
                    {variant === 'danger' ? (
                      <Trash2 className="w-4 h-4" />
                    ) : variant === 'warning' ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-[15px] font-semibold text-[#241208] tracking-[-0.015em] leading-snug">
                      {title}
                    </h3>
                    {description && (
                      <p className="text-xs text-[#6E5949] leading-relaxed">{description}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCancel}
                  className="w-7 h-7 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#6A5545] cursor-pointer shrink-0"
                  aria-label="Fechar"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {children && <div className="space-y-2.5 text-xs">{children}</div>}

              <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="apple-pill-btn px-4 py-2.5 text-xs font-medium text-center cursor-pointer"
                >
                  {cancelLabel}
                </button>
                <button
                  type="button"
                  onClick={onConfirm}
                  className={`px-5 py-2.5 rounded-full text-xs font-semibold text-center transition-all cursor-pointer ${confirmBtnStyle}`}
                >
                  {confirmLabel}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
