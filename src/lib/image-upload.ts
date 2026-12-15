import { GalleryCategory, Product } from '@/types';

export const GALLERY_CATEGORY_LABELS: Record<GalleryCategory, string> = {
  sweets_gourmet: 'Doces Gourmet',
  sweets_traditional: 'Doces Tradicionais',
  sweets_fine: 'Doces Finos',
  cakes: 'Bolos',
  events: 'Festas & Mesas',
};

/**
 * Retorna a lista completa e deduplicada de imagens de um produto
 * mantendo `imageUrl` como primeira foto (capa).
 */
export function getProductImages(product: Pick<Product, 'imageUrl' | 'imageUrls'>): string[] {
  const list: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw?: string) => {
    const clean = (raw || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    list.push(clean);
  };

  pushUnique(product.imageUrl);
  if (Array.isArray(product.imageUrls)) {
    for (const url of product.imageUrls) {
      pushUnique(url);
    }
  }

  return list;
}

/**
 * Comprime uma imagem local (celular ou PC) no navegador para WebP/JPEG leve (~45-90 KB),
 * mantendo ótima nitidez para vitrine e galeria sem estourar o armazenamento.
 */
export function compressImageFile(
  file: File,
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {}
): Promise<string> {
  const maxWidth = options.maxWidth ?? 960;
  const maxHeight = options.maxHeight ?? 960;
  const quality = options.quality ?? 0.78;

  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error(`Arquivo "${file.name}" não é uma imagem válida.`));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Não foi possível ler "${file.name}".`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`Imagem inválida: "${file.name}".`));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Navegador sem suporte a processamento de imagem.'));
          return;
        }

        // Fundo suave caso seja PNG transparente
        ctx.fillStyle = '#FAF7F2';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        // Tenta WebP primeiro (mais leve); se não suportado, usa JPEG
        const webp = canvas.toDataURL('image/webp', quality);
        if (webp.startsWith('data:image/webp')) {
          resolve(webp);
          return;
        }
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function compressImageFiles(
  files: FileList | File[],
  options?: { maxWidth?: number; maxHeight?: number; quality?: number }
): Promise<Array<{ name: string; dataUrl: string }>> {
  const arr = Array.from(files);
  const results: Array<{ name: string; dataUrl: string }> = [];
  for (const file of arr) {
    try {
      const dataUrl = await compressImageFile(file, options);
      const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      results.push({ name: cleanTitle || 'Foto do ateliê', dataUrl });
    } catch (err) {
      console.warn('[Image Upload] Ignorando arquivo:', file.name, err);
    }
  }
  return results;
}
