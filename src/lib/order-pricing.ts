import { initialCustomOptions, initialProducts } from '@/lib/mock-data';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import { OrderItem } from '@/types';

const productsById = new Map(initialProducts.map((p) => [p.id, p]));
const customOptionsByName = new Map(
  initialCustomOptions.map((o) => [o.name.toLowerCase(), o])
);

const MIN_UNIT_PRICE_BY_SWEET_LINE = {
  traditional: 1.4,
  gourmet: 1.8,
  fine: 3.5,
};

function estimateMinimumUnitPriceForCustomItem(item: OrderItem): number {
  const prod = productsById.get(item.productId);
  const nameLower = (item.productName || '').toLowerCase();
  const details = item.customDetails;

  // Caso 1: Doces personalizados com lista de sabores e quantidades (ex: "50x Ninho com Nutella")
  if (details?.selectedFlavors && details.selectedFlavors.length > 0) {
    let flavorsTotal = 0;
    let totalUnits = 0;

    for (const flv of details.selectedFlavors) {
      const match = flv.match(/^(\d+)\s*x\s+(.+)$/i);
      const qty = match ? parseInt(match[1], 10) : 25;
      const flavorName = (match ? match[2] : flv).trim().toLowerCase();
      const opt = customOptionsByName.get(flavorName);

      let unit = MIN_UNIT_PRICE_BY_SWEET_LINE.traditional;
      if (opt?.type === 'sweet_fine') {
        unit = opt.extraPrice > 0 ? opt.extraPrice : MIN_UNIT_PRICE_BY_SWEET_LINE.fine;
      } else if (opt?.type === 'sweet_gourmet') {
        unit = MIN_UNIT_PRICE_BY_SWEET_LINE.gourmet;
      } else if (opt?.type === 'sweet_traditional') {
        unit = MIN_UNIT_PRICE_BY_SWEET_LINE.traditional;
      }

      flavorsTotal += qty * unit;
      totalUnits += qty;
    }

    if (totalUnits > 0 && flavorsTotal > 0) {
      return Math.round(flavorsTotal * 100) / 100;
    }
  }

  // Caso 2: Bolo personalizado — base mínima do catálogo + acréscimo de tamanho se informado
  if (prod?.productType === 'cake' || nameLower.includes('bolo')) {
    const basePrice = prod ? prod.price : 50;
    let extra = 0;
    if (details?.size) {
      const sizeOpt = customOptionsByName.get(details.size.toLowerCase());
      if (sizeOpt) extra += sizeOpt.extraPrice;
    }
    return Math.round((basePrice + extra) * 100) / 100;
  }

  // Caso 3: Produto direto do cardápio
  if (prod) {
    return prod.price;
  }

  // Produto customizado cadastrado posteriormente pelo admin no localStorage/cardápio:
  // exige valor positivo razoável (>= R$ 1,00)
  return 1.0;
}

export type PriceValidationResult =
  | {
      valid: true;
      subtotal: number;
      deliveryFee: number;
      grandTotal: number;
      expectedPayNow: number;
      expectedCardGross: number;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Valida no servidor os itens, quantidades (bloqueia <= 0, decimais ou abuso)
 * e preço mínimo real do cardápio, impedindo manipulação de preço no navegador.
 */
export function validateOrderItemsAndAmount(params: {
  items: unknown;
  deliveryFee?: unknown;
  isHalfDeposit?: boolean;
  submittedAmount: number;
  isCard?: boolean;
  passCardFee?: boolean;
  cardFeePercent?: number;
}): PriceValidationResult {
  const { items, isHalfDeposit = false, submittedAmount, isCard = false } = params;

  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, error: 'Carrinho vazio ou itens inválidos.' };
  }
  if (items.length > 50) {
    return { valid: false, error: 'Número máximo de itens por pedido excedido.' };
  }

  let serverMinSubtotal = 0;
  let declaredSubtotal = 0;

  for (const raw of items) {
    const item = raw as Partial<OrderItem>;
    const qty = Number(item?.quantity);
    const unitPrice = Number(item?.unitPrice);
    const totalPrice = Number(item?.totalPrice);

    if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
      return {
        valid: false,
        error: 'Quantidade inválida detectada em um item do pedido.',
      };
    }

    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || !Number.isFinite(totalPrice) || totalPrice <= 0) {
      return {
        valid: false,
        error: 'Valor unitário inválido detectado em um item do pedido.',
      };
    }

    const expectedLineDeclared = Math.round(unitPrice * qty * 100) / 100;
    if (Math.abs(expectedLineDeclared - totalPrice) > 0.05) {
      return {
        valid: false,
        error: 'Divergência no subtotal de um item do carrinho.',
      };
    }

    const minUnit = estimateMinimumUnitPriceForCustomItem(item as OrderItem);
    // Tolerância de 1 centavo para arredondamentos
    if (unitPrice + 0.01 < minUnit) {
      return {
        valid: false,
        error: `Preço abaixo do valor oficial do cardápio para "${item.productName || 'item'}".`,
      };
    }

    serverMinSubtotal += minUnit * qty;
    declaredSubtotal += totalPrice;
  }

  const deliveryFee = Math.max(0, Math.round((Number(params.deliveryFee) || 0) * 100) / 100);
  if (deliveryFee > 500) {
    return { valid: false, error: 'Taxa de entrega inválida.' };
  }

  const grandTotal = Math.round((Math.max(declaredSubtotal, serverMinSubtotal) + deliveryFee) * 100) / 100;
  const expectedPayNow = isHalfDeposit
    ? Math.round((grandTotal / 2) * 100) / 100
    : grandTotal;

  const feePercent = Math.max(0, Math.min(30, Number(params.cardFeePercent) || 0));
  const expectedCardGross =
    isCard && params.passCardFee && feePercent > 0
      ? calculateCardChargeWithFee(expectedPayNow, feePercent).grossAmount
      : expectedPayNow;

  const targetExpected = isCard ? expectedCardGross : expectedPayNow;
  const cleanSubmitted = Math.round((Number(submittedAmount) || 0) * 100) / 100;

  // Nunca permite pagar menos do que o calculado no servidor
  if (cleanSubmitted <= 0 || cleanSubmitted + 0.05 < targetExpected) {
    return {
      valid: false,
      error: 'O valor enviado para pagamento não corresponde ao valor oficial do pedido.',
    };
  }

  return {
    valid: true,
    subtotal: Math.round(declaredSubtotal * 100) / 100,
    deliveryFee,
    grandTotal,
    expectedPayNow,
    expectedCardGross,
  };
}
