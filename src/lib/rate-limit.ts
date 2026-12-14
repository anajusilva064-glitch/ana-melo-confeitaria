import { NextResponse } from 'next/server';

type Bucket = {
  count: number;
  resetAt: number;
};

// Armazena janelas por IP+rota na instância do servidor (proteção contra flood, card-testing e brute-force)
const globalStore = globalThis as unknown as {
  __anaMeloRateLimitBuckets?: Map<string, Bucket>;
};

const buckets =
  globalStore.__anaMeloRateLimitBuckets ||
  (globalStore.__anaMeloRateLimitBuckets = new Map<string, Bucket>());

function cleanupExpired(now: number) {
  if (buckets.size < 400) return;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

export function checkRateLimit(params: {
  req: Request;
  keyPrefix: string;
  limit: number;
  windowMs: number;
}): { allowed: true } | { allowed: false; response: NextResponse } {
  const now = Date.now();
  cleanupExpired(now);

  const ip = getClientIp(params.req);
  const bucketKey = `${params.keyPrefix}:${ip}`;
  const current = buckets.get(bucketKey);

  if (!current || current.resetAt <= now) {
    buckets.set(bucketKey, { count: 1, resetAt: now + params.windowMs });
    return { allowed: true };
  }

  if (current.count >= params.limit) {
    const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return {
      allowed: false,
      response: NextResponse.json(
        {
          success: false,
          error: `Muitas requisições seguidas. Aguarde ${retryAfterSec} segundos e tente novamente.`,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfterSec),
            'Cache-Control': 'no-store',
          },
        }
      ),
    };
  }

  current.count += 1;
  return { allowed: true };
}
