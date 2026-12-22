import React from 'react';
import { createRoot } from 'react-dom/client';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { PublicQuoteData } from '@/types';
import QuoteProposalDocument, { QuoteStoreBrand } from '@/components/QuoteProposalDocument';
import {
  DEFAULT_PREMIUM_PACKAGE_TITLE,
  DEFAULT_SPECIAL_WRAPPERS_TERMS,
  formatDateBR,
  formatPremiumPackageNote,
  getCustomerVisibleQuoteBreakdown,
  getSpecialWrapperLabel,
  isQuoteExpired,
} from '@/lib/quotes';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import { formatCurrency } from '@/lib/utils';

// Paleta Editorial Minimalista — Ana Melo Confeitaria (RGB)
const ESPRESSO: [number, number, number] = [36, 18, 8];
const ESPRESSO_MED: [number, number, number] = [68, 41, 26];
const GOLD: [number, number, number] = [198, 146, 85];
const GOLD_DARK: [number, number, number] = [152, 105, 52];
const GOLD_SOFT: [number, number, number] = [226, 186, 134];
const CREAM_BG: [number, number, number] = [251, 248, 244];
const CREAM_CARD: [number, number, number] = [247, 241, 234];
const LINE_SUBTLE: [number, number, number] = [234, 223, 210];
const TEXT_BODY: [number, number, number] = [94, 74, 59];
const TEXT_MUTED: [number, number, number] = [138, 117, 100];
const EMERALD_DARK: [number, number, number] = [15, 118, 82];
const WHITE: [number, number, number] = [255, 255, 255];

/** Normaliza texto para WinAnsi (evita símbolos quebrados no PDF) */
function cleanPdfText(raw: string): string {
  return String(raw || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\u0020-\u00FF\n\r\t]/g, '')
    .trim();
}

/** Limpa sufixos repetitivos tipo "(R$ 1,80/un)" de cada sabor para uma lista mais elegante */
function parseFlavorDisplay(rawFlavor: string): { qty: string; name: string } {
  const cleaned = cleanPdfText(rawFlavor).replace(/\s*\(R\$\s*[\d.,]+\s*\/\s*un\)\s*/gi, '').trim();
  const match = cleaned.match(/^(\d+\s*x)\s+(.+)$/i);
  if (match) {
    return { qty: match[1].replace(/\s+/g, ''), name: match[2].trim() };
  }
  return { qty: '', name: cleaned };
}

function buildSafeFileName(quote: Pick<PublicQuoteData, 'quoteNumber' | 'customerName'>): string {
  const safeClient = (quote.customerName || 'Cliente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const safeNum = (quote.quoteNumber || 'ORC').replace(/[^a-zA-Z0-9-]+/g, '-');
  return `Proposta-${safeNum}${safeClient ? `-${safeClient}` : ''}.pdf`;
}

/** Recorta `/logo.png` em círculo perfeito com fino aro dourado */
async function loadCircularLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = '/logo.png';
    });

    const size = 240;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#FAF7F2';
    ctx.fill();
    ctx.clip();

    const scale = Math.max(size / img.width, size / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#DDA96D';
    ctx.lineWidth = 5;
    ctx.stroke();

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/** Carrega `/logo.png` como Data URL inline para garantir renderização instantânea no PDF */
async function loadLogoInlineDataUrl(): Promise<string> {
  if (typeof window === 'undefined') return '/logo.png';
  try {
    const res = await fetch('/logo.png', { cache: 'force-cache' });
    if (!res.ok) return '/logo.png';
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : '/logo.png');
      reader.onerror = () => resolve('/logo.png');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '/logo.png';
  }
}

/**
 * Renderiza o próprio layout editorial `<QuoteProposalDocument pdfMode />` em alta definição
 * (com fontes reais Playfair Display + Inter, ícones, cores e cards idênticos ao preview)
 * e encaixa com elegância em 1 única página A4.
 */
async function renderVisualPreviewPdf(
  quote: PublicQuoteData,
  store: QuoteStoreBrand
): Promise<jsPDF | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '794px';
  host.style.background = '#F6F1EA';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  const root = createRoot(host);

  try {
    const inlineLogo = await loadLogoInlineDataUrl();

    root.render(
      React.createElement(QuoteProposalDocument, {
        quote,
        store,
        pdfMode: true,
        logoSrc: inlineLogo,
      })
    );

    // Aguarda fontes carregarem e o React pintar completamente o DOM
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );

    const target = host.firstElementChild as HTMLElement | null;
    if (!target) return null;

    // Aguarda todas as imagens dentro do documento (logo)
    const imgs = Array.from(target.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        (img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.onload = () => res();
                img.onerror = () => res();
              })
      )
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 60));

    const captureWidth = target.offsetWidth || 794;
    const captureHeight = Math.ceil(target.scrollHeight || target.offsetHeight || 1050);

    const canvas = await html2canvas(target, {
      scale: 2.5,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#F6F1EA',
      logging: false,
      width: captureWidth,
      height: captureHeight,
      windowWidth: captureWidth,
      windowHeight: captureHeight,
      scrollX: 0,
      scrollY: 0,
    });

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.95);

    const pageW = 210;
    const pageH = 297;
    const framePad = 5; // 5mm simétricos ao redor do cartão arredondado sobre o fundo creme editorial
    const usableW = pageW - framePad * 2; // 200mm
    const usableH = pageH - framePad * 2; // 287mm
    const naturalRatioH = (canvas.height / canvas.width) * usableW;

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    // Fundo creme editorial suave (mesmo do preview) destacando perfeitamente os cantos arredondados
    const paintPageBg = () => {
      doc.setFillColor(246, 241, 234);
      doc.rect(0, 0, pageW, pageH, 'F');
    };
    paintPageBg();

    if (naturalRatioH <= usableH) {
      // Cabe perfeitamente em 1 página A4 com moldura simétrica de 5mm!
      doc.addImage(jpegDataUrl, 'JPEG', framePad, framePad, usableW, naturalRatioH, undefined, 'FAST');
    } else if (naturalRatioH <= usableH * 1.28) {
      // Passou só um pouquinho de 1 página: ajusta escala mantendo 5mm de respiro em cima e embaixo!
      const drawH = usableH;
      const drawW = (canvas.width / canvas.height) * drawH;
      const offsetX = (pageW - drawW) / 2;
      doc.addImage(jpegDataUrl, 'JPEG', offsetX, framePad, drawW, drawH, undefined, 'FAST');
    } else {
      // Orçamento muito extenso (muitos itens): distribui em páginas A4 limpas
      let remainingH = naturalRatioH;
      let yOffset = framePad;
      let pageIndex = 0;
      while (remainingH > 1) {
        if (pageIndex > 0) {
          doc.addPage();
          paintPageBg();
        }
        doc.addImage(jpegDataUrl, 'JPEG', framePad, yOffset, usableW, naturalRatioH, undefined, 'FAST');
        remainingH -= pageH;
        yOffset -= pageH;
        pageIndex += 1;
      }
    }

    return doc;
  } catch (err) {
    console.warn('[quote-pdf] Fallback para PDF vetorial compacto:', err);
    return null;
  } finally {
    try {
      root.unmount();
    } catch {}
    try {
      host.remove();
    } catch {}
  }
}

export async function generateQuotePdfDocument(
  quote: PublicQuoteData,
  store: QuoteStoreBrand
): Promise<{ doc: jsPDF; fileName: string }> {
  const fileName = buildSafeFileName(quote);

  // 1. Prioridade: gera PDF fiel ao preview editorial (mesmas fontes, ícones, cards e design!)
  const visualDoc = await renderVisualPreviewPdf(quote, store);
  if (visualDoc) {
    return { doc: visualDoc, fileName };
  }

  // 2. Fallback vetorial compacto (caso algum navegador bloqueie captura SVG/Canvas)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182mm
  const footerLineY = pageH - 12; // 285mm
  const bottomSafeY = pageH - 16; // 281mm — 4mm garantidos acima da linha do rodapé!

  const logoDataUrl = await loadCircularLogoDataUrl();
  const expired = isQuoteExpired(quote);
  const createdDateStr = quote.createdAt ? quote.createdAt.slice(0, 10) : '';
  const visibleBreakdown = getCustomerVisibleQuoteBreakdown(quote);
  const displayItems = visibleBreakdown.items;

  let y = 0;

  const drawContinuationHeader = () => {
    doc.setFillColor(...ESPRESSO);
    doc.rect(0, 0, pageW, 10, 'F');
    doc.setFillColor(...GOLD);
    doc.rect(0, 10, pageW, 0.6, 'F');

    doc.setFont('times', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...WHITE);
    doc.text(cleanPdfText(store.storeName || 'Ana Melo Confeitaria'), marginX, 6.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...GOLD_SOFT);
    doc.text(
      cleanPdfText(`${quote.quoteNumber}  ·  ${quote.customerName}`),
      pageW - marginX,
      6.6,
      { align: 'right' }
    );
    y = 17;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomSafeY) {
      doc.addPage();
      drawContinuationHeader();
    }
  };

  const drawFooterOnAllPages = () => {
    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setDrawColor(...LINE_SUBTLE);
      doc.setLineWidth(0.25);
      doc.line(marginX, footerLineY, pageW - marginX, footerLineY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...TEXT_MUTED);

      const leftText = cleanPdfText(
        [store.storeName, store.whatsapp, store.instagram]
          .filter(Boolean)
          .join('   ·   ')
      );
      doc.text(leftText, marginX, footerLineY + 4.5);

      const rightText =
        totalPages > 1
          ? cleanPdfText(`${quote.quoteNumber}   ·   ${p}/${totalPages}`)
          : cleanPdfText(store.publicAddressText || 'Umuarama - PR');
      doc.text(rightText, pageW - marginX, footerLineY + 4.5, { align: 'right' });
    }
  };

  // ============================================================================
  // 1. CABEÇALHO EDITORIAL BOUTIQUE (COMPACTO & REFINADO)
  // ============================================================================
  const headerH = 26;
  doc.setFillColor(...ESPRESSO);
  doc.rect(0, 0, pageW, headerH, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, headerH, pageW, 0.8, 'F');

  let brandX = marginX;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', marginX, 4.5, 17, 17);
    brandX = marginX + 21;
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...WHITE);
  doc.text(cleanPdfText(store.storeName || 'Ana Melo Confeitaria'), brandX, 13.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(218, 200, 182);
  doc.text(
    cleanPdfText(store.tagline || 'Confeitaria artesanal sob encomenda · Umuarama, PR'),
    brandX,
    18.2
  );

  // Bloco direito super limpo: número + validade
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.3);
  doc.setTextColor(...GOLD_SOFT);
  doc.text('PROPOSTA DE ENCOMENDA', pageW - marginX, 9.2, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...WHITE);
  doc.text(cleanPdfText(quote.quoteNumber), pageW - marginX, 14.2, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(210, 192, 174);
  const dateMeta = createdDateStr
    ? `${formatDateBR(createdDateStr)}  ·  Válido até ${formatDateBR(quote.validUntil)}`
    : `Válido até ${formatDateBR(quote.validUntil)}`;
  doc.text(
    cleanPdfText(expired ? `Validade encerrada em ${formatDateBR(quote.validUntil)}` : dateMeta),
    pageW - marginX,
    19.2,
    { align: 'right' }
  );

  y = headerH + 7.5;

  // ============================================================================
  // 2. CLIENTE + FAIXA DE METADADOS DO EVENTO (COMPACTA E MINIMALISTA)
  // ============================================================================
  doc.setFont('times', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...ESPRESSO);
  doc.text(cleanPdfText(quote.customerName || 'Cliente'), marginX, y);
  y += 4.3;

  if (quote.introMessage?.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.1);
    doc.setTextColor(...TEXT_BODY);
    const introLines = doc.splitTextToSize(cleanPdfText(quote.introMessage), contentW);
    doc.text(introLines, marginX, y);
    y += introLines.length * 3.6 + 2.8;
  } else {
    y += 1.5;
  }

  // Faixa elegante única com divisórias finas
  const metaFields: Array<{ label: string; value: string }> = [
    { label: 'OCASIÃO', value: quote.eventLabel?.trim() || 'Encomenda Especial' },
    {
      label: 'DATA E HORÁRIO',
      value: quote.eventDate
        ? `${formatDateBR(quote.eventDate)}${quote.eventTime ? ` às ${quote.eventTime}` : ''}`
        : 'A combinar',
    },
    ...(quote.guestCount
      ? [{ label: 'CONVIDADOS', value: `${quote.guestCount} pessoas` }]
      : []),
    {
      label: 'RECEBIMENTO',
      value: quote.deliveryType === 'delivery' ? 'Entrega' : 'Retirada no ateliê',
    },
  ];

  const stripH = 11.5;
  doc.setFillColor(...CREAM_BG);
  doc.setDrawColor(...LINE_SUBTLE);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentW, stripH, 2.5, 2.5, 'FD');

  const colWidth = contentW / metaFields.length;
  metaFields.forEach((field, idx) => {
    const fx = marginX + idx * colWidth;
    if (idx > 0) {
      doc.setDrawColor(...LINE_SUBTLE);
      doc.setLineWidth(0.25);
      doc.line(fx, y + 2.4, fx, y + stripH - 2.4);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.1);
    doc.setTextColor(...GOLD_DARK);
    doc.text(cleanPdfText(field.label), fx + 3.5, y + 4.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...ESPRESSO);
    const valClipped = doc.splitTextToSize(cleanPdfText(field.value), colWidth - 7)[0] || '';
    doc.text(valClipped, fx + 3.5, y + 8.8);
  });

  y += stripH + 6;

  // Destaque Pacote Premium — Eventos Especiais (fallback vetorial)
  const shouldShowPremiumFallback = Boolean(
    quote.showPremiumPackageNote === true ||
      ((quote.surchargePercent || 0) > 0 && quote.showPremiumPackageNote !== false)
  );
  if (shouldShowPremiumFallback) {
    const premTitle = cleanPdfText(
      (quote.premiumPackageTitle?.trim() || DEFAULT_PREMIUM_PACKAGE_TITLE).toUpperCase()
    );
    const premBody = cleanPdfText(
      formatPremiumPackageNote(quote.premiumPackageNote, quote.surchargePercent)
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const premLines = doc.splitTextToSize(premBody, contentW - 8);
    const premH = 6.5 + premLines.length * 3.4 + 2.5;
    ensureSpace(premH + 3);

    doc.setFillColor(250, 244, 235);
    doc.setDrawColor(229, 207, 175);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, y, contentW, premH, 2.5, 2.5, 'FD');
    doc.setFillColor(...GOLD);
    doc.roundedRect(marginX, y + 2, 1.0, premH - 4, 0.5, 0.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...GOLD_DARK);
    doc.text(premTitle, marginX + 4.2, y + 4.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_BODY);
    let py = y + 8.0;
    for (const ln of premLines) {
      doc.text(ln, marginX + 4.2, py);
      py += 3.4;
    }
    y += premH + 4.5;
  }

  // ============================================================================
  // 3. ITENS DA PROPOSTA (CARDS COMPACTOS COM SABORES EM 2 OU 3 COLUNAS)
  // ============================================================================
  ensureSpace(14);

  doc.setFont('times', 'bold');
  doc.setFontSize(11.8);
  doc.setTextColor(...ESPRESSO);
  doc.text('Itens da Encomenda', marginX, y);

  // Filete dourado curto sob o título da seção
  doc.setFillColor(...GOLD);
  doc.rect(marginX, y + 1.5, 12, 0.6, 'F');
  y += 5.8;

  for (let idx = 0; idx < displayItems.length; idx++) {
    const item = displayItems[idx];
    const hasFlavors = Boolean(item.customDetails?.selectedFlavors?.length);
    const parsedFlavors = hasFlavors
      ? (item.customDetails?.selectedFlavors || []).map(parseFlavorDisplay)
      : [];

    // Linhas de especificações (bolo, forminhas, observação livre)
    const specLines: Array<{ label?: string; text: string }> = [];
    if (item.description?.trim()) {
      specLines.push({ text: cleanPdfText(item.description.trim()) });
    }
    if (item.customDetails?.size) {
      specLines.push({ label: 'Tamanho', text: cleanPdfText(item.customDetails.size) });
    }
    if (item.customDetails?.dough) {
      specLines.push({ label: 'Massa', text: cleanPdfText(item.customDetails.dough) });
    }
    if (item.customDetails?.fillings?.length) {
      specLines.push({
        label: 'Recheios',
        text: cleanPdfText(item.customDetails.fillings.join(' + ')),
      });
    }
    if (item.customDetails?.topping) {
      specLines.push({ label: 'Cobertura', text: cleanPdfText(item.customDetails.topping) });
    }
    if (item.customDetails?.extras?.length) {
      specLines.push({
        label: 'Adicionais',
        text: cleanPdfText(item.customDetails.extras.join(', ')),
      });
    }
    if (item.customDetails?.cakeMessage) {
      specLines.push({
        label: 'Tema / Frase',
        text: cleanPdfText(`"${item.customDetails.cakeMessage}"`),
      });
    }
    if (item.kind === 'sweets') {
      specLines.push({
        label: 'Forminhas',
        text: cleanPdfText(getSpecialWrapperLabel(quote.specialWrapperOption || 'none')),
      });
    } else if (item.customDetails?.wrapperType) {
      specLines.push({
        label: 'Forminhas',
        text: cleanPdfText(item.customDetails.wrapperType),
      });
    }

    // Calcula altura exata do card do item com proporções enxutas
    const innerW = contentW - 8.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    const titleLines = doc.splitTextToSize(cleanPdfText(item.title), innerW - 36);

    const flavorCols = parsedFlavors.length >= 4 ? 3 : 2;
    const flavorRows = Math.ceil(parsedFlavors.length / flavorCols);
    const flavorBlockH = parsedFlavors.length > 0 ? 4.3 + flavorRows * 3.9 + 1.2 : 0;

    // Agrupa especificações curtas de bolo/doces em linhas compactas separadas por " · "
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    const wrappedSpecs: string[] = [];
    if (specLines.length > 0) {
      const joined = specLines
        .map((sp) => (sp.label ? `${sp.label}: ${sp.text}` : sp.text))
        .join('  ·  ');
      wrappedSpecs.push(...doc.splitTextToSize(joined, innerW));
    }
    const specsH = wrappedSpecs.length > 0 ? wrappedSpecs.length * 3.5 + 1.8 : 0;

    const hasSubUnitPrice =
      (item.kind === 'product' || item.kind === 'custom') && item.quantity > 1;
    const itemHeaderH = Math.max(hasSubUnitPrice ? 7.8 : 5.2, titleLines.length * 4.1);
    const cardH = 3.8 + itemHeaderH + flavorBlockH + specsH + 2.8;

    ensureSpace(cardH + 2.2);

    // Card suave do item
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...LINE_SUBTLE);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, y, contentW, cardH, 2.8, 2.8, 'FD');

    // Acento vertical fino dourado à esquerda
    doc.setFillColor(...GOLD);
    doc.roundedRect(marginX, y + 2.5, 1.0, cardH - 5, 0.5, 0.5, 'F');

    let iy = y + 5.0;

    // Linha 1: Título à esquerda + Preço à direita
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(...ESPRESSO);
    doc.text(titleLines, marginX + 4.5, iy);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...ESPRESSO);
    doc.text(cleanPdfText(formatCurrency(item.totalPrice)), pageW - marginX - 4, iy, {
      align: 'right',
    });

    if (hasSubUnitPrice) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...TEXT_MUTED);
      doc.text(
        cleanPdfText(`${item.quantity} ${item.unitLabel} · ${formatCurrency(item.unitPrice)}/${item.unitLabel}`),
        pageW - marginX - 4,
        iy + 3.6,
        { align: 'right' }
      );
    }

    iy += itemHeaderH + 0.8;

    // Grade compacta de sabores em 2 ou 3 colunas
    if (parsedFlavors.length > 0) {
      doc.setDrawColor(242, 235, 226);
      doc.setLineWidth(0.2);
      doc.line(marginX + 4.5, iy - 1.2, pageW - marginX - 4, iy - 1.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.4);
      doc.setTextColor(...GOLD_DARK);
      doc.text('SABORES', marginX + 4.5, iy + 1.8);
      iy += 4.6;

      const colGapF = 4;
      const singleColW = (innerW - colGapF * (flavorCols - 1)) / flavorCols;
      for (let r = 0; r < flavorRows; r++) {
        for (let c = 0; c < flavorCols; c++) {
          const entry = parsedFlavors[r * flavorCols + c];
          if (!entry) continue;
          const fx = marginX + 4.5 + c * (singleColW + colGapF);

          doc.setFillColor(...GOLD);
          doc.circle(fx + 1.0, iy - 0.9, 0.65, 'F');

          let textX = fx + 3.0;
          if (entry.qty) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.7);
            doc.setTextColor(...ESPRESSO_MED);
            doc.text(entry.qty, textX, iy);
            textX += doc.getTextWidth(entry.qty) + 1.5;
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.7);
          doc.setTextColor(...TEXT_BODY);
          const clippedName =
            doc.splitTextToSize(entry.name, singleColW - (textX - fx) - 1)[0] || '';
          doc.text(clippedName, textX, iy);
        }
        iy += 3.9;
      }
      iy += 0.6;
    }

    // Especificações (Bolo, Forminhas, Descrição)
    if (wrappedSpecs.length > 0) {
      if (!hasFlavors) {
        doc.setDrawColor(242, 235, 226);
        doc.setLineWidth(0.2);
        doc.line(marginX + 4.5, iy - 1.2, pageW - marginX - 4, iy - 1.2);
        iy += 1.4;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...TEXT_BODY);
      for (const line of wrappedSpecs) {
        doc.text(line, marginX + 4.5, iy);
        iy += 3.5;
      }
    }

    y += cardH + 2.2;
  }

  y += 2.5;

  // ============================================================================
  // 4. INVESTIMENTO & CONDIÇÃO DE PAGAMENTO (COMPACTO E EQUILIBRADO)
  // ============================================================================
  const cardTotal = quote.passCardFeeToCustomer
    ? calculateCardChargeWithFee(quote.totalAmount, quote.cardFeePercent || 4.99)
    : { netAmount: quote.totalAmount, feeAmount: 0, grossAmount: quote.totalAmount };
  const cardDeposit = quote.passCardFeeToCustomer
    ? calculateCardChargeWithFee(quote.depositAmount, quote.cardFeePercent || 4.99)
    : { netAmount: quote.depositAmount, feeAmount: 0, grossAmount: quote.depositAmount };

  const specialWrapperAmt =
    quote.specialWrapperOption && quote.specialWrapperOption !== 'none'
      ? Math.max(0, Number(quote.specialWrapperAmount) || 0)
      : 0;
  const specialWrapperPdfLabel =
    quote.specialWrapperOption === 'acetate'
      ? 'Forminhas de acetato (cliente fornece)'
      : quote.specialWrapperOption === 'floral'
      ? 'Forminhas florais (cliente fornece)'
      : getSpecialWrapperLabel(quote.specialWrapperOption);

  const hasAdjustments =
    visibleBreakdown.showSeparateSurcharge ||
    specialWrapperAmt > 0 ||
    quote.discountAmount > 0 ||
    quote.deliveryType === 'delivery';
  const hasDepositBox = quote.enableHalfDeposit && quote.totalAmount > 0;
  const hasCardNote = quote.showCardOption && quote.totalAmount > 0;

  const adjustmentRowsCount =
    1 +
    (visibleBreakdown.showSeparateSurcharge ? 1 : 0) +
    (specialWrapperAmt > 0 ? 1 : 0) +
    (quote.discountAmount > 0 ? 1 : 0) +
    (quote.deliveryType === 'delivery' ? 1 : 0);
  const summaryTopH = hasAdjustments ? Math.max(17, 6.5 + adjustmentRowsCount * 4.0) : 13.5;
  const depositRowH = hasDepositBox ? 14.5 : 0;
  const cardRowH = hasCardNote ? 5.8 : 0;
  const summaryH = summaryTopH + depositRowH + cardRowH + 4.5;

  ensureSpace(summaryH + 4);

  doc.setFillColor(...CREAM_CARD);
  doc.setDrawColor(...LINE_SUBTLE);
  doc.setLineWidth(0.28);
  doc.roundedRect(marginX, y, contentW, summaryH, 3.2, 3.2, 'FD');

  const pad = 4.8;
  let sy = y + 5.8;

  // Esquerda: Subtotal / Produção especial / Forminhas especiais / Desconto / Entrega
  if (hasAdjustments) {
    const leftValX = marginX + 98;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.9);
    doc.setTextColor(...TEXT_BODY);
    doc.text('Subtotal', marginX + pad, sy);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...ESPRESSO);
    doc.text(cleanPdfText(formatCurrency(visibleBreakdown.subtotal)), leftValX, sy, {
      align: 'right',
    });

    let leftY = sy + 4.0;
    if (visibleBreakdown.showSeparateSurcharge && visibleBreakdown.separateSurchargeAmount > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...TEXT_BODY);
      doc.text('Produção especial', marginX + pad, leftY);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...ESPRESSO);
      doc.text(
        cleanPdfText(`+ ${formatCurrency(visibleBreakdown.separateSurchargeAmount)}`),
        leftValX,
        leftY,
        { align: 'right' }
      );
      leftY += 4.0;
    }
    if (specialWrapperAmt > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...TEXT_BODY);
      doc.text(cleanPdfText(specialWrapperPdfLabel), marginX + pad, leftY);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...ESPRESSO);
      doc.text(cleanPdfText(`+ ${formatCurrency(specialWrapperAmt)}`), leftValX, leftY, {
        align: 'right',
      });
      leftY += 4.0;
    }
    if (quote.discountAmount > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...EMERALD_DARK);
      doc.text(
        cleanPdfText(
          `Desconto${quote.discountType === 'percent' ? ` (${quote.discountValue}%)` : ''}`
        ),
        marginX + pad,
        leftY
      );
      doc.setFont('helvetica', 'bold');
      doc.text(cleanPdfText(`- ${formatCurrency(quote.discountAmount)}`), leftValX, leftY, {
        align: 'right',
      });
      leftY += 4.0;
    }
    if (quote.deliveryType === 'delivery') {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...TEXT_BODY);
      doc.text('Entrega', marginX + pad, leftY);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...ESPRESSO);
      doc.text(
        cleanPdfText(quote.deliveryFee > 0 ? formatCurrency(quote.deliveryFee) : 'Cortesia'),
        leftValX,
        leftY,
        { align: 'right' }
      );
    }
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...GOLD_DARK);
    doc.text('RESUMO', marginX + pad, sy);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...TEXT_BODY);
    doc.text(
      cleanPdfText(`${quote.items.length} ${quote.items.length === 1 ? 'item' : 'itens'} · Retirada no ateliê`),
      marginX + pad,
      sy + 4.4
    );
  }

  // Direita: Valor Total em destaque serifa
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(...GOLD_DARK);
  doc.text('VALOR TOTAL', pageW - marginX - pad, sy - 0.5, { align: 'right' });

  doc.setFont('times', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...ESPRESSO);
  doc.text(cleanPdfText(formatCurrency(quote.totalAmount)), pageW - marginX - pad, sy + 6.4, {
    align: 'right',
  });

  sy = y + summaryTopH + 1.2;

  if (hasDepositBox) {
    const gap = 3.5;
    const halfW = (contentW - pad * 2 - gap) / 2;
    const boxH = 12.2;

    // Caixa 1: Sinal para Reserva
    doc.setFillColor(...ESPRESSO);
    doc.roundedRect(marginX + pad, sy, halfW, boxH, 2.5, 2.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(...GOLD_SOFT);
    doc.text(
      cleanPdfText(`SINAL PARA RESERVA (${quote.depositPercent}%)`),
      marginX + pad + 3.5,
      sy + 4.4
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(216, 198, 180);
    doc.text('Na confirmação da data', marginX + pad + 3.5, sy + 8.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.8);
    doc.setTextColor(...WHITE);
    doc.text(
      cleanPdfText(formatCurrency(quote.depositAmount)),
      marginX + pad + halfW - 3.5,
      sy + 7.9,
      { align: 'right' }
    );

    // Caixa 2: Saldo Restante
    const bx2 = marginX + pad + halfW + gap;
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...LINE_SUBTLE);
    doc.setLineWidth(0.25);
    doc.roundedRect(bx2, sy, halfW, boxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(
      cleanPdfText(`SALDO RESTANTE (${100 - quote.depositPercent}%)`),
      bx2 + 3.5,
      sy + 4.4
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...TEXT_BODY);
    doc.text('Até a véspera da retirada', bx2 + 3.5, sy + 8.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.8);
    doc.setTextColor(...ESPRESSO);
    doc.text(
      cleanPdfText(formatCurrency(quote.remainingAmount)),
      bx2 + halfW - 3.5,
      sy + 7.9,
      { align: 'right' }
    );

    sy += boxH + 2.4;
  }

  if (hasCardNote) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...TEXT_MUTED);
    const feeTxt =
      quote.passCardFeeToCustomer && cardTotal.feeAmount > 0
        ? ` (taxa ${(quote.cardFeePercent || 4.99).toFixed(2).replace('.', ',')}%)`
        : '';
    const line = quote.enableHalfDeposit
      ? `Pix sem taxa · Cartão de crédito: sinal ${formatCurrency(cardDeposit.grossAmount)} ou total ${formatCurrency(cardTotal.grossAmount)}${feeTxt}`
      : `Pix sem taxa (${formatCurrency(quote.totalAmount)}) · Cartão de crédito: ${formatCurrency(cardTotal.grossAmount)}${feeTxt}`;
    doc.text(cleanPdfText(line), marginX + pad, sy + 2.2);
  }

  y += summaryH + 6.2;

  // ============================================================================
  // 5. CONDIÇÕES DA ENCOMENDA (GRADE 2 COLUNAS COMPACTA + FORMINHAS ESPECIAIS)
  // ============================================================================
  const extraLocationLine =
    quote.deliveryType === 'delivery' && quote.deliveryAddress?.trim()
      ? `\nEndereço: ${quote.deliveryAddress.trim()}`
      : store.address?.trim()
      ? `\nEndereço: ${store.address.trim()}`
      : '';

  const specialWrappersText =
    quote.specialWrappersTerms?.trim() || DEFAULT_SPECIAL_WRAPPERS_TERMS;

  const infoBlocks: Array<{ title: string; body: string; fullWidth?: boolean }> = [
    ...(quote.reservationTerms?.trim()
      ? [{ title: 'Sinal para Reserva', body: quote.reservationTerms.trim() }]
      : []),
    ...(quote.paymentTerms?.trim()
      ? [{ title: 'Condições de Pagamento', body: quote.paymentTerms.trim() }]
      : []),
    ...(quote.pickupCareTerms?.trim()
      ? [
          {
            title: 'Retirada e Cuidados',
            body: `${quote.pickupCareTerms.trim()}${extraLocationLine}`,
          },
        ]
      : []),
    ...(quote.cancellationTerms?.trim()
      ? [{ title: 'Alterações e Cancelamentos', body: quote.cancellationTerms.trim() }]
      : []),
    { title: 'Forminhas Especiais', body: specialWrappersText, fullWidth: true },
  ];

  if (infoBlocks.length > 0) {
    const colGap = 6;
    const colW = (contentW - colGap) / 2;

    // Pré-calcula a primeira linha de blocos para não deixar o título órfão no fim da página
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    const firstIsFull = Boolean(infoBlocks[0].fullWidth);
    const firstLeftH =
      doc.splitTextToSize(cleanPdfText(infoBlocks[0].body), firstIsFull ? contentW : colW).length *
      3.3;
    const firstRightH =
      !firstIsFull && infoBlocks[1] && !infoBlocks[1].fullWidth
        ? doc.splitTextToSize(cleanPdfText(infoBlocks[1].body), colW).length * 3.3
        : 0;
    const firstPairH = Math.max(firstLeftH, firstRightH) + 8;

    ensureSpace(10 + firstPairH);

    doc.setFont('times', 'bold');
    doc.setFontSize(11.8);
    doc.setTextColor(...ESPRESSO);
    doc.text('Condições da Encomenda', marginX, y);
    doc.setFillColor(...GOLD);
    doc.rect(marginX, y + 1.5, 12, 0.6, 'F');
    y += 5.8;

    const drawCleanInfoColumn = (
      block: { title: string; body: string },
      lines: string[],
      bx: number,
      width: number
    ) => {
      doc.setDrawColor(...LINE_SUBTLE);
      doc.setLineWidth(0.22);
      doc.line(bx, y, bx + width, y);
      doc.setFillColor(...GOLD);
      doc.rect(bx, y - 0.25, 8, 0.5, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(...ESPRESSO);
      doc.text(cleanPdfText(block.title), bx, y + 4.0);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...TEXT_BODY);
      let ly = y + 7.6;
      for (const line of lines) {
        doc.text(line, bx, ly);
        ly += 3.3;
      }
    };

    let idx = 0;
    while (idx < infoBlocks.length) {
      const left = infoBlocks[idx];
      if (left.fullWidth) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.4);
        const fullLines = doc.splitTextToSize(cleanPdfText(left.body), contentW);
        const rowH = 5.6 + fullLines.length * 3.3 + 2.2;
        ensureSpace(rowH);
        drawCleanInfoColumn(left, fullLines, marginX, contentW);
        y += rowH + 1.5;
        idx += 1;
        continue;
      }

      const nextBlock = infoBlocks[idx + 1];
      const right = nextBlock && !nextBlock.fullWidth ? nextBlock : undefined;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      const leftLines = doc.splitTextToSize(cleanPdfText(left.body), colW);
      const rightLines = right ? doc.splitTextToSize(cleanPdfText(right.body), colW) : [];

      const maxLines = Math.max(leftLines.length, rightLines.length);
      const rowH = 5.6 + maxLines * 3.3 + 2.2;

      ensureSpace(rowH);

      drawCleanInfoColumn(left, leftLines, marginX, colW);
      if (right) {
        drawCleanInfoColumn(right, rightLines, marginX + colW + colGap, colW);
        idx += 2;
      } else {
        idx += 1;
      }

      y += rowH + 1.5;
    }
  }

  // ============================================================================
  // 6. ENCERRAMENTO EDITORIAL (ENXUTO, SEM EMPURRAR PÁGINA EXTRA!)
  // ============================================================================
  if (quote.footerNote?.trim()) {
    doc.setFont('times', 'italic');
    doc.setFontSize(8.2);
    const noteLines = doc.splitTextToSize(cleanPdfText(quote.footerNote), contentW - 16);
    const noteH = noteLines.length * 3.6 + 5.5;

    ensureSpace(noteH);

    doc.setFillColor(...GOLD);
    doc.rect(pageW / 2 - 10, y + 1, 20, 0.45, 'F');

    doc.setFont('times', 'italic');
    doc.setFontSize(8.2);
    doc.setTextColor(...ESPRESSO_MED);
    let ny = y + 5.2;
    for (const line of noteLines) {
      doc.text(line, pageW / 2, ny, { align: 'center' });
      ny += 3.6;
    }
  }

  drawFooterOnAllPages();

  return { doc, fileName: buildSafeFileName(quote) };
}

/** Baixa diretamente o arquivo `.pdf` no computador/celular (sem diálogo de impressão) */
export async function downloadQuotePdf(
  quote: PublicQuoteData,
  store: QuoteStoreBrand
): Promise<string> {
  const { doc, fileName } = await generateQuotePdfDocument(quote, store);
  doc.save(fileName);
  return fileName;
}

/** Gera o PDF em Base64 para envio automático direto como anexo na API do WhatsApp */
export async function buildQuotePdfBase64(
  quote: PublicQuoteData,
  store: QuoteStoreBrand
): Promise<{ base64: string; fileName: string }> {
  const { doc, fileName } = await generateQuotePdfDocument(quote, store);
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.includes(',') ? dataUri.split(',')[1] || '' : dataUri;
  return { base64, fileName };
}
