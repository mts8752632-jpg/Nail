import type { BadgeTone } from '@/components/ui';
import type { ProductStatus, SupplierStatus } from './types';

/** Version of the supplier agreement the owner accepts on submission (text published at <appUrl>/<lang>/supplier-terms). */
export const SUPPLIER_TERMS_VERSION = '2026-12';

/** Phase 1 accepts EU-established suppliers only (docs/SHOP.md §5). */
export const EU_COUNTRIES = ['PL', 'DE', 'CZ', 'SK', 'LT', 'LV', 'EE', 'AT', 'HU', 'RO', 'BG', 'HR', 'SI', 'IT', 'FR', 'ES', 'PT', 'NL', 'BE', 'LU', 'IE', 'DK', 'SE', 'FI', 'GR', 'CY', 'MT'] as const;

export const SUPPLIER_STATUS_TONE: Record<SupplierStatus, BadgeTone> = {
  draft: 'neutral', pending_review: 'warning', approved: 'success', rejected: 'danger', suspended: 'danger',
};

export const PRODUCT_STATUS_TONE: Record<ProductStatus, BadgeTone> = {
  draft: 'neutral', pending_review: 'warning', approved: 'success', rejected: 'danger', blocked: 'danger', archived: 'neutral',
};

/** Category-specific attributes (stored in shop_products.attributes, filterable on the server). */
export const ATTRIBUTE_FIELDS: Record<string, string[]> = {
  'gel-polish': ['finish', 'color_number', 'volume_ml'],
  'base-top': ['finish', 'volume_ml'],
  'builder-gel': ['color_number', 'volume_ml', 'viscosity'],
  polygel: ['color_number', 'volume_ml'],
  'drill-bits': ['material', 'shape', 'grit', 'diameter_mm', 'shank_mm'],
  'files-buffers': ['grit', 'shape', 'material'],
  'nail-tools': ['material', 'size'],
  'lamps-equipment': ['power_w', 'light_type', 'warranty_months'],
  sterilization: ['volume_l', 'power_w'],
  'professional-cosmetics': ['volume_ml'],
};
