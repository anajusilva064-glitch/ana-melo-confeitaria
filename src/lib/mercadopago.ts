import crypto from 'crypto';

const MP_API_BASE = 'https://api.mercadopago.com';

let cachedSandboxCheck: { token: string; isSandbox: boolean; checkedAt: number } | null = null;

export function getMercadoPagoConfig() {
  const accessToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
  const publicKey = (process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY || '').trim();
  const webhookSecret = (process.env.MERCADOPAGO_WEBHOOK_SECRET || '').trim();

  const configured = Boolean(accessToken && publicKey);
  const isSandbox =
    accessToken.startsWith('TEST-') || publicKey.startsWith('TEST-');

  return {
    accessToken,
    publicKey,
    webhookSecret,
    configured,
    isSandbox,
  };
}

export async function mpRequest<T = any>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT';
    body?: Record<string, unknown>;
    idempotencyKey?: string;
  } = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const { accessToken } = getMercadoPagoConfig();
  if (!accessToken) {
    throw new Error('MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  if (options.idempotencyKey) {
    headers['X-Idempotency-Key'] = options.idempotencyKey;
  }

  const res = await fetch(`${MP_API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });

  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/**
 * Detecta se o Access Token pertence a uma Conta de Teste (Sandbox) do Mercado Pago,
 * mesmo quando o prefixo do token é `APP_USR-` (padrão novo do portal MP).
 */
export async function detectMercadoPagoSandbox(): Promise<boolean> {
  const { accessToken, isSandbox } = getMercadoPagoConfig();
  if (!accessToken) return false;
  if (isSandbox) return true;

  const now = Date.now();
  if (
    cachedSandboxCheck &&
    cachedSandboxCheck.token === accessToken &&
    now - cachedSandboxCheck.checkedAt < 10 * 60 * 1000
  ) {
    return cachedSandboxCheck.isSandbox;
  }

  try {
    const { ok, data } = await mpRequest<any>('/users/me', { method: 'GET' });
    const detected =
      ok && Array.isArray(data?.tags) && data.tags.includes('test_user');
    cachedSandboxCheck = { token: accessToken, isSandbox: Boolean(detected), checkedAt: now };
    return Boolean(detected);
  } catch {
    return false;
  }
}

export function isMpOrderApproved(orderData: any): boolean {
  const orderStatus = String(orderData?.status || '').toLowerCase();
  const orderDetail = String(orderData?.status_detail || '').toLowerCase();
  const firstPay = orderData?.transactions?.payments?.[0];
  const payStatus = String(firstPay?.status || '').toLowerCase();
  const payDetail = String(firstPay?.status_detail || '').toLowerCase();

  return (
    orderStatus === 'processed' ||
    orderStatus === 'approved' ||
    orderDetail === 'accredited' ||
    payStatus === 'processed' ||
    payStatus === 'approved' ||
    payDetail === 'accredited'
  );
}

export function isMpOrderPending(orderData: any): boolean {
  if (isMpOrderApproved(orderData)) return false;
  const orderStatus = String(orderData?.status || '').toLowerCase();
  const firstPay = orderData?.transactions?.payments?.[0];
  const payStatus = String(firstPay?.status || '').toLowerCase();

  return (
    ['action_required', 'in_process', 'processing', 'pending', 'created', 'queued'].includes(orderStatus) ||
    ['action_required', 'in_process', 'processing', 'pending', 'created', 'queued'].includes(payStatus)
  );
}

/**
 * Gera um token efêmero assinado (HMAC-SHA256) vinculando um `paymentId` à sessão que o criou.
 * Impede que terceiros consultem status ou confirmem pagamentos de outros clientes.
 */
function getPaymentSigningSecret(): string {
  const dedicated = (process.env.PAYMENT_TOKEN_SECRET || '').trim();
  if (dedicated) return dedicated;
  const mpToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (mpToken || sbKey) {
    return crypto
      .createHash('sha256')
      .update(`ana-melo-payment-token-v1:${mpToken}:${sbKey}`)
      .digest('hex');
  }
  return '';
}

export function signPaymentToken(paymentId: string, ttlSeconds = 2 * 60 * 60): string {
  const secret = getPaymentSigningSecret();
  const cleanId = String(paymentId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!secret || !cleanId) return '';
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${cleanId}.${exp}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${exp}.${sig}`;
}

export function verifyPaymentToken(paymentId: string, token: string | null | undefined): boolean {
  const secret = getPaymentSigningSecret();
  const cleanId = String(paymentId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const rawToken = String(token || '').trim();
  if (!secret || !cleanId || !rawToken) return false;

  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0) return false;

  const expStr = rawToken.slice(0, dotIdx);
  const sigHex = rawToken.slice(dotIdx + 1);
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${cleanId}.${expStr}`)
    .digest('hex');

  try {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(sigHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Valida a assinatura criptográfica `x-signature` enviada pelo Webhook do Mercado Pago,
 * incluindo verificação de janela de timestamp (±5 min) contra ataques de replay.
 */
export function verifyMercadoPagoWebhookSignature(params: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
  secret: string;
}): boolean {
  const { xSignature, xRequestId, dataId, secret } = params;
  if (!secret || !xSignature || !dataId) return false;

  const parts: Record<string, string> = {};
  for (const segment of xSignature.split(',')) {
    const [k, v] = segment.split('=');
    if (k && v) parts[k.trim()] = v.trim();
  }

  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;

  // Valida janela temporal (±5 minutos; MP envia ts em segundos ou milissegundos)
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum)) return false;
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
    return false;
  }

  const manifest = `id:${dataId};request-id:${xRequestId || ''};ts:${ts};`;
  const computed = crypto
    .createHmac('sha256', secret)
    .update(manifest)
    .digest('hex');

  try {
    const a = Buffer.from(computed, 'hex');
    const b = Buffer.from(v1, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function translateMpStatusDetail(status?: string, statusDetail?: string): string {
  const s = (status || '').toLowerCase();
  const d = (statusDetail || '').toLowerCase();

  if (s === 'approved' || s === 'processed' || d === 'accredited') {
    return 'Pagamento aprovado com sucesso!';
  }
  if (['in_process', 'processing', 'pending', 'action_required', 'created', 'queued'].includes(s)) {
    return 'Aguardando confirmação do pagamento.';
  }

  switch (d) {
    case 'cc_rejected_insufficient_amount':
    case 'insufficient_amount':
      return 'Saldo ou limite insuficiente no cartão.';
    case 'cc_rejected_bad_filled_card_number':
    case 'bad_filled_card_number':
      return 'Número do cartão incorreto. Verifique os dígitos.';
    case 'cc_rejected_bad_filled_date':
    case 'bad_filled_date':
      return 'Data de validade do cartão incorreta.';
    case 'cc_rejected_bad_filled_security_code':
    case 'bad_filled_security_code':
      return 'Código de segurança (CVV) incorreto.';
    case 'cc_rejected_bad_filled_other':
    case 'bad_filled_other':
      return 'Algum dado do cartão foi preenchido incorretamente.';
    case 'cc_rejected_call_for_authorize':
    case 'call_for_authorize':
      return 'O banco pediu autorização. Libere no app do banco e tente novamente.';
    case 'cc_rejected_card_disabled':
    case 'card_disabled':
      return 'Cartão desativado ou bloqueado para compras online.';
    case 'cc_rejected_duplicated_payment':
    case 'duplicated_payment':
      return 'Pagamento duplicado detectado. Aguarde alguns instantes.';
    case 'cc_rejected_high_risk':
    case 'rejected_by_high_risk':
    case 'high_risk':
      return 'Pagamento recusado por segurança. Tente outro cartão ou pague via Pix.';
    case 'cc_rejected_max_attempts':
    case 'max_attempts':
      return 'Limite de tentativas excedido para este cartão. Tente outro cartão ou Pix.';
    default:
      return 'Pagamento não aprovado pelo emissor do cartão. Tente outro cartão ou pague via Pix.';
  }
}
