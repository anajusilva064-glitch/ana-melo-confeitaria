import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';
import { Ingredient, TransactionPaymentMethod } from '@/types';
import {
  ReceiptScanIngredientInput,
  ReceiptScanItemOutput,
  ReceiptScanResult,
  normalizeReceiptAliasKey,
} from '@/lib/receipt-scanner';

const MAX_IMAGE_DATA_URL_LENGTH = 7 * 1024 * 1024; // ~5 MB binary in base64
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const VALID_UNITS = new Set<Ingredient['unit']>(['g', 'kg', 'ml', 'l', 'un']);
const VALID_PAYMENT_METHODS = new Set<TransactionPaymentMethod>([
  'pix',
  'debit',
  'credit',
  'cash',
  'boleto',
  'transfer',
]);

const GEMINI_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
];

const round2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_MIME_TYPES.has(mimeType)) return null;
  const base64 = match[2].replace(/\s+/g, '');
  if (!base64 || base64.length < 100) return null;
  return { mimeType, base64 };
}

function sanitizeYmd(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (year < 2020 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function buildReceiptPrompt(
  ingredients: ReceiptScanIngredientInput[],
  aliases: Record<string, string>
): string {
  const ingLines = ingredients
    .slice(0, 250)
    .map(
      (i) =>
        `- id="${i.id}" | nome="${i.name}" | unidade="${i.unit}" | embalagem=${i.packageQuantity}${i.unit} | ultimoPreco=R$${round2(i.packageCost)}`
    )
    .join('\n');

  const aliasLines = Object.entries(aliases)
    .slice(0, 150)
    .map(([rawKey, ingId]) => `- "${rawKey}" => id="${ingId}"`)
    .join('\n');

  return `Você é um especialista em leitura de cupons fiscais (NFC-e) e notinhas de supermercado/atacadão brasileiro para uma confeitaria artesanal (Ana Melo Confeitaria).

Analise a imagem da notinha fiscal/cupom anexada e extraia os dados em JSON válido seguindo EXATAMENTE o esquema abaixo:
{
  "supplier": "Nome curto do mercado/loja ou null",
  "date": "YYYY-MM-DD ou null",
  "paymentMethod": "pix" | "debit" | "credit" | "cash" | "boleto" | "transfer" | null,
  "totalAmount": 0.00,
  "items": [
    {
      "rawName": "TEXTO EXATO ABREVIADO IMPRESSO NA NOTINHA",
      "decodedName": "Nome completo legível em português (decifrando abreviações brasileiras)",
      "matchedIngredientId": "id exato da lista de insumos cadastrados ou null",
      "confidence": "high" | "medium" | "low",
      "packagesCount": 1,
      "packageQuantity": 395,
      "unit": "g" | "kg" | "ml" | "l" | "un",
      "packageCost": 5.89,
      "totalCost": 5.89,
      "isLikelyIngredient": true
    }
  ]
}

REGRAS IMPORTANTES:
1. Decifre abreviações típicas de cupom brasileiro (ex: "L COND MOC 395G" -> "Leite Condensado Moça 395g", "CR LEITE PIRAC 200G" -> "Creme de Leite Piracanjuba 200g", "CHOC GAR AO L 1KG" -> "Chocolate Garoto Ao Leite 1kg", "ACUC CRIST 5KG" -> "Açúcar Cristal 5kg", "MANT S/SAL 200G" -> "Manteiga Sem Sal 200g", "FAR TRIG 1KG" -> "Farinha de Trigo 1kg", "EMB FORMINHA" -> "Forminhas").
2. Compare cada item com os INSUMOS JÁ CADASTRADOS abaixo. Se for claramente o mesmo insumo (mesmo de marca diferente quando o insumo cadastrado for genérico, ex: "Leite Condensado"), preencha "matchedIngredientId" com o id EXATO da lista. Se tiver dúvida, use confidence "medium" ou deixe null. NUNCA invente um id que não esteja na lista!
3. Quando o item corresponder a um insumo cadastrado, prefira usar a mesma unidade ("unit") do insumo cadastrado e informe "packageQuantity" de acordo com o peso/volume impresso (ou a embalagem do insumo cadastrado se não estiver impresso).
4. Para itens comprados em várias unidades (ex: "6 UN x 5,49 = 32,94"), coloque packagesCount=6, packageCost=5.49, totalCost=32.94. Para itens a granel/peso (ex: "1,250 KG x 24,00 = 30,00"), coloque packagesCount=1, packageQuantity=1250 (se unit="g") ou 1.25 (se unit="kg"), packageCost=30.00, totalCost=30.00.
5. Marque "isLikelyIngredient": false para itens que claramente NÃO são insumos nem embalagens de confeitaria (ex: sacola plástica, itens de limpeza pessoal, carnes/almoço pessoal, bebidas alcoólicas não culinárias). Não inclua linhas de subtotal, troco ou impostos como itens.
6. Use sempre ponto decimal nos números (ex: 12.90). Se o cupom tiver desconto no item, use o valor líquido pago no totalCost.

INSUMOS JÁ CADASTRADOS NO ESTOQUE:
${ingLines || '(nenhum insumo cadastrado ainda)'}

APELIDOS JÁ ENSINADOS PELO USUÁRIO (têm prioridade máxima):
${aliasLines || '(nenhum apelido salvo ainda)'}`;
}

async function callGeminiVision(params: {
  apiKey: string;
  mimeType: string;
  base64: string;
  prompt: string;
}): Promise<{ rawJson: Record<string, unknown>; modelUsed: string }> {
  let lastError = 'Falha ao consultar a IA de leitura.';

  for (const model of GEMINI_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      params.apiKey
    )}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35_000);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: params.prompt },
                {
                  inline_data: {
                    mime_type: params.mimeType,
                    data: params.base64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const apiMsg =
          typeof data?.error?.message === 'string'
            ? data.error.message
            : `HTTP ${res.status}`;
        lastError = `${model}: ${apiMsg}`;
        // Se for chave inválida (400/403 com API key invalid), falha imediatamente sem tentar fallback
        if (res.status === 400 && /api key/i.test(apiMsg)) {
          throw new Error('Chave GEMINI_API_KEY inválida. Verifique a chave configurada no .env.local / Vercel.');
        }
        continue;
      }

      const textPart: string =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p?.text || '')
          .join('') || '';

      if (!textPart.trim()) {
        lastError = `${model} retornou resposta vazia.`;
        continue;
      }

      const cleaned = textPart
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object') {
        return { rawJson: parsed as Record<string, unknown>, modelUsed: model };
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('GEMINI_API_KEY')) {
        throw err;
      }
      lastError = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error(lastError);
}

export async function POST(req: Request) {
  const rl = checkRateLimit({
    req,
    keyPrefix: 'receipt-scan',
    limit: 25,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) return rl.response;

  try {
    await headers();
    const auth = await verifyAdminRequest(req);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Chave GEMINI_API_KEY não configurada no servidor. Adicione GEMINI_API_KEY no arquivo .env.local (local) e nas variáveis da Vercel (produção).',
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body.imageDataUrl !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Envie a imagem da notinha para leitura.' },
        { status: 400 }
      );
    }

    if (body.imageDataUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
      return NextResponse.json(
        { success: false, error: 'A imagem enviada é muito grande. Tente novamente com uma foto menor.' },
        { status: 413 }
      );
    }

    const parsedImg = parseDataUrl(body.imageDataUrl);
    if (!parsedImg) {
      return NextResponse.json(
        { success: false, error: 'Formato de imagem inválido. Use JPG, PNG ou WebP.' },
        { status: 400 }
      );
    }

    const rawIngredients: unknown[] = Array.isArray(body.ingredients) ? body.ingredients : [];
    const ingredients: ReceiptScanIngredientInput[] = rawIngredients
      .slice(0, 300)
      .filter((x: unknown): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x: Record<string, unknown>): ReceiptScanIngredientInput => ({
        id: String(x.id || '').trim(),
        name: String(x.name || '').trim().slice(0, 120),
        unit: VALID_UNITS.has(x.unit as Ingredient['unit'])
          ? (x.unit as Ingredient['unit'])
          : 'g',
        packageQuantity: Math.max(0.01, Number(x.packageQuantity) || 1),
        packageCost: Math.max(0, Number(x.packageCost) || 0),
      }))
      .filter((i: ReceiptScanIngredientInput) => Boolean(i.id && i.name));

    const ingMap = new Map(ingredients.map((i) => [i.id, i]));

    const rawAliases =
      body.aliases && typeof body.aliases === 'object' ? (body.aliases as Record<string, unknown>) : {};
    const aliases: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawAliases)) {
      const normK = normalizeReceiptAliasKey(k);
      const ingId = typeof v === 'string' ? v.trim() : '';
      if (normK && ingId && ingMap.has(ingId)) {
        aliases[normK] = ingId;
      }
    }

    const prompt = buildReceiptPrompt(ingredients, aliases);
    const { rawJson, modelUsed } = await callGeminiVision({
      apiKey,
      mimeType: parsedImg.mimeType,
      base64: parsedImg.base64,
      prompt,
    });

    const rawItems: unknown[] = Array.isArray(rawJson.items) ? rawJson.items : [];
    const items: ReceiptScanItemOutput[] = rawItems
      .filter((it: unknown): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .slice(0, 100)
      .map((it: Record<string, unknown>): ReceiptScanItemOutput => {
        const rawName = String(it.rawName || it.decodedName || '').trim().slice(0, 120);
        const decodedName = String(it.decodedName || rawName || 'Item da notinha')
          .trim()
          .slice(0, 120);
        const normKey = normalizeReceiptAliasKey(rawName);
        const aliasIngId = normKey ? aliases[normKey] : undefined;

        const aiMatchId =
          typeof it.matchedIngredientId === 'string' && ingMap.has(it.matchedIngredientId.trim())
            ? it.matchedIngredientId.trim()
            : null;

        const matchedIngredientId = aliasIngId || aiMatchId || null;
        const matchedByAlias = Boolean(aliasIngId);
        const matchedIng = matchedIngredientId ? ingMap.get(matchedIngredientId) : undefined;

        const packagesCount = Math.max(0.01, round2(Number(it.packagesCount) || 1));
        const rawTotal = Math.max(0, round2(Number(it.totalCost) || 0));
        const rawPkgCost = Math.max(0, round2(Number(it.packageCost) || 0));
        const totalCost = rawTotal > 0 ? rawTotal : round2(rawPkgCost * packagesCount);
        const packageCost =
          rawPkgCost > 0
            ? rawPkgCost
            : packagesCount > 0
            ? round2(totalCost / packagesCount)
            : totalCost;

        const parsedUnit: Ingredient['unit'] = matchedIng
          ? matchedIng.unit
          : VALID_UNITS.has(it.unit as Ingredient['unit'])
          ? (it.unit as Ingredient['unit'])
          : 'un';

        const parsedPkgQty =
          Number(it.packageQuantity) > 0
            ? round2(Number(it.packageQuantity))
            : matchedIng
            ? matchedIng.packageQuantity
            : parsedUnit === 'g' || parsedUnit === 'ml'
            ? 1000
            : 1;

        const aiConf = it.confidence;
        const confidence: 'high' | 'medium' | 'low' = matchedByAlias
          ? 'high'
          : matchedIngredientId
          ? aiConf === 'high' || aiConf === 'medium' || aiConf === 'low'
            ? aiConf
            : 'medium'
          : 'low';

        const isLikelyIngredient =
          typeof it.isLikelyIngredient === 'boolean' ? it.isLikelyIngredient : true;

        return {
          rawName: rawName || decodedName,
          decodedName,
          matchedIngredientId,
          matchedByAlias,
          confidence,
          packagesCount,
          packageQuantity: matchedIng ? matchedIng.packageQuantity : parsedPkgQty,
          unit: parsedUnit,
          packageCost,
          totalCost,
          isLikelyIngredient,
        };
      })
      .filter((it) => it.rawName.length > 0 && (it.totalCost > 0 || it.packageCost > 0));

    const itemsSum = round2(items.reduce((s, it) => s + it.totalCost, 0));
    const parsedTotal = Math.max(0, round2(Number(rawJson.totalAmount) || 0));
    const totalAmount = parsedTotal > 0 ? parsedTotal : itemsSum;

    const rawPay =
      typeof rawJson.paymentMethod === 'string'
        ? (rawJson.paymentMethod.trim().toLowerCase() as TransactionPaymentMethod)
        : null;
    const paymentMethod = rawPay && VALID_PAYMENT_METHODS.has(rawPay) ? rawPay : null;

    const supplier =
      typeof rawJson.supplier === 'string' && rawJson.supplier.trim()
        ? rawJson.supplier.trim().slice(0, 80)
        : null;

    const result: ReceiptScanResult = {
      supplier,
      date: sanitizeYmd(rawJson.date),
      paymentMethod,
      totalAmount,
      items,
      modelUsed,
    };

    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error('[scan-receipt] Erro ao ler notinha:', err);
    const msg =
      err instanceof Error
        ? err.message
        : 'Não foi possível ler a notinha. Tente tirar uma foto mais nítida e bem iluminada.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
