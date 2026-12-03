'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { RefreshCw, AlertTriangle, Lock } from 'lucide-react';

declare global {
  interface Window {
    MercadoPago?: new (publicKey: string, options?: { locale?: string }) => {
      bricks: () => {
        create: (
          brick: string,
          containerId: string,
          settings: Record<string, unknown>
        ) => Promise<{ unmount: () => void }>;
      };
    };
  }
}

export type MercadoPagoCardSubmitData = {
  token: string;
  payment_method_id: string;
  payment_type_id?: string;
  issuer_id?: string | number;
  installments: number;
  transaction_amount: number;
  payer?: {
    email?: string;
    identification?: {
      type?: string;
      number?: string;
    };
  };
};

type Props = {
  publicKey: string;
  amount: number;
  payerEmail: string;
  onCardSubmit: (data: MercadoPagoCardSubmitData) => Promise<void>;
};

let mpScriptPromise: Promise<void> | null = null;

function loadMercadoPagoSdk(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.MercadoPago) return Promise.resolve();
  if (mpScriptPromise) return mpScriptPromise;

  mpScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://sdk.mercadopago.com/js/v2"]'
    );
    if (existing) {
      if (window.MercadoPago) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => {
        mpScriptPromise = null;
        reject(new Error('Falha ao carregar SDK do Mercado Pago.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://sdk.mercadopago.com/js/v2';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      mpScriptPromise = null;
      reject(new Error('Não foi possível carregar o SDK do Mercado Pago.'));
    };
    document.body.appendChild(script);
  });

  return mpScriptPromise;
}

export default function MercadoPagoCardBrick({
  publicKey,
  amount,
  payerEmail,
  onCardSubmit,
}: Props) {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const containerId = `mp-card-brick-${reactId}`;

  const controllerRef = useRef<{ unmount: () => void } | null>(null);
  const onSubmitRef = useRef(onCardSubmit);
  onSubmitRef.current = onCardSubmit;

  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrySeed, setRetrySeed] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setIsReady(false);
    setLoadError(null);

    const mountBrick = async () => {
      try {
        await loadMercadoPagoSdk();
        if (cancelled) return;
        if (!window.MercadoPago) {
          throw new Error('SDK do Mercado Pago indisponível.');
        }

        // Aguarda um frame para o container estar com dimensões reais no DOM
        await new Promise((r) => setTimeout(r, 80));
        if (cancelled) return;

        if (controllerRef.current) {
          try {
            controllerRef.current.unmount();
          } catch {}
          controllerRef.current = null;
        }

        const containerEl = document.getElementById(containerId);
        if (!containerEl) return;
        containerEl.innerHTML = '';

        const mp = new window.MercadoPago(publicKey, { locale: 'pt-BR' });
        const bricksBuilder = mp.bricks();

        const controller = await bricksBuilder.create('cardPayment', containerId, {
          initialization: {
            amount: Math.max(0.5, Math.round(amount * 100) / 100),
            payer: {
              email: payerEmail || '',
            },
          },
          customization: {
            visual: {
              style: {
                theme: 'default',
                customVariables: {
                  baseColor: '#2E1609',
                  borderRadiusMedium: '12px',
                  borderRadiusLarge: '14px',
                },
              },
              hideFormTitle: true,
            },
            paymentMethods: {
              minInstallments: 1,
              maxInstallments: 6,
            },
          },
          callbacks: {
            onReady: () => {
              if (!cancelled) setIsReady(true);
            },
            onSubmit: async (cardFormData: MercadoPagoCardSubmitData) => {
              await onSubmitRef.current(cardFormData);
            },
            onError: (error: any) => {
              console.warn('[MP Brick] Evento de erro:', error);
              if (cancelled) return;
              // Ignora erros não críticos (ex: validação de campo vazio ou aviso visual)
              if (error?.type === 'non_critical') return;
              const detail = error?.cause || error?.message || '';
              setLoadError(
                detail
                  ? `Não foi possível carregar o formulário de cartão (${detail}).`
                  : 'Não foi possível carregar o formulário de cartão. Tente recarregar.'
              );
            },
          },
        });

        if (cancelled) {
          try {
            controller.unmount();
          } catch {}
        } else {
          controllerRef.current = controller;
        }
      } catch (err: any) {
        if (!cancelled) {
          setLoadError(err?.message || 'Erro ao carregar formulário de cartão.');
        }
      }
    };

    mountBrick();

    return () => {
      cancelled = true;
      if (controllerRef.current) {
        try {
          controllerRef.current.unmount();
        } catch {}
        controllerRef.current = null;
      }
    };
  }, [containerId, publicKey, amount, payerEmail, retrySeed]);

  if (loadError) {
    return (
      <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-2.5">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{loadError}</span>
        </div>
        <button
          type="button"
          onClick={() => setRetrySeed((s) => s + 1)}
          className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-800 font-semibold text-[11px] hover:bg-rose-100 cursor-pointer"
        >
          Tentar carregar novamente
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 relative">
      {!isReady && (
        <div className="p-6 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] flex flex-col items-center justify-center gap-2 text-xs text-[#7A5A43]">
          <RefreshCw className="w-5 h-5 animate-spin text-[#2E1609]" />
          <span>Carregando pagamento seguro...</span>
        </div>
      )}

      {/* Mantém o container sempre com largura/altura real para os Secure Fields do Mercado Pago inicializarem */}
      <div id={containerId} className="min-h-[260px] w-full" />

      <div className="flex items-center justify-center gap-1.5 text-[10px] text-[#7A5A43] pt-1">
        <Lock className="w-3 h-3 text-emerald-700" />
        <span>Ambiente criptografado pelo Mercado Pago (PCI-DSS)</span>
      </div>
    </div>
  );
}
