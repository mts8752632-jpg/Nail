/** Read models returned by SHOP RPCs (migration 1400). Money is integer minor units. */
import type { Database } from '@/types/database';

export type SupplierStatus = Database['public']['Enums']['shop_supplier_status'];
export type SupplierRole = Database['public']['Enums']['shop_supplier_role'];
export type ProductStatus = Database['public']['Enums']['shop_product_status'];
export type DocumentKind = Database['public']['Enums']['shop_document_kind'];
export type DocumentStatus = Database['public']['Enums']['shop_document_status'];

export type ProductCard = {
  id: string; title: string; brand: string | null; category_id: string | null;
  supplier: { id: string; name: string };
  image: string | null; price_minor: number | null; compare_at_price_minor: number | null; currency: string;
  rating_avg: number | null; rating_count: number; in_stock: boolean; is_favorite: boolean;
};

export type ShopCategory = { id: string; slug: string; name: string; image: string | null; products: number };
export type TrustedSupplier = { id: string; name: string; logo: string | null; rating_avg: number | null; products: number };

export type ShopHome = {
  commerce_enabled: boolean;
  categories: ShopCategory[];
  best_sellers: ProductCard[];
  new_arrivals: ProductCard[];
  special_offers: ProductCard[];
  recommended: ProductCard[];
  recommended_reason: 'favorites' | null;
  trusted_suppliers: TrustedSupplier[];
};

export type SearchSort = 'popular' | 'relevance' | 'price_asc' | 'price_desc' | 'new' | 'rating';

export type SearchFilters = {
  query?: string; categoryId?: string | null; brands?: string[]; priceMin?: number | null; priceMax?: number | null;
  minRating?: number | null; inStock?: boolean; supplierId?: string | null; maxDays?: number | null; sort?: SearchSort;
};

export type SearchPage = {
  items: ProductCard[];
  total: number;
  facets: { brands: { brand: string; count: number }[]; price: { min: number | null; max: number | null } };
};

export type ProductVariant = {
  id: string; sku: string; name: string | null; options: Record<string, string>; price_minor: number;
  compare_at_price_minor: number | null; currency: string; available: boolean; stock: number | null; alert_subscribed: boolean;
};

export type ProductDetails = {
  id: string; status: ProductStatus; title: string; brand: string | null; description: string | null;
  usage_instructions: string | null; composition: string | null; safety_info: string | null;
  attributes: Record<string, string>; video_path: string | null; currency: string;
  rating_avg: number | null; rating_count: number; in_stock: boolean; return_policy: string | null;
  category: { id: string; name: string } | null; is_favorite: boolean; commerce_enabled: boolean;
  variants: ProductVariant[];
  images: { id: string; path: string; alt: string | null; variant_id: string | null }[];
  documents: { id: string; kind: DocumentKind; path: string; file_name: string | null; language: string | null }[];
  supplier: { id: string; name: string; logo: string | null; rating_avg: number | null; rating_count: number; ships_from_country: string; handling_days: number; verified: boolean };
  shipping: { id: string; name: string; carrier: string | null; price_minor: number; currency: string; free_from_minor: number | null; min_days: number; max_days: number; countries: string[] }[];
};

export type SupplierPublic = {
  id: string; name: string; description: string | null; logo: string | null; website: string | null;
  ships_from_country: string; ship_to_countries: string[]; handling_days: number; return_policy: string | null;
  rating_avg: number | null; rating_count: number; verified: boolean; member_since: string; products: number;
};

export type MySupplier = { id: string; name: string; status: SupplierStatus; role: SupplierRole; logo: string | null };

export type SupplierOverview = {
  supplier: { id: string; name: string; status: SupplierStatus; rejection_reason: string | null; verified: boolean; role: SupplierRole };
  commerce_enabled: boolean;
  commission_bps: number;
  products: { total: number; approved: number; pending_review: number; draft: number; rejected: number };
  low_stock: { product_id: string; variant_id: string; title: string; variant: string | null; sku: string; available: number }[];
  checklist: { legal: boolean; contacts: boolean; returns: boolean; shipping: boolean; documents: boolean };
};

export type SupplierProductRow = {
  id: string; title: string; brand: string | null; status: ProductStatus; rejection_reason: string | null;
  price_minor: number | null; currency: string; in_stock: boolean; updated_at: string; image: string | null; variants: number; stock: number;
};

export type AdminQueue = {
  suppliers: {
    id: string; name: string; status: SupplierStatus; submitted_at: string; legal_name: string | null; tax_id: string | null;
    vat_id: string | null; registry_id: string | null; country: string; address: Address | null; email: string | null; phone: string | null;
    documents: { id: string; kind: DocumentKind; path: string; file_name: string | null; status: DocumentStatus }[];
  }[];
  products: (ProductCard & { status: ProductStatus; submitted_at: string; supplier_status: SupplierStatus })[];
};

export type Address = { line1?: string; line2?: string; postal_code?: string; city?: string; country?: string };

export const CARRIERS = ['inpost_locker', 'inpost_courier', 'dpd', 'dhl', 'gls', 'poczta_polska', 'ups', 'fedex', 'own', 'other'] as const;
export type Carrier = (typeof CARRIERS)[number];
export const SUPPLIER_ROLES: Exclude<SupplierRole, 'owner'>[] = ['manager', 'catalog', 'orders', 'finance'];
export const DOCUMENT_KINDS: DocumentKind[] = ['registration', 'vat', 'sds', 'technical', 'cpnp', 'safety', 'other'];
