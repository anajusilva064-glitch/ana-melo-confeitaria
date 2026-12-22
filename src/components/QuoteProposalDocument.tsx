'use client';

import React from 'react';
import { PublicQuoteData, SpecialWrapperOption } from '@/types';
import {
  DEFAULT_SPECIAL_WRAPPER_FEE_PER_HUNDRED,
  DEFAULT_SPECIAL_WRAPPERS_TERMS,
  calculateSpecialWrapperFee,
  formatDateBR,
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
  onSelectSpecialWrapper?: (option: SpecialWrapperOption) => void;
};

export default function QuoteProposalDocument({
  quote,
  store,
  compact = false,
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
  const canCustomerSelectWrapper = Boolean(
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
      className={`quote-print-sheet bg-white text-[#241208] rounded-[28px] border border-[#2E1609]/[0.09] shadow-[0_24px_60px_-28px_rgba(36,18,8,0.22)] overflow-hidden ${
        compact ? 'text-[12px]' : 'text-[13px]'
      }`}
    >
      {/* CABEÇALHO EDITORIAL */}
      <header className="relative bg-[#241208] text-white px-6 sm:px-10 py-7 sm:py-9 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#C69255]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-20 w-64 h-64 rounded-full bg-[#DDA96D]/10 blur-3xl"
        />

        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-full overflow-hidden ring-2 ring-[#DDA96D]/60 bg-[#FAF7F2] shrink-0 shadow-[0_8px_20px_rgba(0,0,0,0.3)]">
              <img
                src="/logo.png"
                alt={store.storeName}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#DDA96D] block">
                Proposta de Encomenda
              </span>
              <h1 className="font-serif text-xl sm:text-2xl font-semibold text-white tracking-[-0.015em] leading-tight mt-0.5">
                {store.storeName}
              </h1>
              {store.tagline && (
                <p className="text-[11px] text-[#E6D3BF]/80 mt-0.5 leading-snug max-w-md">
                  {store.tagline}
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right shrink-0 space-y-1.5 border-t sm:border-t-0 border-white/10 pt-4 sm:pt-0">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#F4D5A9] tabular-nums">
              <FileText className="w-3 h-3" />
              <span>{quote.quoteNumber}</span>
            </div>
            <div className="text-[11px] text-[#D8C4B2] space-y-0.5 tabular-nums">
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
      <div className="px-6 sm:px-10 py-6 sm:py-8 space-y-7">
        {/* Aviso de status quando aprovado ou vencido */}
        {quote.status === 'approved' && (
          <div className="quote-avoid-break px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-900 flex items-center gap-2.5 text-xs font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Esta proposta foi <strong>aprovada</strong> e confirmada com o ateliê.
            </span>
          </div>
        )}
        {expired && quote.status !== 'approved' && (
          <div className="quote-avoid-break px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2.5 text-xs font-medium">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              O prazo desta proposta venceu em <strong>{formatDateBR(quote.validUntil)}</strong>. Fale
              conosco no WhatsApp para confirmar valores atualizados e disponibilidade da data.
            </span>
          </div>
        )}

        {/* APRESENTAÇÃO PERSONALIZADA + DADOS DO EVENTO */}
        <section className="quote-avoid-break space-y-4">
          <div className="space-y-1.5">
            <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-[#241208] tracking-[-0.02em] leading-tight">
              {quote.customerName || 'Cliente'}
            </h2>
            {quote.introMessage?.trim() && (
              <p className="text-xs sm:text-[13.5px] text-[#5E4A3B] leading-relaxed whitespace-pre-line">
                {quote.introMessage}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 pt-1">
            <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                <Heart className="w-3 h-3 text-[#C69255]" />
                Ocasião
              </span>
              <span className="text-xs sm:text-[13px] font-semibold text-[#241208] block mt-1 leading-snug">
                {quote.eventLabel?.trim() || 'Encomenda Especial'}
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                <Calendar className="w-3 h-3 text-[#C69255]" />
                Data do Evento
              </span>
              <span className="text-xs sm:text-[13px] font-semibold text-[#241208] tabular-nums block mt-1">
                {quote.eventDate ? formatDateBR(quote.eventDate) : 'A combinar'}
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#C69255]" />
                Horário
              </span>
              <span className="text-xs sm:text-[13px] font-semibold text-[#241208] tabular-nums block mt-1">
                {quote.eventTime || 'A combinar'}
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07]">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8E7765] flex items-center gap-1">
                {quote.guestCount ? (
                  <Users className="w-3 h-3 text-[#C69255]" />
                ) : (
                  <Truck className="w-3 h-3 text-[#C69255]" />
                )}
                {quote.guestCount ? 'Convidados' : 'Recebimento'}
              </span>
              <span className="text-xs sm:text-[13px] font-semibold text-[#241208] tabular-nums block mt-1">
                {quote.guestCount
                  ? `${quote.guestCount} pessoas`
                  : quote.deliveryType === 'delivery'
                  ? 'Entrega'
                  : 'Retirada no ateliê'}
              </span>
            </div>
          </div>
        </section>

        {/* ITENS DA PROPOSTA */}
        <section className="space-y-3">
          <div className="flex items-end justify-between border-b border-[#2E1609]/[0.08] pb-2">
            <h3 className="font-serif text-lg font-semibold text-[#241208]">
              Itens da Encomenda
            </h3>
            <span className="text-[11px] font-medium text-[#8E7765] tabular-nums">
              {quote.items.length} {quote.items.length === 1 ? 'item' : 'itens'}
            </span>
          </div>

          {displayItems.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#FAF7F2] border border-dashed border-[#D9C7B4] text-center text-xs text-[#8E7765]">
              Nenhum item adicionado ainda.
            </div>
          ) : (
            <div className="space-y-3">
              {displayItems.map((item, idx) => {
                const parsedFlavors = (item.customDetails?.selectedFlavors || []).map((raw) => {
                  const cleaned = raw.replace(/\s*\(R\$\s*[\d.,]+\s*\/\s*un\)\s*/gi, '').trim();
                  const m = cleaned.match(/^(\d+\s*x)\s+(.+)$/i);
                  return m ? { qty: m[1].replace(/\s+/g, ''), name: m[2].trim() } : { qty: '', name: cleaned };
                });

                return (
                  <div
                    key={item.id || idx}
                    className="quote-avoid-break relative p-4 sm:p-5 rounded-2xl bg-white border border-[#2E1609]/[0.08] overflow-hidden space-y-3"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-4 bottom-4 w-[3px] rounded-r-full bg-[#C69255]"
                    />

                    <div className="flex items-start justify-between gap-3 pl-1">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#241208] text-sm sm:text-[15px] leading-snug">
                          {item.title}
                        </div>
                        {item.description?.trim() && (
                          <p className="text-xs text-[#6A5545] leading-relaxed mt-0.5 whitespace-pre-line">
                            {item.description}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-semibold text-[#241208] text-sm sm:text-[15px] tabular-nums block">
                          {formatCurrency(item.totalPrice)}
                        </span>
                        {(item.kind === 'product' || item.kind === 'custom') && item.quantity > 1 && (
                          <span className="text-[10.5px] text-[#8E7765] tabular-nums block">
                            {item.quantity} {item.unitLabel} · {formatCurrency(item.unitPrice)}/{item.unitLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    {parsedFlavors.length > 0 && (
                      <div className="pt-2.5 border-t border-[#2E1609]/[0.06] pl-1 space-y-2">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9B6B36] block">
                          Sabores
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
                          {parsedFlavors.map((fl, fIdx) => (
                            <div key={fIdx} className="flex items-center gap-2 text-xs text-[#5E4A3B]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#C69255] shrink-0" />
                              {fl.qty && (
                                <span className="font-semibold text-[#241208] tabular-nums shrink-0">
                                  {fl.qty}
                                </span>
                              )}
                              <span className="truncate">{fl.name}</span>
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
                        <div className="pt-2 border-t border-[#2E1609]/[0.06] pl-1 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-[#6A5545]">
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
        <section className="quote-avoid-break rounded-[22px] bg-[#FAF7F2] border border-[#2E1609]/[0.08] p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5 text-xs text-[#6A5545] min-w-[210px]">
              <div className="flex items-center justify-between gap-6">
                <span>Subtotal</span>
                <span className="font-medium text-[#241208] tabular-nums">
                  {formatCurrency(visibleBreakdown.subtotal)}
                </span>
              </div>
              {visibleBreakdown.showSeparateSurcharge && visibleBreakdown.separateSurchargeAmount > 0 && (
                <div className="flex items-center justify-between gap-6">
                  <span>Produção especial</span>
                  <span className="font-medium text-[#241208] tabular-nums">
                    + {formatCurrency(visibleBreakdown.separateSurchargeAmount)}
                  </span>
                </div>
              )}
              {specialWrapperOption !== 'none' && specialWrapperAmount > 0 && (
                <div className="flex items-center justify-between gap-6">
                  <span>{getSpecialWrapperLabel(specialWrapperOption)}</span>
                  <span className="font-medium text-[#241208] tabular-nums shrink-0">
                    + {formatCurrency(specialWrapperAmount)}
                  </span>
                </div>
              )}
              {quote.discountAmount > 0 && (
                <div className="flex items-center justify-between gap-6 text-emerald-700">
                  <span>
                    Desconto
                    {quote.discountType === 'percent' ? ` (${quote.discountValue}%)` : ''}
                  </span>
                  <span className="font-semibold tabular-nums">
                    - {formatCurrency(quote.discountAmount)}
                  </span>
                </div>
              )}
              {quote.deliveryType === 'delivery' && (
                <div className="flex items-center justify-between gap-6">
                  <span>Entrega</span>
                  <span className="font-medium text-[#241208] tabular-nums">
                    {quote.deliveryFee > 0 ? formatCurrency(quote.deliveryFee) : 'Cortesia'}
                  </span>
                </div>
              )}
            </div>

            <div className="sm:text-right pt-3 sm:pt-0 border-t sm:border-t-0 border-[#2E1609]/[0.08]">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#9B6B36] block">
                Valor Total
              </span>
              <span className="font-serif text-3xl font-semibold text-[#241208] tabular-nums tracking-[-0.02em] block mt-0.5">
                {formatCurrency(quote.totalAmount)}
              </span>
            </div>
          </div>

          {/* Destaque do Sinal para Reserva + Saldo Restante */}
          {quote.enableHalfDeposit && quote.totalAmount > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#2E1609]/[0.08]">
              <div className="p-3.5 rounded-2xl bg-[#241208] text-white flex items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#DDA96D] block">
                    Sinal para Reserva ({quote.depositPercent}%)
                  </span>
                  <span className="text-[11px] text-white/75 block mt-0.5">
                    Na confirmação da data
                  </span>
                </div>
                <span className="text-lg font-bold text-white tabular-nums shrink-0">
                  {formatCurrency(quote.depositAmount)}
                </span>
              </div>

              <div className="p-3.5 rounded-2xl bg-white border border-[#2E1609]/[0.09] flex items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#8E7765] block">
                    Saldo Restante ({100 - quote.depositPercent}%)
                  </span>
                  <span className="text-[11px] text-[#6A5545] block mt-0.5">
                    Até a véspera da retirada
                  </span>
                </div>
                <span className="text-lg font-bold text-[#241208] tabular-nums shrink-0">
                  {formatCurrency(quote.remainingAmount)}
                </span>
              </div>
            </div>
          )}

          {/* Comparativo Pix vs Cartão */}
          {quote.showCardOption && quote.totalAmount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-[#6A5545]">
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
        <section className="space-y-3">
          <div className="border-b border-[#2E1609]/[0.08] pb-2">
            <h3 className="font-serif text-lg font-semibold text-[#241208]">
              Condições da Encomenda
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {quote.reservationTerms?.trim() && (
              <div className="quote-avoid-break p-4 rounded-2xl bg-[#FCF9F4] border border-[#2E1609]/[0.07] space-y-1.5">
                <h4 className="text-xs font-semibold text-[#241208] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#C69255]" />
                  <span>Sinal para Reserva</span>
                </h4>
                <p className="text-[11.5px] text-[#6A5545] leading-relaxed whitespace-pre-line">
                  {quote.reservationTerms}
                </p>
              </div>
            )}

            {quote.paymentTerms?.trim() && (
              <div className="quote-avoid-break p-4 rounded-2xl bg-[#FCF9F4] border border-[#2E1609]/[0.07] space-y-1.5">
                <h4 className="text-xs font-semibold text-[#241208] flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-[#C69255]" />
                  <span>Condições de Pagamento</span>
                </h4>
                <p className="text-[11.5px] text-[#6A5545] leading-relaxed whitespace-pre-line">
                  {quote.paymentTerms}
                </p>
              </div>
            )}

            {quote.pickupCareTerms?.trim() && (
              <div className="quote-avoid-break p-4 rounded-2xl bg-[#FCF9F4] border border-[#2E1609]/[0.07] space-y-1.5">
                <h4 className="text-xs font-semibold text-[#241208] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#C69255]" />
                  <span>Retirada e Cuidados</span>
                </h4>
                <p className="text-[11.5px] text-[#6A5545] leading-relaxed whitespace-pre-line">
                  {quote.pickupCareTerms}
                </p>
                {(quote.deliveryType === 'delivery' && quote.deliveryAddress?.trim()) || store.address?.trim() ? (
                  <p className="text-[11px] font-medium text-[#8A5A2B] pt-0.5">
                    Endereço: {locationDisplay}
                  </p>
                ) : null}
              </div>
            )}

            {quote.cancellationTerms?.trim() && (
              <div className="quote-avoid-break p-4 rounded-2xl bg-[#FCF9F4] border border-[#2E1609]/[0.07] space-y-1.5">
                <h4 className="text-xs font-semibold text-[#241208] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#C69255]" />
                  <span>Alterações e Cancelamentos</span>
                </h4>
                <p className="text-[11.5px] text-[#6A5545] leading-relaxed whitespace-pre-line">
                  {quote.cancellationTerms}
                </p>
              </div>
            )}

            <div className="quote-avoid-break sm:col-span-2 p-4 rounded-2xl bg-[#FCF9F4] border border-[#2E1609]/[0.07] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#241208] flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#C69255]" />
                  <span>Forminhas Especiais</span>
                </h4>
                {specialWrapperOption !== 'none' && specialWrapperAmount > 0 && (
                  <span className="text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full bg-[#FAF2E6] border border-[#E6C9A2] text-[#7A5124] tabular-nums">
                    Incluído: + {formatCurrency(specialWrapperAmount)}
                  </span>
                )}
              </div>

              <p className="text-[11.5px] text-[#6A5545] leading-relaxed whitespace-pre-line">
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
        <footer className="quote-avoid-break pt-5 border-t border-[#2E1609]/[0.08] space-y-4">
          {quote.footerNote?.trim() && (
            <p className="text-xs text-[#6A5545] leading-relaxed text-center max-w-2xl mx-auto whitespace-pre-line">
              {quote.footerNote}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11.5px] text-[#5E4A3B]">
            {store.whatsapp && (
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Phone className="w-3.5 h-3.5 text-[#C69255]" />
                <span>{store.whatsapp}</span>
              </span>
            )}
            {store.instagram && (
              <span className="inline-flex items-center gap-1.5">
                <InstagramIcon className="w-3.5 h-3.5 text-[#C69255]" />
                <span>{store.instagram}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#C69255]" />
              <span>{store.publicAddressText || 'Umuarama - PR'}</span>
            </span>
          </div>
        </footer>
      </div>
    </article>
  );
}
