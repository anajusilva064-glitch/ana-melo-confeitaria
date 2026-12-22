'use client';

import React from 'react';
import { PublicQuoteData, SpecialWrapperOption } from '@/types';
import {
  DEFAULT_PREMIUM_PACKAGE_TITLE,
  DEFAULT_SPECIAL_WRAPPER_FEE_PER_HUNDRED,
  DEFAULT_SPECIAL_WRAPPERS_TERMS,
  calculateSpecialWrapperFee,
  formatDateBR,
  formatPremiumPackageNote,
  getCustomerVisibleQuoteBreakdown,
  getSpecialWrapperLabel,
  isQuoteExpired,
} from '@/lib/quotes';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import { formatCurrency } from '@/lib/utils';
import {
  Calendar,
  Clock,
  CreditCard,
  MapPin,
  Phone,
  ShieldCheck,
  Truck,
  Users,
  CheckCircle2,
  AlertCircle,
  Heart,
  FileText,
  Package,
} from 'lucide-react';
import { InstagramIcon } from '@/components/InstagramIcon';

export type QuoteStoreBrand = {
  storeName: string;
  tagline?: string;
  whatsapp?: string;
  instagram?: string;
  instagramUrl?: string;
  publicAddressText?: string;
  address?: string;
};

type QuoteProposalDocumentProps = {
  quote: PublicQuoteData;
  store: QuoteStoreBrand;
  compact?: boolean;
  pdfMode?: boolean;
  logoSrc?: string;
  onSelectSpecialWrapper?: (option: SpecialWrapperOption) => void;
};

export default function QuoteProposalDocument({
  quote,
  store,
  compact = false,
  pdfMode = false,
  logoSrc = '/logo.png',
  onSelectSpecialWrapper,
}: QuoteProposalDocumentProps) {
  const expired = isQuoteExpired(quote);
  const createdDateStr = quote.createdAt ? quote.createdAt.slice(0, 10) : '';
  const visibleBreakdown = getCustomerVisibleQuoteBreakdown(quote);
  const displayItems = visibleBreakdown.items;
  const wrapperFeePerHundred =
    quote.specialWrapperFeePerHundred ?? DEFAULT_SPECIAL_WRAPPER_FEE_PER_HUNDRED;
  const specialWrapperOption: SpecialWrapperOption = quote.specialWrapperOption || 'none';
  const specialWrapperCalc = calculateSpecialWrapperFee(
    quote.items || [],
    specialWrapperOption,
    wrapperFeePerHundred
  );
  const specialWrapperPreviewFee = calculateSpecialWrapperFee(
    quote.items || [],
    'acetate',
    wrapperFeePerHundred
  );
  const specialWrapperAmount =
    typeof quote.specialWrapperAmount === 'number'
      ? quote.specialWrapperAmount
      : specialWrapperCalc.amount;
  const specialWrappersTermsText =
    quote.specialWrappersTerms?.trim() || DEFAULT_SPECIAL_WRAPPERS_TERMS;
  const shouldShowPremiumPackage = Boolean(
    quote.showPremiumPackageNote === true ||
      ((quote.surchargePercent || 0) > 0 && quote.showPremiumPackageNote !== false)
  );
  const premiumPackageTitleText =
    quote.premiumPackageTitle?.trim() || DEFAULT_PREMIUM_PACKAGE_TITLE;
  const premiumPackageNoteText = formatPremiumPackageNote(
    quote.premiumPackageNote,
    quote.surchargePercent
  );
  const canCustomerSelectWrapper = Boolean(
    !pdfMode &&
      onSelectSpecialWrapper &&
      specialWrapperPreviewFee.sweetUnits > 0 &&
      quote.status !== 'approved' &&
      quote.status !== 'declined' &&
      !expired
  );

  const cardTotal = quote.passCardFeeToCustomer
    ? calculateCardChargeWithFee(quote.totalAmount, quote.cardFeePercent || 4.99)
    : { netAmount: quote.totalAmount, feeAmount: 0, grossAmount: quote.totalAmount };

  const cardDeposit = quote.passCardFeeToCustomer
    ? calculateCardChargeWithFee(quote.depositAmount, quote.cardFeePercent || 4.99)
    : { netAmount: quote.depositAmount, feeAmount: 0, grossAmount: quote.depositAmount };

  const locationDisplay =
    quote.deliveryType === 'delivery'
      ? quote.deliveryAddress?.trim() || 'Entrega no local combinado'
      : store.address?.trim() || `Retirada no ateliê · ${store.publicAddressText || 'Umuarama - PR'}`;

  return (
    <article
      className={
        pdfMode
          ? 'quote-print-sheet w-[794px] bg-white text-[#241208] text-[12px] rounded-[24px] border border-[#2E1609]/[0.1] overflow-hidden'
          : `quote-print-sheet bg-white text-[#241208] rounded-[28px] border border-[#2E1609]/[0.09] shadow-[0_24px_60px_-28px_rgba(36,18,8,0.22)] overflow-hidden ${
              compact ? 'text-[12px]' : 'text-[13px]'
            }`
      }
    >
      {/* CABEÇALHO EDITORIAL */}
      <header
        className={`relative bg-[#241208] text-white overflow-hidden ${
          pdfMode ? 'px-7 py-4 rounded-t-[23px]' : 'px-6 sm:px-10 py-7 sm:py-9'
        }`}
        style={
          pdfMode
            ? {
                backgroundImage:
                  'radial-gradient(circle at 92% 10%, rgba(198,146,85,0.22), transparent 46%), radial-gradient(circle at 8% 95%, rgba(221,169,109,0.12), transparent 45%)',
              }
            : undefined
        }
      >
        {!pdfMode && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#C69255]/20 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-28 -left-20 w-64 h-64 rounded-full bg-[#DDA96D]/10 blur-3xl"
            />
          </>
        )}

        <div
          className={`relative flex justify-between gap-4 ${
            pdfMode ? 'flex-row items-center' : 'flex-col sm:flex-row sm:items-center sm:gap-5'
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`rounded-full overflow-hidden ring-2 ring-[#DDA96D]/60 bg-[#FAF7F2] shrink-0 shadow-[0_8px_20px_rgba(0,0,0,0.3)] ${
                pdfMode ? 'w-14 h-14' : 'w-16 h-16 sm:w-[70px] sm:h-[70px]'
              }`}
            >
              <img
                src={logoSrc}
                alt={store.storeName}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-[#DDA96D] block">
                Proposta de Encomenda
              </span>
              <h1
                className={`font-serif font-semibold text-white tracking-[-0.015em] leading-tight mt-0.5 ${
                  pdfMode ? 'text-[21px]' : 'text-xl sm:text-2xl'
                }`}
              >
                {store.storeName}
              </h1>
              {store.tagline && (
                <p
                  className={`text-[#E6D3BF]/80 mt-0.5 leading-snug max-w-md ${
                    pdfMode ? 'text-[10.5px]' : 'text-[11px]'
                  }`}
                >
                  {store.tagline}
                </p>
              )}
            </div>
          </div>

          <div
            className={`shrink-0 space-y-1 ${
              pdfMode
                ? 'text-right'
                : 'sm:text-right border-t sm:border-t-0 border-white/10 pt-4 sm:pt-0'
            }`}
          >
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] font-semibold text-[#F4D5A9] tabular-nums">
              <FileText className="w-3 h-3" />
              <span>{quote.quoteNumber}</span>
            </div>
            <div className="text-[10.5px] text-[#D8C4B2] space-y-0.5 tabular-nums">
              {createdDateStr && <div>Emitido em {formatDateBR(createdDateStr)}</div>}
              <div className={expired ? 'text-amber-300 font-semibold' : 'text-white/90 font-medium'}>
                {expired
                  ? `Validade encerrada em ${formatDateBR(quote.validUntil)}`
                  : `Válido até ${formatDateBR(quote.validUntil)}`}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* CORPO DA PROPOSTA */}
      <div className={pdfMode ? 'px-7 py-4 space-y-3.5' : 'px-6 sm:px-10 py-6 sm:py-8 space-y-7'}>
        {/* Aviso de status quando aprovado ou vencido */}
        {quote.status === 'approved' && (
          <div className="quote-avoid-break px-4 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-900 flex items-center gap-2.5 text-xs font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Esta proposta foi <strong>aprovada</strong> e confirmada com o ateliê.
            </span>
          </div>
        )}
        {expired && quote.status !== 'approved' && (
          <div className="quote-avoid-break px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2.5 text-xs font-medium">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              O prazo desta proposta venceu em <strong>{formatDateBR(quote.validUntil)}</strong>. Fale
              conosco no WhatsApp para confirmar valores atualizados e disponibilidade da data.
            </span>
          </div>
        )}

        {/* APRESENTAÇÃO PERSONALIZADA + DADOS DO EVENTO */}
        <section className={`quote-avoid-break ${pdfMode ? 'space-y-3' : 'space-y-4'}`}>
          <div className="space-y-1">
            <h2
              className={`font-serif font-semibold text-[#241208] tracking-[-0.02em] leading-tight ${
                pdfMode ? 'text-[21px]' : 'text-2xl sm:text-[26px]'
              }`}
            >
              {quote.customerName || 'Cliente'}
            </h2>
            {quote.introMessage?.trim() && (
              <p
                className={`text-[#5E4A3B] leading-relaxed whitespace-pre-line ${
                  pdfMode ? 'text-[11.5px]' : 'text-xs sm:text-[13.5px]'
                }`}
              >
                {quote.introMessage}
              </p>
            )}
          </div>

          <div
            className={
              pdfMode
                ? 'grid grid-cols-4 gap-2.5'
                : 'grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 pt-1'
            }
          >
            <div
              className={`rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] ${
                pdfMode ? 'p-2.5 rounded-xl' : 'p-3'
              }`}
            >
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                <Heart className="w-3 h-3 text-[#C69255]" />
                Ocasião
              </span>
              <span
                className={`font-semibold text-[#241208] block mt-0.5 leading-snug ${
                  pdfMode ? 'text-[11.5px]' : 'text-xs sm:text-[13px] mt-1'
                }`}
              >
                {quote.eventLabel?.trim() || 'Encomenda Especial'}
              </span>
            </div>

            <div
              className={`rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] ${
                pdfMode ? 'p-2.5 rounded-xl' : 'p-3'
              }`}
            >
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                <Calendar className="w-3 h-3 text-[#C69255]" />
                Data do Evento
              </span>
              <span
                className={`font-semibold text-[#241208] tabular-nums block mt-0.5 ${
                  pdfMode ? 'text-[11.5px]' : 'text-xs sm:text-[13px] mt-1'
                }`}
              >
                {quote.eventDate ? formatDateBR(quote.eventDate) : 'A combinar'}
              </span>
            </div>

            <div
              className={`rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] ${
                pdfMode ? 'p-2.5 rounded-xl' : 'p-3'
              }`}
            >
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#C69255]" />
                Horário
              </span>
              <span
                className={`font-semibold text-[#241208] tabular-nums block mt-0.5 ${
                  pdfMode ? 'text-[11.5px]' : 'text-xs sm:text-[13px] mt-1'
                }`}
              >
                {quote.eventTime || 'A combinar'}
              </span>
            </div>

            <div
              className={`rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] ${
                pdfMode ? 'p-2.5 rounded-xl' : 'p-3'
              }`}
            >
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                {quote.guestCount ? (
                  <Users className="w-3 h-3 text-[#C69255]" />
                ) : (
                  <Truck className="w-3 h-3 text-[#C69255]" />
                )}
                {quote.guestCount ? 'Convidados' : 'Recebimento'}
              </span>
              <span
                className={`font-semibold text-[#241208] tabular-nums block mt-0.5 ${
                  pdfMode ? 'text-[11.5px]' : 'text-xs sm:text-[13px] mt-1'
                }`}
              >
                {quote.guestCount
                  ? `${quote.guestCount} pessoas`
                  : quote.deliveryType === 'delivery'
                  ? 'Entrega'
                  : 'Retirada no ateliê'}
              </span>
            </div>
          </div>
        </section>

        {/* DESTAQUE PACOTE PREMIUM — EVENTOS ESPECIAIS (quando houver acréscimo especial/casamento) */}
        {shouldShowPremiumPackage && (
          <section
            className={`quote-avoid-break relative bg-[#FAF4EB] border border-[#E5CFAF] overflow-hidden ${
              pdfMode ? 'px-4 py-2.5 rounded-xl space-y-1' : 'p-4 sm:p-5 rounded-2xl space-y-1.5'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute left-0 w-[3px] rounded-r-full bg-[#C69255] ${
                pdfMode ? 'top-2 bottom-2' : 'top-3.5 bottom-3.5'
              }`}
            />
            <div className="pl-1.5 space-y-1">
              <div
                className={`font-semibold uppercase tracking-[0.12em] text-[#8A5A2B] ${
                  pdfMode ? 'text-[9.5px]' : 'text-[10.5px]'
                }`}
              >
                {premiumPackageTitleText}
              </div>
              <p
                className={`text-[#5E4A3B] whitespace-pre-line ${
                  pdfMode ? 'text-[10.5px] leading-[1.42]' : 'text-xs leading-relaxed'
                }`}
              >
                {premiumPackageNoteText}
              </p>
            </div>
          </section>
        )}

        {/* ITENS DA PROPOSTA */}
        <section className={pdfMode ? 'space-y-2' : 'space-y-3'}>
          <div className={`flex items-end justify-between border-b border-[#2E1609]/[0.08] ${pdfMode ? 'pb-1.5' : 'pb-2'}`}>
            <h3 className={`font-serif font-semibold text-[#241208] whitespace-nowrap ${pdfMode ? 'text-[15px]' : 'text-lg'}`}>
              Itens da Encomenda
            </h3>
            <span className="text-[10.5px] font-medium text-[#8E7765] tabular-nums whitespace-nowrap">
              {quote.items.length} {quote.items.length === 1 ? 'item' : 'itens'}
            </span>
          </div>

          {displayItems.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#FAF7F2] border border-dashed border-[#D9C7B4] text-center text-xs text-[#8E7765]">
              Nenhum item adicionado ainda.
            </div>
          ) : (
            <div className={pdfMode ? 'space-y-2' : 'space-y-3'}>
              {displayItems.map((item, idx) => {
                const parsedFlavors = (item.customDetails?.selectedFlavors || []).map((raw) => {
                  const cleaned = raw.replace(/\s*\(R\$\s*[\d.,]+\s*\/\s*un\)\s*/gi, '').trim();
                  const m = cleaned.match(/^(\d+\s*x)\s+(.+)$/i);
                  return m ? { qty: m[1].replace(/\s+/g, ''), name: m[2].trim() } : { qty: '', name: cleaned };
                });

                return (
                  <div
                    key={item.id || idx}
                    className={`quote-avoid-break relative bg-white border border-[#2E1609]/[0.08] overflow-hidden ${
                      pdfMode
                        ? 'px-4 py-3 rounded-xl space-y-2'
                        : 'p-4 sm:p-5 rounded-2xl space-y-3'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 w-[3px] rounded-r-full bg-[#C69255] ${
                        pdfMode ? 'top-2.5 bottom-2.5' : 'top-4 bottom-4'
                      }`}
                    />

                    <div className="flex items-start justify-between gap-3 pl-1">
                      <div className="min-w-0">
                        <div
                          className={`font-semibold text-[#241208] leading-snug ${
                            pdfMode ? 'text-[13px]' : 'text-sm sm:text-[15px]'
                          }`}
                        >
                          {item.title}
                        </div>
                        {item.description?.trim() && (
                          <p
                            className={`text-[#6A5545] leading-relaxed mt-0.5 whitespace-pre-line ${
                              pdfMode ? 'text-[11px]' : 'text-xs'
                            }`}
                          >
                            {item.description}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-semibold text-[#241208] tabular-nums block ${
                            pdfMode ? 'text-[13px]' : 'text-sm sm:text-[15px]'
                          }`}
                        >
                          {formatCurrency(item.totalPrice)}
                        </span>
                        {(item.kind === 'product' || item.kind === 'custom') && item.quantity > 1 && (
                          <span className="text-[10px] text-[#8E7765] tabular-nums block">
                            {item.quantity} {item.unitLabel} · {formatCurrency(item.unitPrice)}/{item.unitLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    {parsedFlavors.length > 0 && (
                      <div
                        className={`border-t border-[#2E1609]/[0.06] pl-1 ${
                          pdfMode ? 'pt-2 space-y-1.5' : 'pt-2.5 space-y-2'
                        }`}
                      >
                        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#9B6B36] block">
                          Sabores
                        </span>
                        <div
                          className={
                            pdfMode
                              ? 'grid grid-cols-2 gap-x-6 gap-y-1'
                              : 'grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5'
                          }
                        >
                          {parsedFlavors.map((fl, fIdx) => (
                            <div
                              key={fIdx}
                              className={`flex items-center gap-1.5 text-[#5E4A3B] ${
                                pdfMode ? 'text-[11px] leading-[1.35]' : 'text-xs gap-2'
                              }`}
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-[#C69255] shrink-0" />
                              {fl.qty && (
                                <span className="font-semibold text-[#241208] tabular-nums shrink-0 whitespace-nowrap">
                                  {fl.qty}
                                </span>
                              )}
                              <span className={pdfMode ? '' : 'truncate'}>{fl.name}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {((item.kind === 'sweets') ||
                      (item.customDetails &&
                        (item.customDetails.wrapperType ||
                          item.customDetails.size ||
                          item.customDetails.dough ||
                          item.customDetails.fillings?.length ||
                          item.customDetails.topping ||
                          item.customDetails.extras?.length ||
                          item.customDetails.cakeMessage))) && (
                        <div
                          className={`border-t border-[#2E1609]/[0.06] pl-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[#6A5545] ${
                            pdfMode ? 'pt-1.5 text-[10.5px]' : 'pt-2 text-[11.5px] gap-y-1'
                          }`}
                        >
                          {item.customDetails?.size && (
                            <span>
                              <strong className="text-[#241208]">Tamanho:</strong> {item.customDetails.size}
                            </span>
                          )}
                          {item.customDetails?.dough && (
                            <span>
                              <strong className="text-[#241208]">Massa:</strong> {item.customDetails.dough}
                            </span>
                          )}
                          {item.customDetails?.fillings?.length ? (
                            <span>
                              <strong className="text-[#241208]">Recheios:</strong>{' '}
                              {item.customDetails.fillings.join(' + ')}
                            </span>
                          ) : null}
                          {item.customDetails?.topping && (
                            <span>
                              <strong className="text-[#241208]">Cobertura:</strong>{' '}
                              {item.customDetails.topping}
                            </span>
                          )}
                          {item.customDetails?.extras?.length ? (
                            <span>
                              <strong className="text-[#241208]">Adicionais:</strong>{' '}
                              {item.customDetails.extras.join(', ')}
                            </span>
                          ) : null}
                          {item.customDetails?.cakeMessage && (
                            <span>
                              <strong className="text-[#241208]">Tema / Frase:</strong> &ldquo;
                              {item.customDetails.cakeMessage}&rdquo;
                            </span>
                          )}
                          {item.kind === 'sweets' ? (
                            <span>
                              <strong className="text-[#241208]">Forminhas:</strong>{' '}
                              {getSpecialWrapperLabel(specialWrapperOption)}
                            </span>
                          ) : item.customDetails?.wrapperType ? (
                            <span>
                              <strong className="text-[#241208]">Forminhas:</strong>{' '}
                              {item.customDetails.wrapperType}
                            </span>
                          ) : null}
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* RESUMO FINANCEIRO & CONDIÇÕES DE PAGAMENTO */}
        <section
          className={`quote-avoid-break bg-[#FAF7F2] border border-[#2E1609]/[0.08] ${
            pdfMode ? 'rounded-2xl p-4 space-y-3' : 'rounded-[22px] p-5 sm:p-6 space-y-4'
          }`}
        >
          <div
            className={`flex justify-between gap-4 ${
              pdfMode ? 'flex-row items-end' : 'flex-col sm:flex-row sm:items-end'
            }`}
          >
            <div className={`space-y-1 text-[#6A5545] min-w-[240px] ${pdfMode ? 'text-[11px]' : 'text-xs space-y-1.5'}`}>
              <div className="flex items-center justify-between gap-6">
                <span className="whitespace-nowrap">Subtotal</span>
                <span className="font-medium text-[#241208] tabular-nums whitespace-nowrap">
                  {formatCurrency(visibleBreakdown.subtotal)}
                </span>
              </div>
              {visibleBreakdown.showSeparateSurcharge && visibleBreakdown.separateSurchargeAmount > 0 && (
                <div className="flex items-center justify-between gap-6">
                  <span className="whitespace-nowrap">Produção especial</span>
                  <span className="font-medium text-[#241208] tabular-nums whitespace-nowrap">
                    + {formatCurrency(visibleBreakdown.separateSurchargeAmount)}
                  </span>
                </div>
              )}
              {specialWrapperOption !== 'none' && specialWrapperAmount > 0 && (
                <div className="flex items-center justify-between gap-6">
                  <span>{getSpecialWrapperLabel(specialWrapperOption)}</span>
                  <span className="font-medium text-[#241208] tabular-nums shrink-0 whitespace-nowrap">
                    + {formatCurrency(specialWrapperAmount)}
                  </span>
                </div>
              )}
              {quote.discountAmount > 0 && (
                <div className="flex items-center justify-between gap-6 text-emerald-700">
                  <span className="whitespace-nowrap">
                    Desconto
                    {quote.discountType === 'percent' ? ` (${quote.discountValue}%)` : ''}
                  </span>
                  <span className="font-semibold tabular-nums whitespace-nowrap">
                    - {formatCurrency(quote.discountAmount)}
                  </span>
                </div>
              )}
              {quote.deliveryType === 'delivery' && (
                <div className="flex items-center justify-between gap-6">
                  <span className="whitespace-nowrap">Entrega</span>
                  <span className="font-medium text-[#241208] tabular-nums whitespace-nowrap">
                    {quote.deliveryFee > 0 ? formatCurrency(quote.deliveryFee) : 'Cortesia'}
                  </span>
                </div>
              )}
            </div>

            <div
              className={
                pdfMode
                  ? 'text-right shrink-0'
                  : 'sm:text-right pt-3 sm:pt-0 border-t sm:border-t-0 border-[#2E1609]/[0.08]'
              }
            >
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9B6B36] block whitespace-nowrap">
                Valor Total
              </span>
              <span
                className={`font-serif font-semibold text-[#241208] tabular-nums tracking-[-0.02em] block leading-none mt-1 whitespace-nowrap ${
                  pdfMode ? 'text-[26px]' : 'text-3xl mt-0.5'
                }`}
              >
                {formatCurrency(quote.totalAmount)}
              </span>
            </div>
          </div>

          {/* Destaque do Sinal para Reserva + Saldo Restante */}
          {quote.enableHalfDeposit && quote.totalAmount > 0 && (
            <div
              className={`grid border-t border-[#2E1609]/[0.08] ${
                pdfMode ? 'grid-cols-2 gap-2.5 pt-2.5' : 'grid-cols-1 sm:grid-cols-2 gap-3 pt-3'
              }`}
            >
              <div
                className={`bg-[#241208] text-white flex items-center justify-between gap-3 ${
                  pdfMode ? 'px-3.5 py-2.5 rounded-xl' : 'p-3.5 rounded-2xl'
                }`}
              >
                <div className="min-w-0">
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#DDA96D] block whitespace-nowrap">
                    Sinal para Reserva ({quote.depositPercent}%)
                  </span>
                  <span className={`text-white/75 block mt-0.5 whitespace-nowrap ${pdfMode ? 'text-[10px]' : 'text-[11px]'}`}>
                    Na confirmação da data
                  </span>
                </div>
                <span className={`font-bold text-white tabular-nums shrink-0 whitespace-nowrap ${pdfMode ? 'text-base' : 'text-lg'}`}>
                  {formatCurrency(quote.depositAmount)}
                </span>
              </div>

              <div
                className={`bg-white border border-[#2E1609]/[0.09] flex items-center justify-between gap-3 ${
                  pdfMode ? 'px-3.5 py-2.5 rounded-xl' : 'p-3.5 rounded-2xl'
                }`}
              >
                <div className="min-w-0">
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] block whitespace-nowrap">
                    Saldo Restante ({100 - quote.depositPercent}%)
                  </span>
                  <span className={`text-[#6A5545] block mt-0.5 whitespace-nowrap ${pdfMode ? 'text-[10px]' : 'text-[11px]'}`}>
                    Até a véspera da retirada
                  </span>
                </div>
                <span className={`font-bold text-[#241208] tabular-nums shrink-0 whitespace-nowrap ${pdfMode ? 'text-base' : 'text-lg'}`}>
                  {formatCurrency(quote.remainingAmount)}
                </span>
              </div>
            </div>
          )}

          {/* Comparativo Pix vs Cartão */}
          {quote.showCardOption && quote.totalAmount > 0 && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 text-[#6A5545] ${
                pdfMode ? 'pt-1 text-[10px]' : 'pt-2 text-[11px]'
              }`}
            >
              <div className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>
                  <strong className="text-[#241208]">Pix (sem taxa):</strong>{' '}
                  {quote.enableHalfDeposit
                    ? `Sinal ${formatCurrency(quote.depositAmount)} · Total ${formatCurrency(
                        quote.totalAmount
                      )}`
                    : formatCurrency(quote.totalAmount)}
                </span>
              </div>

              <div className="inline-flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-[#9B6B36] shrink-0" />
                <span>
                  <strong className="text-[#241208]">Cartão de crédito:</strong>{' '}
                  {quote.enableHalfDeposit
                    ? `Sinal ${formatCurrency(cardDeposit.grossAmount)} · Total ${formatCurrency(
                        cardTotal.grossAmount
                      )}`
                    : formatCurrency(cardTotal.grossAmount)}
                  {quote.passCardFeeToCustomer && cardTotal.feeAmount > 0
                    ? ` (taxa ${(quote.cardFeePercent || 4.99)
                        .toFixed(2)
                        .replace('.', ',')}%)`
                    : ''}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* CONDIÇÕES DA ENCOMENDA */}
        <section className={pdfMode ? 'space-y-2' : 'space-y-3'}>
          <div className={`border-b border-[#2E1609]/[0.08] ${pdfMode ? 'pb-1.5' : 'pb-2'}`}>
            <h3 className={`font-serif font-semibold text-[#241208] ${pdfMode ? 'text-[15px]' : 'text-lg'}`}>
              Condições da Encomenda
            </h3>
          </div>

          <div className={pdfMode ? 'grid grid-cols-2 gap-2.5' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
            {quote.reservationTerms?.trim() && (
              <div
                className={`quote-avoid-break bg-[#FCF9F4] border border-[#2E1609]/[0.07] ${
                  pdfMode ? 'p-3 rounded-xl space-y-1.5' : 'p-4 rounded-2xl space-y-1.5'
                }`}
              >
                <h4 className={`font-semibold text-[#241208] flex items-center gap-1.5 whitespace-nowrap ${pdfMode ? 'text-[11px]' : 'text-xs'}`}>
                  <Calendar className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                  <span>Sinal para Reserva</span>
                </h4>
                <p
                  className={`text-[#6A5545] whitespace-pre-line ${
                    pdfMode ? 'text-[10.2px] leading-[1.4]' : 'text-[11.5px] leading-relaxed'
                  }`}
                >
                  {quote.reservationTerms}
                </p>
              </div>
            )}

            {quote.paymentTerms?.trim() && (
              <div
                className={`quote-avoid-break bg-[#FCF9F4] border border-[#2E1609]/[0.07] ${
                  pdfMode ? 'p-3 rounded-xl space-y-1.5' : 'p-4 rounded-2xl space-y-1.5'
                }`}
              >
                <h4 className={`font-semibold text-[#241208] flex items-center gap-1.5 whitespace-nowrap ${pdfMode ? 'text-[11px]' : 'text-xs'}`}>
                  <CreditCard className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                  <span>Condições de Pagamento</span>
                </h4>
                <p
                  className={`text-[#6A5545] whitespace-pre-line ${
                    pdfMode ? 'text-[10.2px] leading-[1.4]' : 'text-[11.5px] leading-relaxed'
                  }`}
                >
                  {quote.paymentTerms}
                </p>
              </div>
            )}

            {quote.pickupCareTerms?.trim() && (
              <div
                className={`quote-avoid-break bg-[#FCF9F4] border border-[#2E1609]/[0.07] ${
                  pdfMode ? 'p-3 rounded-xl space-y-1.5' : 'p-4 rounded-2xl space-y-1.5'
                }`}
              >
                <h4 className={`font-semibold text-[#241208] flex items-center gap-1.5 whitespace-nowrap ${pdfMode ? 'text-[11px]' : 'text-xs'}`}>
                  <MapPin className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                  <span>Retirada e Cuidados</span>
                </h4>
                <p
                  className={`text-[#6A5545] whitespace-pre-line ${
                    pdfMode ? 'text-[10.2px] leading-[1.4]' : 'text-[11.5px] leading-relaxed'
                  }`}
                >
                  {quote.pickupCareTerms}
                </p>
                {(quote.deliveryType === 'delivery' && quote.deliveryAddress?.trim()) || store.address?.trim() ? (
                  <p className={`font-medium text-[#8A5A2B] pt-0.5 ${pdfMode ? 'text-[10px]' : 'text-[11px]'}`}>
                    Endereço: {locationDisplay}
                  </p>
                ) : null}
              </div>
            )}

            {quote.cancellationTerms?.trim() && (
              <div
                className={`quote-avoid-break bg-[#FCF9F4] border border-[#2E1609]/[0.07] ${
                  pdfMode ? 'p-3 rounded-xl space-y-1.5' : 'p-4 rounded-2xl space-y-1.5'
                }`}
              >
                <h4 className={`font-semibold text-[#241208] flex items-center gap-1.5 whitespace-nowrap ${pdfMode ? 'text-[11px]' : 'text-xs'}`}>
                  <ShieldCheck className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                  <span>Alterações e Cancelamentos</span>
                </h4>
                <p
                  className={`text-[#6A5545] whitespace-pre-line ${
                    pdfMode ? 'text-[10.2px] leading-[1.4]' : 'text-[11.5px] leading-relaxed'
                  }`}
                >
                  {quote.cancellationTerms}
                </p>
              </div>
            )}

            <div
              className={`quote-avoid-break bg-[#FCF9F4] border border-[#2E1609]/[0.07] ${
                pdfMode
                  ? 'col-span-2 px-3 py-2.5 rounded-xl space-y-1.5'
                  : 'sm:col-span-2 p-4 rounded-2xl space-y-2.5'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className={`font-semibold text-[#241208] flex items-center gap-1.5 whitespace-nowrap ${pdfMode ? 'text-[11px]' : 'text-xs'}`}>
                  <Package className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                  <span>Forminhas Especiais</span>
                </h4>
                {specialWrapperOption !== 'none' && specialWrapperAmount > 0 && (
                  <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#E6C9A2] text-[#7A5124] tabular-nums">
                    Incluído: + {formatCurrency(specialWrapperAmount)}
                  </span>
                )}
              </div>

              <p
                className={`text-[#6A5545] whitespace-pre-line ${
                  pdfMode ? 'text-[10.2px] leading-snug' : 'text-[11.5px] leading-relaxed'
                }`}
              >
                {specialWrappersTermsText}
              </p>

              {canCustomerSelectWrapper && onSelectSpecialWrapper && (
                <div className="no-print pt-2 border-t border-[#2E1609]/[0.07] space-y-2">
                  <span className="text-[11px] font-medium text-[#5E4A3B] block">
                    Deseja incluir forminhas especiais neste orçamento? ({specialWrapperPreviewFee.sweetUnits} doces ·{' '}
                    {formatCurrency(wrapperFeePerHundred)} por cento):
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'none', label: 'Tradicional (inclusa)', extra: 0 },
                        {
                          id: 'acetate',
                          label: 'Acetato (forneço as forminhas)',
                          extra: specialWrapperPreviewFee.amount,
                        },
                        {
                          id: 'floral',
                          label: 'Florais / Pétalas (forneço as forminhas)',
                          extra: specialWrapperPreviewFee.amount,
                        },
                      ] as const
                    ).map((opt) => {
                      const active = specialWrapperOption === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onSelectSpecialWrapper(opt.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-[#241208] text-white border-[#241208] shadow-2xs'
                              : 'bg-white text-[#5E4A3B] border-[#2E1609]/[0.12] hover:border-[#C69255]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {opt.extra > 0 && (
                            <span
                              className={`tabular-nums ${
                                active ? 'text-[#DDA96D]' : 'text-[#8A5A2B]'
                              }`}
                            >
                              +{formatCurrency(opt.extra)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* MENSAGEM FINAL & CONTATOS */}
        <footer
          className={`quote-avoid-break border-t border-[#2E1609]/[0.08] ${
            pdfMode ? 'pt-3 space-y-2' : 'pt-5 space-y-4'
          }`}
        >
          {quote.footerNote?.trim() && (
            <p
              className={`text-[#6A5545] leading-relaxed text-center max-w-2xl mx-auto whitespace-pre-line ${
                pdfMode ? 'text-[10.5px]' : 'text-xs'
              }`}
            >
              {quote.footerNote}
            </p>
          )}

          <div
            className={`flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[#5E4A3B] ${
              pdfMode ? 'text-[10px]' : 'text-[11.5px] gap-y-2'
            }`}
          >
            {store.whatsapp && (
              <span className="inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                <Phone className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                <span>{store.whatsapp}</span>
              </span>
            )}
            {store.instagram && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <InstagramIcon className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                <span>{store.instagram}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
              <span>{store.publicAddressText || 'Umuarama - PR'}</span>
            </span>
          </div>
        </footer>
      </div>
    </article>
  );
}
