/**
 * Calcula o valor bruto a cobrar no cartão para que a loja receba exatamente
 * `netAmount` líquido após o desconto da taxa percentual do gateway (gross-up).
 *
 * Exemplo: net = R$ 100,00 com taxa de 4,99% -> bruto = 100 / (1 - 0,0499) = R$ 105,25
 */
export function calculateCardChargeWithFee(
  netAmount: number,
  feePercent: number
): {
  netAmount: number;
  feeAmount: number;
  grossAmount: number;
} {
  const safeNet = Math.max(0, Math.round((Number(netAmount) || 0) * 100) / 100);
  const clampedPercent = Math.max(0, Math.min(30, Number(feePercent) || 0));
  const rate = clampedPercent / 100;

  if (safeNet <= 0 || rate <= 0) {
    return { netAmount: safeNet, feeAmount: 0, grossAmount: safeNet };
  }

  const grossAmount = Math.round((safeNet / (1 - rate)) * 100) / 100;
  const feeAmount = Math.max(0, Math.round((grossAmount - safeNet) * 100) / 100);

  return {
    netAmount: safeNet,
    feeAmount,
    grossAmount,
  };
}
