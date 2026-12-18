import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import https from 'https';
import * as XLSX from 'xlsx';
import { Order, PartnerCalendarEvent } from '@/types';
import { isNonOrderCalendarEvent } from '@/lib/utils';
import { verifyAdminRequest } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';

const MAX_SPREADSHEET_BYTES = 10 * 1024 * 1024; // 10 MB máx (proteção contra DoS/zip-bomb)
const DOWNLOAD_TIMEOUT_MS = 15_000;

const ALLOWED_ONEDRIVE_HOST_SUFFIXES = [
  '1drv.ms',
  '1drv.com',
  'onedrive.live.com',
  'onedrive.com',
  'sharepoint.com',
  'livefilestore.com',
  'storage.live.com',
  'live.com',
  'microsoft.com',
  'microsoftpersonalcontent.com',
  'svc.ms',
];

function assertSafeOneDriveUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Somente links HTTPS do OneDrive são permitidos.');
  }
  const host = parsed.hostname.toLowerCase();
  const isAllowed = ALLOWED_ONEDRIVE_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!isAllowed) {
    throw new Error('Domínio de planilha não permitido. Utilize apenas links oficiais do OneDrive.');
  }
  return parsed;
}

function excelSerialToDate(serial: number): string {
  // Offset base do Excel (25569 dias entre 1900-01-01 e 1970-01-01)
  const utcDays = serial - 25569;
  const utcValue = utcDays * 86400 * 1000;
  const dateInfo = new Date(utcValue);
  const year = dateInfo.getUTCFullYear();
  const month = String(dateInfo.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dateInfo.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function downloadOneDriveBuffer(initialUrl: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Garante parâmetro download=1 e cache-busting
    let fetchUrl = initialUrl;
    if (!fetchUrl.includes('download=1')) {
      fetchUrl += (fetchUrl.includes('?') ? '&' : '?') + 'download=1';
    }
    fetchUrl += `&_t=${Date.now()}`;

    const cookieJar: Record<string, string> = {};

    function formatCookieHeader() {
      return Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ');
    }

    function requestStep(targetUrl: string, redirectsLeft = 10) {
      if (redirectsLeft <= 0) {
        return reject(new Error('Número excessivo de redirecionamentos no OneDrive.'));
      }

      let parsed: URL;
      try {
        parsed = assertSafeOneDriveUrl(targetUrl);
      } catch (err) {
        return reject(err);
      }
      const options: https.RequestOptions = {
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept':
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
          'Cookie': formatCookieHeader(),
        },
      };

      const req = https.request(options, (res) => {
        // Armazena cookies de sessão do OneDrive
        if (res.headers['set-cookie']) {
          for (const c of res.headers['set-cookie']) {
            const parts = c.split(';')[0].split('=');
            if (parts.length >= 2) {
              cookieJar[parts[0].trim()] = parts.slice(1).join('=').trim();
            }
          }
        }

        // Segue redirecionamentos da Microsoft mantendo cookies
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const nextUrl = new URL(res.headers.location, targetUrl).href;
          return requestStep(nextUrl, redirectsLeft - 1);
        }

        if (res.statusCode === 200) {
          const chunks: Buffer[] = [];
          let receivedBytes = 0;
          res.on('data', (chunk) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            receivedBytes += buf.length;
            if (receivedBytes > MAX_SPREADSHEET_BYTES) {
              req.destroy();
              reject(new Error('Planilha excede o tamanho máximo permitido (10 MB).'));
              return;
            }
            chunks.push(buf);
          });
          res.on('end', () => resolve(Buffer.concat(chunks)));
        } else {
          reject(new Error(`Erro HTTP ${res.statusCode} ao baixar do OneDrive.`));
        }
      });

      req.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
        req.destroy();
        reject(new Error('Tempo limite excedido ao baixar a planilha do OneDrive.'));
      });
      req.on('error', (err) => reject(err));
      req.end();
    }

    requestStep(fetchUrl);
  });
}

function parseBrazilianNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (normalized.includes(',')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/\./g, '');
  }
  const parsed = parseFloat(normalized);
  return Number.isNaN(parsed) ? null : parsed;
}

function extractPartnerQuantity(text: string): number | null {
  // Remove valores em R$ e horários para não confundir com quantidade de doces
  const cleaned = text
    .replace(/R\$\s*[\d.,]+/gi, ' ')
    .replace(/\b\d{1,2}\s*[:hH]\s*\d{0,2}\b/g, ' ');

  const unitMatch = cleaned.match(/(\d+)\s*(?:UND|UNID|UNI|UN|UNIDADES?|DOCES?|DOCINHOS?)\b/i);
  if (unitMatch) {
    const qty = parseInt(unitMatch[1], 10);
    if (qty > 0 && qty <= 5000) return qty;
  }

  const labelFirstMatch = cleaned.match(/(?:DOCES?|DOCINHOS?)\s*[:\-]?\s*(\d+)\b/i);
  if (labelFirstMatch) {
    const qty = parseInt(labelFirstMatch[1], 10);
    if (qty > 0 && qty <= 5000) return qty;
  }

  if (/\bmeio\s+cento\b/i.test(cleaned)) {
    return 50;
  }

  const centosMatch = cleaned.match(/(\d+)\s*centos?\b/i);
  if (centosMatch) {
    const n = parseInt(centosMatch[1], 10);
    if (n > 0 && n <= 50) return n * 100;
  }

  if (/\b(?:um\s+)?cento\b/i.test(cleaned)) {
    return 100;
  }

  return null;
}

function extractPartnerTime(text: string): string {
  const match = text.match(/\b([01]?\d|2[0-3])\s*(?:[:hH]\s*([0-5]\d)|[hH]\b)/);
  if (!match) return '15:00';
  const hour = String(parseInt(match[1], 10)).padStart(2, '0');
  const minute = match[2] ? match[2] : '00';
  return `${hour}:${minute}`;
}

function parseWorkbookOrders(buffer: Buffer): { orders: Order[]; calendarEvents: PartnerCalendarEvent[] } {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const extractedOrdersMap = new Map<string, Order>();
  const extractedEventsMap = new Map<string, PartnerCalendarEvent>();

  wb.SheetNames.forEach((sheetName) => {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) return;

    const data: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1 });

    // Detecta dinamicamente TODAS as linhas de datas do calendário (inclui semanas 1..5 e também a 6ª semana na linha 18!)
    for (let dateRowIdx = 1; dateRowIdx < data.length; dateRowIdx++) {
      const dateRow = data[dateRowIdx] || [];
      const hasExcelDates = dateRow.some(
        (cell, colIdx) => colIdx >= 1 && colIdx <= 7 && typeof cell === 'number' && cell > 40000 && cell < 65000
      );
      if (!hasExcelDates) continue;

      const textRow = data[dateRowIdx - 1] || [];

      // Colunas de domingo a sábado (índices 1 a 7)
      for (let c = 1; c <= 7; c++) {
        const textCell = textRow[c];
        const dateCell = dateRow[c];

        if (textCell && typeof textCell === 'string' && textCell.trim() !== '') {
          const text = textCell.trim();
          const cleanText = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();

          let scheduledDate: string | null = null;
          if (typeof dateCell === 'number' && dateCell > 40000 && dateCell < 65000) {
            scheduledDate = excelSerialToDate(dateCell);
          }

          if (scheduledDate) {
            // Se for apenas um aviso/acontecimento (ex: "SEM DOCES", "INICIO FÉRIAS", "FERIADO", "CANCELADO"),
            // guarda em calendarEvents para aparecer como lembrete no calendário sem virar encomenda nem entrar no financeiro
            if (isNonOrderCalendarEvent(cleanText)) {
              const eventId = `evt-partner-${scheduledDate}-${c}`;
              if (!extractedEventsMap.has(eventId)) {
                extractedEventsMap.set(eventId, {
                  id: eventId,
                  date: scheduledDate,
                  title: cleanText,
                  source: 'partner_excel',
                });
              }
              continue;
            }

            // Valor em Reais explícito na célula
            let explicitPrice: number | null = null;
            const priceMatch =
              cleanText.match(/R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i) ||
              cleanText.match(/(\d+(?:[.,]\d{1,2})?)\s*reais\b/i);
            if (priceMatch) {
              explicitPrice = parseBrazilianNumber(priceMatch[1]);
            }

            // Quantidade de Doces explícita na célula (não confunde com idade, horário ou nº de convidados)
            const detectedQty = extractPartnerQuantity(cleanText);
            const isToChoose = /\b(?:pct\s+a\s+escolher|a\s+escolher|a\s+definir|a\s+confirmar)\b/i.test(cleanText);

            let productName: string;
            let totalAmount: number;

            if (detectedQty !== null) {
              productName = isToChoose
                ? `Pacote a Escolher (${detectedQty} un)`
                : `Pacote de Doces (${detectedQty} un)`;
              if (explicitPrice !== null) {
                totalAmount = explicitPrice;
              } else {
                // Tabela padrão do parceiro: 120 un = R$ 155,00; demais ~ R$ 1,29/un
                totalAmount =
                  detectedQty === 120 ? 155.0 : Math.round(detectedQty * 1.29 * 100) / 100;
              }
            } else {
              // Quando o parceiro não colocou a quantidade na planilha
              productName = isToChoose
                ? 'Pacote a Escolher — Quantidade a confirmar'
                : 'Doces — Quantidade a confirmar';
              totalAmount = explicitPrice !== null ? explicitPrice : 0;
            }

            // Horário (extrai se informado na célula, senão padrão 15:00)
            const scheduledTime = extractPartnerTime(cleanText);

            // Nome do Cliente / Evento
            let customerName = cleanText
              .split(
                /(\d+\s*(?:UND|UNID|UNI|UN|UNIDADES?|DOCES?|DOCINHOS?|CENTOS?)\b|R\$|\bPCT\b|\bPACOTE\b|\bMEIO\s+CENTO\b|\bCENTO\b|\bA\s+(?:ESCOLHER|CONFIRMAR|DEFINIR)\b)/i
              )[0]
              .replace(/[\s\-–—/:,;|]+$/g, '')
              .trim();
            if (!customerName) customerName = cleanText;

            // Limpeza de abreviações comuns
            customerName = customerName
              .replace(/\b(?:ANIVERS[AÁ]RIO|ANIVER|ANIVE|ANIV)\b/gi, '(Aniversário)')
              .replace(/\s+/g, ' ')
              .trim();

            const orderId = `ord-partner-${scheduledDate}-${c}`;
            const orderDay = scheduledDate.split('-')[2];

            // Define status com base na data (passadas = entregues, futuras = agendadas)
            const todayStr = new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
            const isPast = scheduledDate < todayStr;
            const isToday = scheduledDate === todayStr;

            const candidateOrder: Order = {
              id: orderId,
              orderNumber: `#EX-${orderDay}`,
              customerName,
              customerPhone: 'Planilha Parceiro (OneDrive)',
              isPreOrder: true,
              source: 'partner_excel',
              deliveryType: 'pickup',
              deliveryFee: 0,
              scheduledDate,
              scheduledTime,
              items: [
                {
                  id: `it-${orderId}`,
                  productId: 'prod-cento-tradicional',
                  productName,
                  quantity: 1,
                  unitPrice: totalAmount,
                  totalPrice: totalAmount,
                },
              ],
              totalAmount,
              paymentMethod: 'pix',
              // Parceiro paga por saque: entregar a encomenda NÃO contabiliza no caixa, só quando o saque for registrado
              paymentStatus: 'pending',
              paymentConfirmedByUser: false,
              orderStatus: isPast ? 'finished' : isToday ? 'ready' : 'received',
              notes: text,
              createdAt: `${scheduledDate}T10:00:00Z`,
              partnerInfo: {
                eventName: customerName,
                packageType: productName,
                rawText: text,
              },
            };

            // Deduplica dias de fronteira entre abas (ex: 30/11 aparecendo em NOV e DEZ), mantendo o texto mais completo
            const existing = extractedOrdersMap.get(orderId);
            if (!existing || (candidateOrder.notes?.length || 0) >= (existing.notes?.length || 0)) {
              extractedOrdersMap.set(orderId, candidateOrder);
            }
          }
        }
      }
    }
  });

  return {
    orders: Array.from(extractedOrdersMap.values()),
    calendarEvents: Array.from(extractedEventsMap.values()),
  };
}

export async function POST(req: Request) {
  const rl = checkRateLimit({
    req,
    keyPrefix: 'partner-sync',
    limit: 20,
    windowMs: 10 * 60 * 1000,
  });
  if (!rl.allowed) return rl.response;

  try {
    // Força execução dinâmica a cada requisição e exige administrador aprovado
    await headers();
    const auth = await verifyAdminRequest(req);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    let targetUrl = (process.env.PARTNER_SPREADSHEET_URL || '').trim();

    try {
      const body = await req.json();
      if (body && body.spreadsheetUrl) {
        targetUrl = String(body.spreadsheetUrl).trim();
      }
    } catch {}

    if (!targetUrl) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Link da planilha do OneDrive não configurado. Informe o link em Configurações ou na variável PARTNER_SPREADSHEET_URL.',
        },
        { status: 400 }
      );
    }

    assertSafeOneDriveUrl(targetUrl);
    const buffer = await downloadOneDriveBuffer(targetUrl);
    const { orders, calendarEvents } = parseWorkbookOrders(buffer);

    return NextResponse.json(
      {
        success: true,
        count: orders.length,
        orders,
        calendarEvents,
        message: `Sincronização concluída com sucesso! ${orders.length} encomendas extraídas diretamente do link do OneDrive.`,
        syncedAt: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (error: unknown) {
    console.error('Erro na sincronização automática do OneDrive:', error);
    const safeMsg =
      error instanceof Error &&
      (error.message.includes('OneDrive') ||
        error.message.includes('HTTPS') ||
        error.message.includes('tamanho máximo') ||
        error.message.includes('Tempo limite'))
        ? error.message
        : 'Falha ao sincronizar a planilha do OneDrive.';
    return NextResponse.json(
      {
        success: false,
        error: safeMsg,
      },
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  }
}
