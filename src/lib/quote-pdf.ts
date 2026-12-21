import { jsPDF } from 'jspdf';
import { PublicQuoteData } from '@/types';
import { QuoteStoreBrand } from '@/components/QuoteProposalDocument';
import { formatDateBR, isQuoteExpired } from '@/lib/quotes';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import { formatCurrency } from '@/lib/utils';

// Paleta Editorial Ana Melo Confeitaria (RGB)
const ESPRESSO: [number, number, number] = [36, 18, 8];
const ESPRESSO_SOFT: [number, number, number] = [74, 42, 24];
const GOLD: [number, number, number] = [198, 146, 85];
const GOLD_DARK: [number, number, number] = [155, 107, 54];
const GOLD_LIGHT: [number, number, number] = [221, 169, 109];
const PARCHMENT: [number, number, number] = [250, 247, 242];
const PARCHMENT_WARM: [number, number, number] = [248, 241, 232];
const BORDER: [number, number, number] = [232, 219, 204];
const TEXT_MUTED: [number, number, number] = [106, 85, 69];
const TEXT_SOFT: [number, number, number] = [142, 119, 101];
const EMERALD_BG: [number, number, number] = [236, 253, 245];
const EMERALD_TEXT: [number, number, number] = [6, 95, 70];
const WHITE: [number, number, number] = [255, 255, 255];

/** Normaliza caracteres fora do WinAnsi (travessões, aspas tipográficas, emojis) para renderização impecável no jsPDF */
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

function buildSafeFileName(quote: Pick<PublicQuoteData, 'quoteNumber' | 'customerName'>): string {
  const safeClient = (quote.customerName || 'Cliente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const safeNum = (quote.quoteNumber || 'ORC').replace(/[^a-zA-Z0-9-]+/g, '-');
  return `Orcamento-${safeNum}${safeClient ? `-${safeClient}` : ''}.pdf`;
}

/** Carrega `/logo.png` recortada em círculo perfeito com aro dourado via canvas */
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

    // Fundo circular creme
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#FAF7F2';
    ctx.fill();
    ctx.clip();

    // Cover crop
    const scale = Math.max(size / img.width, size / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    ctx.restore();

    // Aro dourado fino
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#DDA96D';
    ctx.lineWidth = 6;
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
  const marginX = 15;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 16;

  const logoDataUrl = await loadCircularLogoDataUrl();
  const expired = isQuoteExpired(quote);
  const createdDateStr = quote.createdAt ? quote.createdAt.slice(0, 10) : '';

  const drawPageFooter = (pageNum: number, totalPages: number) => {
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_SOFT);

    const leftFooter = cleanPdfText(
      [store.storeName, store.whatsapp, store.instagram, store.publicAddressText || 'Umuarama - PR']
        .filter(Boolean)
        .join('  ·  ')
    );
    doc.text(leftFooter, marginX, pageH - 7.5);
    doc.text(
      cleanPdfText(`${quote.quoteNumber}  ·  Página ${pageNum} de ${totalPages}`),
      pageW - marginX,
      pageH - 7.5,
      { align: 'right' }
    );
  };

  let y = 0;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      // Barra discreta no topo das páginas seguintes
      doc.setFillColor(...ESPRESSO);
      doc.rect(0, 0, pageW, 10, 'F');
      doc.setFillColor(...GOLD);
      doc.rect(0, 10, pageW, 0.7, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...GOLD_LIGHT);
      doc.text(cleanPdfText(store.storeName.toUpperCase()), marginX, 6.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...WHITE);
      doc.text(
        cleanPdfText(`${quote.quoteNumber} · ${quote.customerName}`),
        pageW - marginX,
        6.5,
        { align: 'right' }
      );
      y = 18;
    }
  };

  // ============================================================================
  // 1. CABEÇALHO EDITORIAL FULL-BLEED (ZERO MARGEM DE NAVEGADOR!)
  // ============================================================================
  const headerH = 40;
  doc.setFillColor(...ESPRESSO);
  doc.rect(0, 0, pageW, headerH, 'F');

  // Filete dourado elegante abaixo do cabeçalho
  doc.setFillColor(...GOLD);
  doc.rect(0, headerH, pageW, 1.1, 'F');

  let titleStartX = marginX;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', marginX, 8, 24, 24);
    titleStartX = marginX + 29;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...GOLD_LIGHT);
  doc.text('PROPOSTA DE ORÇAMENTO', titleStartX, 14.5);

  doc.setFont('times', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...WHITE);
  doc.text(cleanPdfText(store.storeName || 'Ana Melo Confeitaria'), titleStartX, 22);

  if (store.tagline) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(225, 206, 188);
    const tagLines = doc.splitTextToSize(cleanPdfText(store.tagline), 92);
    doc.text(tagLines.slice(0, 2), titleStartX, 27.5);
  }

  // Badge da proposta no canto superior direito
  const badgeW = 42;
  const badgeX = pageW - marginX - badgeW;
  doc.setFillColor(54, 30, 16);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.3);
  doc.roundedRect(badgeX, 10, badgeW, 7.5, 3.5, 3.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...GOLD_LIGHT);
  doc.text(cleanPdfText(quote.quoteNumber), badgeX + badgeW / 2, 14.8, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(218, 198, 180);
  if (createdDateStr) {
    doc.text(cleanPdfText(`Emitido em ${formatDateBR(createdDateStr)}`), pageW - marginX, 23.5, {
      align: 'right',
    });
  }
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(expired ? 253 : 255, expired ? 224 : 255, expired ? 71 : 255);
  doc.text(
    cleanPdfText(
      expired
        ? `Validade encerrada em ${formatDateBR(quote.validUntil)}`
        : `Válido até ${formatDateBR(quote.validUntil)}`
    ),
    pageW - marginX,
    29,
    { align: 'right' }
  );

  y = headerH + 10;

  // ============================================================================
  // 2. APRESENTAÇÃO & DADOS DO EVENTO
  // ============================================================================
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...GOLD_DARK);
  doc.text('PREPARADO ESPECIALMENTE PARA', marginX, y);
  y += 6.5;

  doc.setFont('times', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...ESPRESSO);
  doc.text(cleanPdfText(quote.customerName || 'Cliente'), marginX, y);
  y += 5.5;

  if (quote.introMessage?.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(...TEXT_MUTED);
    const introLines = doc.splitTextToSize(cleanPdfText(quote.introMessage), contentW);
    doc.text(introLines, marginX, y);
    y += introLines.length * 4.3 + 4;
  } else {
    y += 2;
  }

  // 4 cards de resumo do evento
  const eventCards = [
    { label: 'OCASIÃO', value: quote.eventLabel?.trim() || 'Encomenda Especial' },
    { label: 'DATA DO EVENTO', value: quote.eventDate ? formatDateBR(quote.eventDate) : 'A combinar' },
    { label: 'HORÁRIO', value: quote.eventTime || 'A combinar' },
    {
      label: quote.guestCount ? 'CONVIDADOS' : 'RECEBIMENTO',
      value: quote.guestCount
        ? `${quote.guestCount} pessoas`
        : quote.deliveryType === 'delivery'
        ? 'Entrega'
        : 'Retirada no ateliê',
    },
  ];

  const cardGap = 3;
  const cardW = (contentW - cardGap * 3) / 4;
  const cardH = 15.5;

  eventCards.forEach((card, i) => {
    const cx = marginX + i * (cardW + cardGap);
    doc.setFillColor(...PARCHMENT);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.25);
    doc.roundedRect(cx, y, cardW, cardH, 3, 3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...TEXT_SOFT);
    doc.text(cleanPdfText(card.label), cx + 3.2, y + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...ESPRESSO);
    const valLines = doc.splitTextToSize(cleanPdfText(card.value), cardW - 6.4);
    doc.text(valLines[0] || '', cx + 3.2, y + 11.2);
  });

  y += cardH + 8;

  // ============================================================================
  // 3. TABELA DE ITENS SELECIONADOS
  // ============================================================================
  ensureSpace(22);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...GOLD_DARK);
  doc.text('DETALHAMENTO DO PEDIDO', marginX, y);
  y += 5.5;

  doc.setFont('times', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...ESPRESSO);
  doc.text('Itens selecionados', marginX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_SOFT);
  doc.text(
    cleanPdfText(`${quote.items.length} ${quote.items.length === 1 ? 'item' : 'itens'}`),
    pageW - marginX,
    y,
    { align: 'right' }
  );
  y += 4;

  // Cabeçalho da tabela
  const colDescW = contentW * 0.56;
  const colQtyX = marginX + colDescW + 14;
  const colUnitX = marginX + colDescW + 44;
  const colSubX = pageW - marginX - 3.5;

  const drawTableHeader = () => {
    doc.setFillColor(...PARCHMENT_WARM);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, y, contentW, 8, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...TEXT_SOFT);
    doc.text('DESCRIÇÃO', marginX + 3.5, y + 5.2);
    doc.text('QTD.', colQtyX, y + 5.2, { align: 'center' });
    doc.text('VALOR UNIT.', colUnitX, y + 5.2, { align: 'right' });
    doc.text('SUBTOTAL', colSubX, y + 5.2, { align: 'right' });
    y += 9.5;
  };

  drawTableHeader();

  for (let idx = 0; idx < quote.items.length; idx++) {
    const item = quote.items[idx];
    const detailLines: string[] = [];

    if (item.description?.trim()) {
      detailLines.push(item.description.trim());
    }
    if (item.customDetails) {
      if (item.customDetails.selectedFlavors?.length) {
        detailLines.push(`Sabores: ${item.customDetails.selectedFlavors.join(' · ')}`);
      }
      if (item.customDetails.wrapperType) {
        detailLines.push(`Forminhas: ${item.customDetails.wrapperType}`);
      }
      if (item.customDetails.size) {
        detailLines.push(`Tamanho: ${item.customDetails.size}`);
      }
      if (item.customDetails.dough) {
        detailLines.push(`Massa: ${item.customDetails.dough}`);
      }
      if (item.customDetails.fillings?.length) {
        detailLines.push(`Recheios: ${item.customDetails.fillings.join(' + ')}`);
      }
      if (item.customDetails.topping) {
        detailLines.push(`Cobertura: ${item.customDetails.topping}`);
      }
      if (item.customDetails.extras?.length) {
        detailLines.push(`Adicionais: ${item.customDetails.extras.join(', ')}`);
      }
      if (item.customDetails.cakeMessage) {
        detailLines.push(`Frase/Topo: "${item.customDetails.cakeMessage}"`);
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    const titleWrapped = doc.splitTextToSize(cleanPdfText(item.title), colDescW - 4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const detailsWrapped: string[] = [];
    for (const dLine of detailLines) {
      const split = doc.splitTextToSize(cleanPdfText(dLine), colDescW - 4);
      detailsWrapped.push(...split);
    }

    const rowHeight = Math.max(
      11,
      titleWrapped.length * 4.3 + (detailsWrapped.length > 0 ? detailsWrapped.length * 3.7 + 1.5 : 0) + 5
    );

    if (y + rowHeight > bottomLimit) {
      ensureSpace(rowHeight + 12);
      drawTableHeader();
    }

    // Zebra sutil
    if (idx % 2 === 1) {
      doc.setFillColor(253, 251, 248);
      doc.rect(marginX, y - 1, contentW, rowHeight, 'F');
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(...ESPRESSO);
    doc.text(titleWrapped, marginX + 3.5, y + 3.8);

    if (detailsWrapped.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...TEXT_MUTED);
      doc.text(detailsWrapped, marginX + 3.5, y + 3.8 + titleWrapped.length * 4.2 + 0.6);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(cleanPdfText(`${item.quantity} ${item.unitLabel}`), colQtyX, y + 3.8, {
      align: 'center',
    });
    doc.text(cleanPdfText(formatCurrency(item.unitPrice)), colUnitX, y + 3.8, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...ESPRESSO);
    doc.text(cleanPdfText(formatCurrency(item.totalPrice)), colSubX, y + 3.8, { align: 'right' });

    y += rowHeight;
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.2);
    doc.line(marginX, y - 1, pageW - marginX, y - 1);
  }

  y += 6;

  // ============================================================================
  // 4. RESUMO FINANCEIRO & DIVISÃO DE SINAL (50% + 50%)
  // ============================================================================
  const cardTotal = quote.passCardFeeToCustomer
    ? calculateCardChargeWithFee(quote.totalAmount, quote.cardFeePercent || 4.99)
    : { netAmount: quote.totalAmount, feeAmount: 0, grossAmount: quote.totalAmount };
  const cardDeposit = quote.passCardFeeToCustomer
    ? calculateCardChargeWithFee(quote.depositAmount, quote.cardFeePercent || 4.99)
    : { netAmount: quote.depositAmount, feeAmount: 0, grossAmount: quote.depositAmount };

  const hasDepositBox = quote.enableHalfDeposit && quote.totalAmount > 0;
  const hasCardInfo = quote.showCardOption && quote.totalAmount > 0;
  const summaryBoxH = 24 + (hasDepositBox ? 22 : 0) + (hasCardInfo ? 11 : 0);

  ensureSpace(summaryBoxH + 4);

  doc.setFillColor(...PARCHMENT);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentW, summaryBoxH, 4, 4, 'FD');

  const innerPad = 5.5;
  let sy = y + 6.5;

  // Esquerda: subtotal / desconto / entrega
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('Subtotal dos itens:', marginX + innerPad, sy);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...ESPRESSO);
  doc.text(cleanPdfText(formatCurrency(quote.subtotal)), marginX + 68, sy, { align: 'right' });

  let leftSubY = sy + 4.8;
  if (quote.discountAmount > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...EMERALD_TEXT);
    doc.text(
      cleanPdfText(
        `Desconto especial${quote.discountType === 'percent' ? ` (${quote.discountValue}%)` : ''}:`
      ),
      marginX + innerPad,
      leftSubY
    );
    doc.setFont('helvetica', 'bold');
    doc.text(cleanPdfText(`- ${formatCurrency(quote.discountAmount)}`), marginX + 68, leftSubY, {
      align: 'right',
    });
    leftSubY += 4.8;
  }

  if (quote.deliveryType === 'delivery') {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Taxa de entrega:', marginX + innerPad, leftSubY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...ESPRESSO);
    doc.text(
      cleanPdfText(quote.deliveryFee > 0 ? formatCurrency(quote.deliveryFee) : 'Cortesia'),
      marginX + 68,
      leftSubY,
      { align: 'right' }
    );
  }

  // Direita: Investimento Total
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...GOLD_DARK);
  doc.text('INVESTIMENTO TOTAL', pageW - marginX - innerPad, sy - 0.5, { align: 'right' });

  doc.setFont('times', 'bold');
  doc.setFontSize(21);
  doc.setTextColor(...ESPRESSO);
  doc.text(cleanPdfText(formatCurrency(quote.totalAmount)), pageW - marginX - innerPad, sy + 8.5, {
    align: 'right',
  });

  sy = y + 21;

  if (hasDepositBox) {
    const halfGap = 3.5;
    const halfW = (contentW - innerPad * 2 - halfGap) / 2;
    const boxH = 17.5;

    // Caixa 1: Sinal (Escura)
    doc.setFillColor(...ESPRESSO);
    doc.roundedRect(marginX + innerPad, sy, halfW, boxH, 3, 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...GOLD_LIGHT);
    doc.text(
      cleanPdfText(`1ª ETAPA · RESERVA DA DATA (${quote.depositPercent}%)`),
      marginX + innerPad + 3.5,
      sy + 5.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(220, 204, 188);
    doc.text('Pago na confirmação para travar a agenda', marginX + innerPad + 3.5, sy + 10.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...WHITE);
    doc.text(
      cleanPdfText(formatCurrency(quote.depositAmount)),
      marginX + innerPad + halfW - 3.5,
      sy + 11.2,
      { align: 'right' }
    );

    // Caixa 2: Restante (Branca)
    const box2X = marginX + innerPad + halfW + halfGap;
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.25);
    doc.roundedRect(box2X, sy, halfW, boxH, 3, 3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...TEXT_SOFT);
    doc.text(
      cleanPdfText(`2ª ETAPA · RESTANTE (${100 - quote.depositPercent}%)`),
      box2X + 3.5,
      sy + 5.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('Acertado até a véspera da retirada', box2X + 3.5, sy + 10.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...ESPRESSO);
    doc.text(
      cleanPdfText(formatCurrency(quote.remainingAmount)),
      box2X + halfW - 3.5,
      sy + 11.2,
      { align: 'right' }
    );

    sy += boxH + 4;
  }

  if (hasCardInfo) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...TEXT_MUTED);
    const pixLine = quote.enableHalfDeposit
      ? `Pix sem taxa: Sinal ${formatCurrency(quote.depositAmount)} · Total ${formatCurrency(
          quote.totalAmount
        )}`
      : `Pix sem taxa: ${formatCurrency(quote.totalAmount)}`;

    const feeNote =
      quote.passCardFeeToCustomer && cardTotal.feeAmount > 0
        ? ` (inclui taxa de ${(quote.cardFeePercent || 4.99).toFixed(2).replace('.', ',')}%)`
        : ' (sem acréscimo)';
    const cardLine = quote.enableHalfDeposit
      ? `Cartão de crédito: Sinal ${formatCurrency(cardDeposit.grossAmount)} · Total ${formatCurrency(
          cardTotal.grossAmount
        )}${feeNote}`
      : `Cartão de crédito: ${formatCurrency(cardTotal.grossAmount)}${feeNote}`;

    doc.text(cleanPdfText(pixLine), marginX + innerPad, sy + 2.5);
    doc.text(cleanPdfText(cardLine), marginX + innerPad, sy + 6.5);
  }

  y += summaryBoxH + 9;

  // ============================================================================
  // 5. COMO FUNCIONA SUA ENCOMENDA (4 BLOCOS EXPLICATIVOS)
  // ============================================================================
  const locationDisplay =
    quote.deliveryType === 'delivery'
      ? quote.deliveryAddress?.trim() || 'Entrega no local combinado'
      : store.address?.trim() || `Retirada no ateliê · ${store.publicAddressText || 'Umuarama - PR'}`;

  const infoBlocks: Array<{ title: string; body: string }> = [
    ...(quote.reservationTerms?.trim()
      ? [{ title: 'Reserva da Data', body: quote.reservationTerms.trim() }]
      : []),
    ...(quote.paymentTerms?.trim()
      ? [{ title: 'Formas de Pagamento', body: quote.paymentTerms.trim() }]
      : []),
    ...(quote.pickupCareTerms?.trim()
      ? [
          {
            title: 'Retirada, Transporte & Conservação',
            body: `${quote.pickupCareTerms.trim()}\nLocal: ${locationDisplay}`,
          },
        ]
      : []),
    ...(quote.cancellationTerms?.trim()
      ? [{ title: 'Alterações & Cancelamento', body: quote.cancellationTerms.trim() }]
      : []),
  ];

  if (infoBlocks.length > 0) {
    ensureSpace(26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...GOLD_DARK);
    doc.text('TRANSPARÊNCIA E CUIDADO EM CADA DETALHE', marginX, y);
    y += 5.5;

    doc.setFont('times', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...ESPRESSO);
    doc.text('Como funciona sua encomenda', marginX, y);
    y += 5;

    const colGap = 4;
    const colW = (contentW - colGap) / 2;

    for (let i = 0; i < infoBlocks.length; i += 2) {
      const leftBlock = infoBlocks[i];
      const rightBlock = infoBlocks[i + 1];

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const leftLines = doc.splitTextToSize(cleanPdfText(leftBlock.body), colW - 8);
      const rightLines = rightBlock
        ? doc.splitTextToSize(cleanPdfText(rightBlock.body), colW - 8)
        : [];

      const maxLines = Math.max(leftLines.length, rightLines.length);
      const blockH = Math.max(20, 11 + maxLines * 3.7);

      ensureSpace(blockH + 4);

      const drawInfoCard = (block: { title: string; body: string }, lines: string[], bx: number) => {
        doc.setFillColor(...PARCHMENT);
        doc.setDrawColor(...BORDER);
        doc.setLineWidth(0.25);
        doc.roundedRect(bx, y, colW, blockH, 3, 3, 'FD');

        // Marcador dourado fino à esquerda do título
        doc.setFillColor(...GOLD);
        doc.roundedRect(bx + 3.5, y + 4.3, 1.4, 3.6, 0.7, 0.7, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.6);
        doc.setTextColor(...ESPRESSO_SOFT);
        doc.text(cleanPdfText(block.title), bx + 6.5, y + 7.2);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.9);
        doc.setTextColor(...TEXT_MUTED);
        doc.text(lines, bx + 4, y + 12);
      };

      drawInfoCard(leftBlock, leftLines, marginX);
      if (rightBlock) {
        drawInfoCard(rightBlock, rightLines, marginX + colW + colGap);
      }

      y += blockH + 3.5;
    }
  }

  // ============================================================================
  // 6. MENSAGEM FINAL ACOLHEDORA
  // ============================================================================
  if (quote.footerNote?.trim()) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    const noteLines = doc.splitTextToSize(cleanPdfText(quote.footerNote), contentW - 14);
    const noteH = noteLines.length * 4 + 9;
    ensureSpace(noteH + 4);

    doc.setFillColor(...EMERALD_BG);
    doc.setDrawColor(167, 243, 208);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, y + 2, contentW, noteH, 3, 3, 'FD');

    doc.setTextColor(...EMERALD_TEXT);
    doc.text(noteLines, pageW / 2, y + 7.5, { align: 'center' });
    y += noteH + 4;
  }

  // Rodapé em todas as páginas
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooter(p, totalPages);
  }

  return { doc, fileName: buildSafeFileName(quote) };
}

/** Baixa diretamente o arquivo `.pdf` no computador/celular (sem diálogo de impressão do navegador) */
export async function downloadQuotePdf(
  quote: PublicQuoteData,
  store: QuoteStoreBrand
): Promise<string> {
  const { doc, fileName } = await generateQuotePdfDocument(quote, store);
  doc.save(fileName);
  return fileName;
}

/** Gera o PDF em Base64 para envio automático direto como documento anexo pela API do WhatsApp */
export async function buildQuotePdfBase64(
  quote: PublicQuoteData,
  store: QuoteStoreBrand
): Promise<{ base64: string; fileName: string }> {
  const { doc, fileName } = await generateQuotePdfDocument(quote, store);
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.includes(',') ? dataUri.split(',')[1] || '' : dataUri;
  return { base64, fileName };
}
