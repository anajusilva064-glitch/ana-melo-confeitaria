'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import QuoteProposalDocument, { QuoteStoreBrand } from '@/components/QuoteProposalDocument';
import { PublicQuoteData, Quote, SpecialWrapperOption } from '@/types';
import {
  applyQuoteSpecialWrapperSelection,
  formatDateBR,
  getSpecialWrapperLabel,
  sanitizeQuoteForPublic,
} from '@/lib/quotes';
import { downloadQuotePdf } from '@/lib/quote-pdf';
import { formatCurrency } from '@/lib/utils';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';

export default function PublicQuotePage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === 'string' ? params.token : '';

  const [loading, setLoading] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<PublicQuoteData | null>(null);
  const [selectedWrapperOption, setSelectedWrapperOption] = useState<SpecialWrapperOption>('none');
  const [store, setStore] = useState<QuoteStoreBrand>({
    storeName: 'Ana Melo Confeitaria',
    tagline: 'Doces finos, gourmet e bolos artesanais sob encomenda',
    whatsapp: '(44) 99973-9472',
    instagram: '@anameloconfeitaria',
    publicAddressText: 'Umuarama - PR',
  });

  useEffect(() => {
    if (!token) {
      setError('Link de orçamento inválido.');
      setLoading(false);
      return;
    }

    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/orcamentos/${encodeURIComponent(token)}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (!active) return;

        if (res.ok && data?.success && data?.quote) {
          const loaded = data.quote as PublicQuoteData;
          setQuote(loaded);
          setSelectedWrapperOption(loaded.specialWrapperOption || 'none');
          if (data.store) {
            setStore(data.store as QuoteStoreBrand);
          }
          setLoading(false);
          return;
        }
      } catch {
        // segue para fallback local em ambiente de pré-visualização no mesmo aparelho
      }

      // Fallback local apenas se o admin acabou de gerar no mesmo navegador antes da nuvem sincronizar
      try {
        const raw = localStorage.getItem('ana_melo_quotes_v1');
        if (raw) {
          const list = JSON.parse(raw) as Quote[];
          const localFound = Array.isArray(list)
            ? list.find((q) => q?.publicToken === token)
            : undefined;
          if (localFound && active) {
            const sanitized = sanitizeQuoteForPublic(localFound);
            setQuote(sanitized);
            setSelectedWrapperOption(sanitized.specialWrapperOption || 'none');
            const rawSettings =
              localStorage.getItem('ana_melo_settings_v7') ||
              localStorage.getItem('ana_melo_settings_v6') ||
              localStorage.getItem('ana_melo_settings');
            if (rawSettings) {
              const parsedSettings = JSON.parse(rawSettings);
              setStore({
                storeName: parsedSettings.storeName || 'Ana Melo Confeitaria',
                tagline: parsedSettings.tagline,
                whatsapp: parsedSettings.whatsapp,
                instagram: parsedSettings.instagram,
                instagramUrl: parsedSettings.instagramUrl,
                publicAddressText: parsedSettings.publicAddressText || 'Umuarama - PR',
                address: parsedSettings.showExactAddressPublicly
                  ? parsedSettings.address
                  : undefined,
              });
            }
            setLoading(false);
            return;
          }
        }
      } catch {}

      if (active) {
        setError('Este orçamento não foi encontrado ou o link expirou.');
        setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [token]);

  const effectiveQuote = useMemo(
    () => (quote ? applyQuoteSpecialWrapperSelection(quote, selectedWrapperOption) : null),
    [quote, selectedWrapperOption]
  );

  const handleDownloadPdf = async () => {
    if (!effectiveQuote || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      await downloadQuotePdf(effectiveQuote, store);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const rawDigits = (store.whatsapp || '44999739472').replace(/\D/g, '');
  const fullWa = rawDigits.startsWith('55') ? rawDigits : `55${rawDigits}`;

  const wrapperApprovalNote =
    effectiveQuote &&
    effectiveQuote.specialWrapperOption &&
    effectiveQuote.specialWrapperOption !== 'none' &&
    (effectiveQuote.specialWrapperAmount || 0) > 0
      ? ` — com ${getSpecialWrapperLabel(effectiveQuote.specialWrapperOption).toLowerCase()} (+${formatCurrency(
          effectiveQuote.specialWrapperAmount || 0
        )})`
      : '';

  const approveMessage = effectiveQuote
    ? `Olá. Visualizei a Proposta de Encomenda *${effectiveQuote.quoteNumber}* (${formatCurrency(
        effectiveQuote.totalAmount
      )}${
        effectiveQuote.eventDate ? ` · ${formatDateBR(effectiveQuote.eventDate)}` : ''
      }${wrapperApprovalNote}) e gostaria de confirmar a reserva da data.`
    : 'Olá. Gostaria de falar sobre minha Proposta de Encomenda.';

  const questionMessage = effectiveQuote
    ? `Olá. Visualizei a Proposta de Encomenda *${effectiveQuote.quoteNumber}* e gostaria de esclarecer uma dúvida.`
    : 'Olá. Gostaria de esclarecer uma dúvida sobre a proposta.';

  return (
    <div className="min-h-screen bg-[#F6F1EA] text-[#241208] selection:bg-[#C69255]/25">
      {/* Barra superior limpa (oculta na impressão PDF) */}
      <div className="no-print sticky top-0 z-30 apple-glass border-b border-[#2E1609]/[0.07]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-[#6A5545] hover:text-[#241208] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="truncate">{store.storeName}</span>
          </Link>

          {quote && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDownloadPdf()}
                className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#FAF7F2] disabled:opacity-60 border border-[#2E1609]/[0.12] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {downloadingPdf ? (
                  <RefreshCw className="w-3.5 h-3.5 text-[#9B6B36] animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#9B6B36]" />
                )}
                <span>{downloadingPdf ? 'Gerando...' : 'Baixar PDF'}</span>
              </button>

              <a
                href={`https://wa.me/${fullWa}?text=${encodeURIComponent(approveMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-[0_2px_10px_rgba(36,18,8,0.2)] transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#DDA96D]" />
                <span className="hidden sm:inline">Aprovar no WhatsApp</span>
                <span className="sm:hidden">Aprovar</span>
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Conteúdo */}
      <main className="max-w-4xl mx-auto px-3 sm:px-6 py-6 sm:py-10 pb-28 sm:pb-14">
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-[#7A6353] text-xs">
            <RefreshCw className="w-5 h-5 animate-spin text-[#C69255]" />
            <span>Carregando sua proposta...</span>
          </div>
        ) : error || !quote ? (
          <div className="max-w-md mx-auto my-12 p-8 rounded-[26px] bg-white border border-[#2E1609]/[0.08] shadow-sm text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] flex items-center justify-center mx-auto">
              <FileText className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-serif text-xl font-semibold text-[#241208]">
                Proposta indisponível
              </h1>
              <p className="text-xs text-[#6A5545] leading-relaxed">
                {error || 'Não conseguimos localizar este orçamento.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
              <a
                href={`https://wa.me/${fullWa}?text=${encodeURIComponent(
                  'Olá! Tentei abrir um link de orçamento e gostaria de solicitar novamente.'
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-4 py-2.5 rounded-full bg-[#241208] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#DDA96D]" />
                <span>Falar no WhatsApp</span>
              </a>
              <Link
                href="/"
                className="w-full sm:w-auto px-4 py-2.5 rounded-full bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium"
              >
                Ir para o cardápio
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5 apple-page-enter">
            {effectiveQuote && (
              <QuoteProposalDocument
                quote={effectiveQuote}
                store={store}
                onSelectSpecialWrapper={setSelectedWrapperOption}
              />
            )}

            {/* Ações no rodapé para desktop */}
            <div className="no-print hidden sm:flex items-center justify-between gap-3 p-4 rounded-[22px] bg-white/90 border border-[#2E1609]/[0.08] shadow-xs">
              <div className="text-xs text-[#6A5545]">
                Deseja confirmar a reserva da data ou ajustar algum detalhe?
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`https://wa.me/${fullWa}?text=${encodeURIComponent(questionMessage)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#9B6B36]" />
                  <span>Tirar dúvida</span>
                </a>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadPdf()}
                  className="px-4 py-2.5 rounded-full bg-white hover:bg-[#FAF7F2] disabled:opacity-60 border border-[#2E1609]/[0.12] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {downloadingPdf ? (
                    <RefreshCw className="w-3.5 h-3.5 text-[#9B6B36] animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#9B6B36]" />
                  )}
                  <span>{downloadingPdf ? 'Gerando PDF...' : 'Baixar PDF'}</span>
                </button>
                <a
                  href={`https://wa.me/${fullWa}?text=${encodeURIComponent(approveMessage)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_6px_20px_-6px_rgba(36,18,8,0.45)]"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#DDA96D]" />
                  <span>Aprovar e Reservar Data</span>
                </a>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Barra fixa mobile para aprovação rápida */}
      {quote && (
        <div className="no-print fixed bottom-0 inset-x-0 z-30 p-3 apple-glass border-t border-[#2E1609]/[0.08] sm:hidden">
          <div className="flex items-center gap-2">
            <a
              href={`https://wa.me/${fullWa}?text=${encodeURIComponent(questionMessage)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-3 rounded-full bg-white border border-[#2E1609]/[0.12] text-[#241208] text-xs font-medium inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <MessageCircle className="w-4 h-4 text-[#9B6B36]" />
              <span>Dúvida</span>
            </a>
            <a
              href={`https://wa.me/${fullWa}?text=${encodeURIComponent(approveMessage)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 py-3 px-4 rounded-full bg-[#241208] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-[0_6px_20px_-6px_rgba(36,18,8,0.5)]"
            >
              <CheckCircle2 className="w-4 h-4 text-[#DDA96D]" />
              <span>Aprovar e Reservar no WhatsApp</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
