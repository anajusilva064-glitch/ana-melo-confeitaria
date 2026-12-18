/**
 * Utilitários de sanitização de URLs para prevenir XSS via esquemas `javascript:`, `vbscript:` ou `data:text/html`.
 */

export function sanitizeHttpUrl(rawUrl: string | undefined | null, fallback = '#'): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function sanitizeImageUrl(rawUrl: string | undefined | null, fallback = ''): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return fallback;

  // Permite caminhos relativos locais (ex: /logo.png)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  // Permite apenas imagens raster em base64 (bloqueia SVG / HTML inline)
  if (/^data:image\/(png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}
