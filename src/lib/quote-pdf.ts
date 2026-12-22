import { jsPDF } from 'jspdf';
import { PublicQuoteData } from '@/types';
import { QuoteStoreBrand } from '@/components/QuoteProposalDocument';
import {
  DEFAULT_SPECIAL_WRAPPERS_TERMS,
  formatDateBR,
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

export async function generateQuotePdfDocument(
  quote: PublicQuoteData,
  store: QuoteStoreBrand
): Promise<{ doc: jsPDF; fileName: string }> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 18;
  const contentW = pageW - marginX * 2; // 174mm
  const footerLineY = pageH - 16; // 281mm
  const bottomSafeY = pageH - 24; // 273mm — 8mm garantidos acima da linha do rodapé!

  const logoDataUrl = await loadCircularLogoDataUrl();
  const expired = isQuoteExpired(quote);
  const createdDateStr = quote.createdAt ? quote.createdAt.slice(0, 10) : '';
  const visibleBreakdown = getCustomerVisibleQuoteBreakdown(quote);
  const displayItems = visibleBreakdown.items;

  let y = 0;

  const drawContinuationHeader = () => {
    doc.setFillColor(...ESPRESSO);
    doc.rect(0, 0, pageW, 12, 'F');
    doc.setFillColor(...GOLD);
    doc.rect(0, 12, pageW, 0.7, 'F');

    doc.setFont('times', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...WHITE);
    doc.text(cleanPdfText(store.storeName || 'Ana Melo Confeitaria'), marginX, 7.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...GOLD_SOFT);
    doc.text(
      cleanPdfText(`${quote.quoteNumber}  ·  ${quote.customerName}`),
      pageW - marginX,
      7.8,
      { align: 'right' }
    );
    y = 22;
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
      doc.setFontSize(7.5);
      doc.setTextColor(...TEXT_MUTED);

      const leftText = cleanPdfText(
        [store.storeName, store.whatsapp, store.instagram]
          .filter(Boolean)
          .join('   ·   ')
      );
      doc.text(leftText, marginX, footerLineY + 5.5);

      const rightText =
        totalPages > 1
          ? cleanPdfText(`${quote.quoteNumber}   ·   ${p}/${totalPages}`)
          : cleanPdfText(store.publicAddressText || 'Umuarama - PR');
      doc.text(rightText, pageW - marginX, footerLineY + 5.5, { align: 'right' });
    }
  };

  // ============================================================================
  // 1. CABEÇALHO EDITORIAL BOUTIQUE (CLEAN & CHIQUE)
  // ============================================================================
  const headerH = 38;
  doc.setFillColor(...ESPRESSO);
  doc.rect(0, 0, pageW, headerH, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, headerH, pageW, 0.9, 'F');

  let brandX = marginX;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', marginX, 7.5, 23, 23);
    brandX = marginX + 28;
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(18.5);
  doc.setTextColor(...WHITE);
  doc.text(cleanPdfText(store.storeName || 'Ana Melo Confeitaria'), brandX, 18.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(218, 200, 182);
  doc.text(
    cleanPdfText(store.tagline || 'Confeitaria artesanal sob encomenda · Umuarama, PR'),
    brandX,
    24.5
  );

  // Bloco direito super limpo: número + validade
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...GOLD_SOFT);
  doc.text('PROPOSTA DE ENCOMENDA', pageW - marginX, 13, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...WHITE);
  doc.text(cleanPdfText(quote.quoteNumber), pageW - marginX, 18.8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(210, 192, 174);
  const dateMeta = createdDateStr
    ? `${formatDateBR(createdDateStr)}  ·  Válido até ${formatDateBR(quote.validUntil)}`
    : `Válido até ${formatDateBR(quote.validUntil)}`;
  doc.text(
    cleanPdfText(expired ? `Validade encerrada em ${formatDateBR(quote.validUntil)}` : dateMeta),
    pageW - marginX,
    24.8,
    { align: 'right' }
  );

  y = headerH + 11;

  // ============================================================================
  // 2. CLIENTE + FAIXA DE METADADOS DO EVENTO (MINIMALISTA, SEM EXCESSO DE CAIXAS)
  // ============================================================================
  doc.setFont('times', 'bold');
  doc.setFontSize(17.5);
  doc.setTextColor(...ESPRESSO);
  doc.text(cleanPdfText(quote.customerName || 'Cliente'), marginX, y);
  y += 5.5;

  if (quote.introMessage?.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...TEXT_BODY);
    const introLines = doc.splitTextToSize(cleanPdfText(quote.introMessage), contentW);
    doc.text(introLines, marginX, y);
    y += introLines.length * 4.3 + 5;
  } else {
    y += 3;
  }

  // Faixa elegante única com divisórias finas (só mostra o que importa!)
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

  const stripH = 15;
  doc.setFillColor(...CREAM_BG);
  doc.setDrawColor(...LINE_SUBTLE);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentW, stripH, 3, 3, 'FD');

  const colWidth = contentW / metaFields.length;
  metaFields.forEach((field, idx) => {
    const fx = marginX + idx * colWidth;
    if (idx > 0) {
      doc.setDrawColor(...LINE_SUBTLE);
      doc.setLineWidth(0.25);
      doc.line(fx, y + 3.2, fx, y + stripH - 3.2);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...GOLD_DARK);
    doc.text(cleanPdfText(field.label), fx + 4, y + 5.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...ESPRESSO);
    const valClipped = doc.splitTextToSize(cleanPdfText(field.value), colWidth - 8)[0] || '';
    doc.text(valClipped, fx + 4, y + 11.2);
  });

  y += stripH + 10;

  // ============================================================================
  // 3. ITENS DA PROPOSTA (CARDS AREJADOS COM GRADE DE SABORES EM 2 COLUNAS!)
  // ============================================================================
  ensureSpace(16);

  doc.setFont('times', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...ESPRESSO);
  doc.text('Itens da Encomenda', marginX, y);

  // Filete dourado curto sob o título da seção
  doc.setFillColor(...GOLD);
  doc.rect(marginX, y + 2, 14, 0.7, 'F');
  y += 8;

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

    // Calcula altura exata do card do item com folga real
    const innerW = contentW - 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    const titleLines = doc.splitTextToSize(cleanPdfText(item.title), innerW - 38);

    const flavorRows = Math.ceil(parsedFlavors.length / 2);
    const flavorBlockH = parsedFlavors.length > 0 ? 5.5 + flavorRows * 5.2 + 2 : 0;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    const wrappedSpecs: string[] = [];
    for (const sp of specLines) {
      const full = sp.label ? `${sp.label}: ${sp.text}` : sp.text;
      wrappedSpecs.push(...doc.splitTextToSize(full, innerW));
    }
    const specsH = wrappedSpecs.length > 0 ? wrappedSpecs.length * 4.2 + 2.5 : 0;

    const itemHeaderH = Math.max(7, titleLines.length * 4.8);
    const cardH = 5.5 + itemHeaderH + flavorBlockH + specsH + 4;

    ensureSpace(cardH + 3.5);

    // Card suave do item
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...LINE_SUBTLE);
    doc.setLineWidth(0.28);
    doc.roundedRect(marginX, y, contentW, cardH, 3.5, 3.5, 'FD');

    // Acento vertical fino dourado à esquerda
    doc.setFillColor(...GOLD);
    doc.roundedRect(marginX, y + 3.5, 1.1, cardH - 7, 0.5, 0.5, 'F');

    let iy = y + 6.5;

    // Linha 1: Título à esquerda + Preço (e qtd se aplicável) à direita
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...ESPRESSO);
    doc.text(titleLines, marginX + 5.5, iy);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...ESPRESSO);
    doc.text(cleanPdfText(formatCurrency(item.totalPrice)), pageW - marginX - 5, iy, {
      align: 'right',
    });

    // Sub-legenda discreta sob o preço apenas quando há multiplicação (ex: "2 un · R$ 45,00/un")
    if (item.kind === 'product' || item.kind === 'custom') {
      if (item.quantity > 1) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(...TEXT_MUTED);
        doc.text(
          cleanPdfText(`${item.quantity} ${item.unitLabel} · ${formatCurrency(item.unitPrice)}/${item.unitLabel}`),
          pageW - marginX - 5,
          iy + 4.3,
          { align: 'right' }
        );
      }
    }

    iy += itemHeaderH + 1.5;

    // Grade elegante de sabores em 2 colunas (limpa e super legível!)
    if (parsedFlavors.length > 0) {
      doc.setDrawColor(242, 235, 226);
      doc.setLineWidth(0.2);
      doc.line(marginX + 5.5, iy - 1.5, pageW - marginX - 5, iy - 1.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...GOLD_DARK);
      doc.text('SABORES', marginX + 5.5, iy + 2.5);
      iy += 6;

      const halfColW = (innerW - 6) / 2;
      for (let r = 0; r < flavorRows; r++) {
        const left = parsedFlavors[r * 2];
        const right = parsedFlavors[r * 2 + 1];

        const drawFlavorEntry = (entry: { qty: string; name: string }, fx: number) => {
          // Bolinha dourada delicada
          doc.setFillColor(...GOLD);
          doc.circle(fx + 1.2, iy - 1, 0.75, 'F');

          let textX = fx + 3.8;
          if (entry.qty) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.3);
            doc.setTextColor(...ESPRESSO_MED);
            doc.text(entry.qty, textX, iy);
            textX += doc.getTextWidth(entry.qty) + 2;
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.3);
          doc.setTextColor(...TEXT_BODY);
          const clippedName =
            doc.splitTextToSize(entry.name, halfColW - (textX - fx) - 2)[0] || '';
          doc.text(clippedName, textX, iy);
        };

        if (left) drawFlavorEntry(left, marginX + 5.5);
        if (right) drawFlavorEntry(right, marginX + 5.5 + halfColW + 6);
        iy += 5.2;
      }
      iy += 1;
    }

    // Especificações (Bolo, Forminhas, Descrição)
    if (wrappedSpecs.length > 0) {
      if (!hasFlavors) {
        doc.setDrawColor(242, 235, 226);
        doc.setLineWidth(0.2);
        doc.line(marginX + 5.5, iy - 1.5, pageW - marginX - 5, iy - 1.5);
        iy += 2;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...TEXT_BODY);
      for (const line of wrappedSpecs) {
        doc.text(line, marginX + 5.5, iy);
        iy += 4.2;
      }
    }

    y += cardH + 3.5;
  }

  y += 3;

  // ============================================================================
  // 4. INVESTIMENTO & CONDIÇÃO DE PAGAMENTO (HARMONIOSO E LIMPO)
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
  const summaryTopH = hasAdjustments ? Math.max(24, 9 + adjustmentRowsCount * 4.8) : 18;
  const depositRowH = hasDepositBox ? 20 : 0;
  const cardRowH = hasCardNote ? 9 : 0;
  const summaryH = summaryTopH + depositRowH + cardRowH + 8;

  ensureSpace(summaryH + 6);

  doc.setFillColor(...CREAM_CARD);
  doc.setDrawColor(...LINE_SUBTLE);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentW, summaryH, 4, 4, 'FD');

  const pad = 6;
  let sy = y + 7.5;

  // Esquerda: Subtotal / Produção especial / Forminhas especiais / Desconto / Entrega (só exibe detalhes quando existem!)
  if (hasAdjustments) {
    const leftValX = marginX + 94;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_BODY);
    doc.text('Subtotal', marginX + pad, sy);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...ESPRESSO);
    doc.text(cleanPdfText(formatCurrency(visibleBreakdown.subtotal)), leftValX, sy, {
      align: 'right',
    });

    let leftY = sy + 4.8;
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
      leftY += 4.8;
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
      leftY += 4.8;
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
      leftY += 4.8;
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
    doc.setFontSize(7.2);
    doc.setTextColor(...GOLD_DARK);
    doc.text('RESUMO', marginX + pad, sy);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_BODY);
    doc.text(
      cleanPdfText(`${quote.items.length} ${quote.items.length === 1 ? 'item' : 'itens'} · Retirada no ateliê`),
      marginX + pad,
      sy + 5.5
    );
  }

  // Direita: Valor Total em destaque serifa
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...GOLD_DARK);
  doc.text('VALOR TOTAL', pageW - marginX - pad, sy - 0.5, { align: 'right' });

  doc.setFont('times', 'bold');
  doc.setFontSize(21);
  doc.setTextColor(...ESPRESSO);
  doc.text(cleanPdfText(formatCurrency(quote.totalAmount)), pageW - marginX - pad, sy + 8, {
    align: 'right',
  });

  sy = y + summaryTopH + 2;

  if (hasDepositBox) {
    const gap = 4;
    const halfW = (contentW - pad * 2 - gap) / 2;
    const boxH = 16.5;

    // Caixa 1: Sinal para Reserva (Espresso elegante)
    doc.setFillColor(...ESPRESSO);
    doc.roundedRect(marginX + pad, sy, halfW, boxH, 3, 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...GOLD_SOFT);
    doc.text(
      cleanPdfText(`SINAL PARA RESERVA (${quote.depositPercent}%)`),
      marginX + pad + 4,
      sy + 5.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(216, 198, 180);
    doc.text('Na confirmação da data', marginX + pad + 4, sy + 11);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...WHITE);
    doc.text(
      cleanPdfText(formatCurrency(quote.depositAmount)),
      marginX + pad + halfW - 4,
      sy + 10.6,
      { align: 'right' }
    );

    // Caixa 2: Saldo Restante (Branca limpa)
    const bx2 = marginX + pad + halfW + gap;
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...LINE_SUBTLE);
    doc.setLineWidth(0.25);
    doc.roundedRect(bx2, sy, halfW, boxH, 3, 3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(
      cleanPdfText(`SALDO RESTANTE (${100 - quote.depositPercent}%)`),
      bx2 + 4,
      sy + 5.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...TEXT_BODY);
    doc.text('Até a véspera da retirada', bx2 + 4, sy + 11);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...ESPRESSO);
    doc.text(
      cleanPdfText(formatCurrency(quote.remainingAmount)),
      bx2 + halfW - 4,
      sy + 10.6,
      { align: 'right' }
    );

    sy += boxH + 4;
  }

  if (hasCardNote) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...TEXT_MUTED);
    const feeTxt =
      quote.passCardFeeToCustomer && cardTotal.feeAmount > 0
        ? ` (taxa ${(quote.cardFeePercent || 4.99).toFixed(2).replace('.', ',')}%)`
        : '';
    const line = quote.enableHalfDeposit
      ? `Pix sem taxa · Cartão de crédito: sinal ${formatCurrency(cardDeposit.grossAmount)} ou total ${formatCurrency(cardTotal.grossAmount)}${feeTxt}`
      : `Pix sem taxa (${formatCurrency(quote.totalAmount)}) · Cartão de crédito: ${formatCurrency(cardTotal.grossAmount)}${feeTxt}`;
    doc.text(cleanPdfText(line), marginX + pad, sy + 2.8);
  }

  y += summaryH + 10;

  // ============================================================================
  // 5. CONDIÇÕES DA ENCOMENDA (GRADE 2x2 LIMPA, SEM CAIXAS PESADAS)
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
    const colGap = 8;
    const colW = (contentW - colGap) / 2;

    // Pré-calcula a primeira linha de blocos para não deixar o título órfão no fim da página!
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.1);
    const firstIsFull = Boolean(infoBlocks[0].fullWidth);
    const firstLeftH =
      doc.splitTextToSize(cleanPdfText(infoBlocks[0].body), firstIsFull ? contentW : colW).length *
      4.1;
    const firstRightH =
      !firstIsFull && infoBlocks[1] && !infoBlocks[1].fullWidth
        ? doc.splitTextToSize(cleanPdfText(infoBlocks[1].body), colW).length * 4.1
        : 0;
    const firstPairH = Math.max(firstLeftH, firstRightH) + 12;

    ensureSpace(14 + firstPairH);

    doc.setFont('times', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...ESPRESSO);
    doc.text('Condições da Encomenda', marginX, y);
    doc.setFillColor(...GOLD);
    doc.rect(marginX, y + 2, 14, 0.7, 'F');
    y += 9;

    const drawCleanInfoColumn = (
      block: { title: string; body: string },
      lines: string[],
      bx: number,
      width: number
    ) => {
      doc.setDrawColor(...LINE_SUBTLE);
      doc.setLineWidth(0.25);
      doc.line(bx, y, bx + width, y);
      doc.setFillColor(...GOLD);
      doc.rect(bx, y - 0.3, 10, 0.6, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...ESPRESSO);
      doc.text(cleanPdfText(block.title), bx, y + 5.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.1);
      doc.setTextColor(...TEXT_BODY);
      let ly = y + 10.2;
      for (const line of lines) {
        doc.text(line, bx, ly);
        ly += 4.1;
      }
    };

    let idx = 0;
    while (idx < infoBlocks.length) {
      const left = infoBlocks[idx];
      if (left.fullWidth) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.1);
        const fullLines = doc.splitTextToSize(cleanPdfText(left.body), contentW);
        const rowH = 7.5 + fullLines.length * 4.1 + 4;
        ensureSpace(rowH);
        drawCleanInfoColumn(left, fullLines, marginX, contentW);
        y += rowH + 2;
        idx += 1;
        continue;
      }

      const nextBlock = infoBlocks[idx + 1];
      const right = nextBlock && !nextBlock.fullWidth ? nextBlock : undefined;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.1);
      const leftLines = doc.splitTextToSize(cleanPdfText(left.body), colW);
      const rightLines = right ? doc.splitTextToSize(cleanPdfText(right.body), colW) : [];

      const maxLines = Math.max(leftLines.length, rightLines.length);
      const rowH = 7.5 + maxLines * 4.1 + 4;

      ensureSpace(rowH);

      drawCleanInfoColumn(left, leftLines, marginX, colW);
      if (right) {
        drawCleanInfoColumn(right, rightLines, marginX + colW + colGap, colW);
        idx += 2;
      } else {
        idx += 1;
      }

      y += rowH + 2;
    }
  }

  // ============================================================================
  // 6. ENCERRAMENTO EDITORIAL (SEM CAIXA VERDE, COM RESPIRO GARANTIDO!)
  // ============================================================================
  if (quote.footerNote?.trim()) {
    doc.setFont('times', 'italic');
    doc.setFontSize(9.5);
    const noteLines = doc.splitTextToSize(cleanPdfText(quote.footerNote), contentW - 20);
    const noteH = noteLines.length * 4.5 + 10;

    ensureSpace(noteH + 4);

    // Pequeno ornamento dourado centralizado
    doc.setFillColor(...GOLD);
    doc.rect(pageW / 2 - 12, y + 2, 24, 0.5, 'F');

    doc.setFont('times', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(...ESPRESSO_MED);
    let ny = y + 8;
    for (const line of noteLines) {
      doc.text(line, pageW / 2, ny, { align: 'center' });
      ny += 4.5;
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
