import {
  PartnerPackageCompositionItem,
  PartnerPortalConfig,
  PartnerPortalPackage,
} from '@/types';
import { DEFAULT_PARTNER_PACKAGE_COMPOSITION } from '@/lib/stock-engine';

export const DEFAULT_PARTNER_PORTAL_PACKAGES: PartnerPortalPackage[] = [
  {
    id: 'pkg-120',
    label: 'Pacote Padrão (120 doces)',
    quantity: 120,
    price: 155.0,
    badge: 'Padrão',
    composition: DEFAULT_PARTNER_PACKAGE_COMPOSITION,
  },
  {
    id: 'pkg-220',
    label: 'Pacote 220 doces',
    quantity: 220,
    price: 283.8,
  },
];

export function formatPackageCompositionInline(
  composition?: PartnerPackageCompositionItem[] | null
): string {
  if (!Array.isArray(composition) || composition.length === 0) return '';
  return composition
    .filter((c) => c.flavorName && c.quantity > 0)
    .map((c) => `${c.quantity} ${c.flavorName}`)
    .join(' · ');
}

export const DEFAULT_PARTNER_STAFF_NAMES = [
  'Recepção / Buffet',
  'Gerência',
  'Financeiro',
];

export function generatePartnerPortalToken(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let token = 'parc_';
  const bytes = new Uint8Array(22);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      token += chars[bytes[i] % chars.length];
    }
  } else {
    for (let i = 0; i < 22; i++) {
      token += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return token;
}

export function resolvePartnerPortalConfig(
  raw?: Partial<PartnerPortalConfig> | null
): PartnerPortalConfig {
  const staff = Array.isArray(raw?.staffNames)
    ? raw.staffNames.map((n) => String(n || '').trim()).filter(Boolean)
    : [];

  const packages = Array.isArray(raw?.packages) && raw.packages.length > 0
    ? raw.packages.map((p, idx) => ({
        id: p.id || `pkg-${idx + 1}`,
        label: String(p.label || `${p.quantity} doces`).trim(),
        quantity: Math.max(1, Math.round(Number(p.quantity) || 120)),
        price: Math.max(0, Math.round((Number(p.price) || 0) * 100) / 100),
        badge: p.badge ? String(p.badge).trim() : undefined,
        composition:
          Array.isArray(p.composition) && p.composition.length > 0
            ? p.composition
            : Math.round(Number(p.quantity) || 0) === 120
            ? DEFAULT_PARTNER_PACKAGE_COMPOSITION
            : undefined,
      }))
    : DEFAULT_PARTNER_PORTAL_PACKAGES;

  const rawFlavorPrices =
    raw?.flavorUnitPrices && typeof raw.flavorUnitPrices === 'object'
      ? Object.fromEntries(
          Object.entries(raw.flavorUnitPrices)
            .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
            .map(([k, v]) => [k, Math.round(v * 100) / 100])
        )
      : {};

  return {
    enabled: raw?.enabled ?? true,
    token: (raw?.token || '').trim() || 'demo',
    partnerName: (raw?.partnerName || '').trim() || 'Parceiro Ana Melo',
    staffNames: staff.length > 0 ? staff : DEFAULT_PARTNER_STAFF_NAMES,
    allowCustomStaffName: raw?.allowCustomStaffName ?? true,
    unitPricePerSweet:
      typeof raw?.unitPricePerSweet === 'number' && raw.unitPricePerSweet > 0
        ? raw.unitPricePerSweet
        : 1.29,
    packages,
    flavorUnitPrices: rawFlavorPrices,
  };
}

export function calculatePartnerPackagePrice(
  quantity: number,
  config: PartnerPortalConfig
): number {
  const exact = config.packages.find((p) => p.quantity === quantity);
  if (exact) return exact.price;
  if (quantity === 120) return 155.0;
  return Math.round(Math.max(0, quantity) * (config.unitPricePerSweet || 1.29) * 100) / 100;
}

export function getPartnerPortalUrl(token: string): string {
  const clean = (token || '').trim();
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/parceiro/${encodeURIComponent(clean)}`;
  }
  return `/parceiro/${encodeURIComponent(clean)}`;
}
