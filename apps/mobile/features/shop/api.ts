/**
 * SHOP data layer (docs/SHOP.md, phase 1). Buyers read the catalog only through SECURITY DEFINER RPCs;
 * suppliers edit their own rows under RLS; status changes go through server RPCs only.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Tables, TablesInsert, TablesUpdate } from '@/types/database';
import type {
  AdminQueue, DocumentKind, DocumentStatus, MySupplier, ProductDetails, SearchFilters, SearchPage, ShopHome,
  SupplierOverview, SupplierProductRow, SupplierPublic, SupplierRole, ProductStatus, ProductCard,
} from './types';

export const PAGE_SIZE = 24;

export const shopKeys = {
  all: ['shop'] as const,
  home: () => ['shop', 'home'] as const,
  search: (f: SearchFilters) => ['shop', 'search', f] as const,
  product: (id: string) => ['shop', 'product', id] as const,
  supplierPublic: (id: string) => ['shop', 'supplier-public', id] as const,
  favorites: () => ['shop', 'favorites'] as const,
  mySuppliers: () => ['shop', 'my-suppliers'] as const,
  overview: (id: string) => ['shop', 'supplier', id, 'overview'] as const,
  supplier: (id: string) => ['shop', 'supplier', id] as const,
  products: (id: string, status: string, q: string) => ['shop', 'supplier', id, 'products', status, q] as const,
  editor: (id: string) => ['shop', 'editor', id] as const,
  adminQueue: () => ['shop', 'admin', 'queue'] as const,
};

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(fn, args);
  if (error) throw error;
  return data as T;
}

function useInvalidateShop() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: shopKeys.all });
}

export function shopMediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from('shop-media').getPublicUrl(path).data.publicUrl;
}

async function uploadFile(bucket: 'shop-media' | 'shop-documents', path: string, uri: string, mimeType: string) {
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: mimeType, upsert: false });
  if (error) throw error;
}

export function extensionFor(mimeType: string, fileName?: string | null) {
  const fromName = fileName?.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  return { 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' }[mimeType] ?? 'jpg';
}

// ---------------------------------------------------------------- buyer
export function useShopHome() {
  return useQuery({ queryKey: shopKeys.home(), queryFn: () => rpc<ShopHome>('shop_home') });
}

export function searchArgs(f: SearchFilters, offset: number) {
  return {
    p_query: f.query?.trim() || null, p_category_id: f.categoryId ?? null, p_brands: f.brands?.length ? f.brands : null,
    p_price_min: f.priceMin ?? null, p_price_max: f.priceMax ?? null, p_min_rating: f.minRating ?? null,
    p_in_stock: f.inStock ?? false, p_supplier_id: f.supplierId ?? null, p_max_days: f.maxDays ?? null,
    p_sort: f.sort ?? (f.query?.trim() ? 'relevance' : 'popular'), p_limit: PAGE_SIZE, p_offset: offset,
  };
}

export function useShopSearch(f: SearchFilters) {
  return useInfiniteQuery({
    queryKey: shopKeys.search(f),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => rpc<SearchPage>('shop_search', searchArgs(f, pageParam)),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
    placeholderData: (prev) => prev,
  });
}

export function useProduct(id: string) {
  return useQuery({ queryKey: shopKeys.product(id), enabled: !!id, queryFn: () => rpc<ProductDetails>('shop_get_product', { p_product_id: id }) });
}

export function useSupplierPublic(id: string) {
  return useQuery({ queryKey: shopKeys.supplierPublic(id), enabled: !!id, queryFn: () => rpc<SupplierPublic>('shop_get_supplier', { p_supplier_id: id }) });
}

export function useFavorites() {
  return useQuery({ queryKey: shopKeys.favorites(), queryFn: () => rpc<ProductCard[]>('shop_my_favorites') });
}

export function useToggleFavorite() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { productId: string; userId: string; favorite: boolean }) => {
      const { error } = v.favorite
        ? await supabase.from('shop_favorites').insert({ user_id: v.userId, product_id: v.productId })
        : await supabase.from('shop_favorites').delete().eq('user_id', v.userId).eq('product_id', v.productId);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useToggleStockAlert() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { variantId: string; userId: string; subscribe: boolean }) => {
      const { error } = v.subscribe
        ? await supabase.from('shop_stock_alerts').insert({ user_id: v.userId, variant_id: v.variantId })
        : await supabase.from('shop_stock_alerts').delete().eq('user_id', v.userId).eq('variant_id', v.variantId);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useSignedDocumentUrl() {
  return useMutation({
    mutationFn: async (path: string) => {
      const { data, error } = await supabase.storage.from('shop-documents').createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

// ---------------------------------------------------------------- supplier: account
export function useMySuppliers() {
  return useQuery({ queryKey: shopKeys.mySuppliers(), queryFn: () => rpc<MySupplier[]>('shop_my_suppliers') });
}

export function useRegisterSupplier() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: (v: { displayName: string; legalName: string; taxId: string; country: string }) =>
      rpc<Tables<'shop_suppliers'>>('shop_register_supplier', { p_display_name: v.displayName, p_legal_name: v.legalName, p_tax_id: v.taxId, p_country: v.country }),
    onSuccess: invalidate,
  });
}

export function useSupplierOverview(id: string) {
  return useQuery({ queryKey: shopKeys.overview(id), enabled: !!id, queryFn: () => rpc<SupplierOverview>('shop_supplier_overview', { p_supplier_id: id }) });
}

export function useSupplierAccount(id: string) {
  return useQuery({
    queryKey: shopKeys.supplier(id),
    enabled: !!id,
    queryFn: async () => {
      const [s, p, ship, docs, members] = await Promise.all([
        supabase.from('shop_suppliers').select('*').eq('id', id).single(),
        supabase.from('shop_supplier_private').select('*').eq('supplier_id', id).maybeSingle(),
        supabase.from('shop_shipping_options').select('*').eq('supplier_id', id).order('sort_order').order('price_minor'),
        supabase.from('shop_supplier_documents').select('*').eq('supplier_id', id).order('created_at'),
        supabase.from('shop_supplier_members').select('*').eq('supplier_id', id).order('created_at'),
      ]);
      for (const r of [s, p, ship, docs, members]) if (r.error) throw r.error;
      return { supplier: s.data!, legal: p.data, shipping: ship.data ?? [], documents: docs.data ?? [], members: members.data ?? [] };
    },
  });
}

export function useSaveSupplier() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { id: string; values: TablesUpdate<'shop_suppliers'>; legal?: TablesUpdate<'shop_supplier_private'> }) => {
      const { error } = await supabase.from('shop_suppliers').update(v.values).eq('id', v.id);
      if (error) throw error;
      if (v.legal) {
        const r = await supabase.from('shop_supplier_private').update(v.legal).eq('supplier_id', v.id);
        if (r.error) throw r.error;
      }
    },
    onSuccess: invalidate,
  });
}

export function useUploadSupplierLogo() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { supplierId: string; uri: string; mimeType: string; previous: string | null }) => {
      const path = `suppliers/${v.supplierId}/logo-${Date.now()}.${extensionFor(v.mimeType)}`;
      await uploadFile('shop-media', path, v.uri, v.mimeType);
      const { error } = await supabase.from('shop_suppliers').update({ logo_path: path }).eq('id', v.supplierId);
      if (error) {
        await supabase.storage.from('shop-media').remove([path]);
        throw error;
      }
      if (v.previous) await supabase.storage.from('shop-media').remove([v.previous]);
    },
    onSuccess: invalidate,
  });
}

export function useSubmitSupplier() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: (v: { supplierId: string; termsVersion: string }) => rpc('shop_submit_supplier', { p_supplier_id: v.supplierId, p_terms_version: v.termsVersion }),
    onSuccess: invalidate,
  });
}

export function useSaveShipping() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { id?: string; values: TablesInsert<'shop_shipping_options'> }) => {
      const { error } = v.id
        ? await supabase.from('shop_shipping_options').update(v.values).eq('id', v.id)
        : await supabase.from('shop_shipping_options').insert(v.values);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteShipping() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('shop_shipping_options').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useUploadSupplierDocument() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { supplierId: string; kind: DocumentKind; uri: string; mimeType: string; fileName: string | null }) => {
      const path = `suppliers/${v.supplierId}/docs/${v.kind}-${Date.now()}.${extensionFor(v.mimeType, v.fileName)}`;
      await uploadFile('shop-documents', path, v.uri, v.mimeType);
      const { error } = await supabase.from('shop_supplier_documents').insert({ supplier_id: v.supplierId, kind: v.kind, storage_path: path, file_name: v.fileName });
      if (error) {
        await supabase.storage.from('shop-documents').remove([path]);
        throw error;
      }
    },
    onSuccess: invalidate,
  });
}

export function useDeleteSupplierDocument() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { id: string; path: string }) => {
      const { error } = await supabase.from('shop_supplier_documents').delete().eq('id', v.id);
      if (error) throw error;
      await supabase.storage.from('shop-documents').remove([v.path]);
    },
    onSuccess: invalidate,
  });
}

export function useAddMember() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: (v: { supplierId: string; email: string; role: Exclude<SupplierRole, 'owner'> }) =>
      rpc('shop_add_member', { p_supplier_id: v.supplierId, p_email: v.email.trim(), p_role: v.role }),
    onSuccess: invalidate,
  });
}

export function useRemoveMember() {
  const invalidate = useInvalidateShop();
  return useMutation({ mutationFn: (memberId: string) => rpc('shop_remove_member', { p_member_id: memberId }), onSuccess: invalidate });
}

// ---------------------------------------------------------------- supplier: catalog
export function useSupplierProducts(supplierId: string, status: ProductStatus | null, query: string) {
  return useQuery({
    queryKey: shopKeys.products(supplierId, status ?? 'all', query),
    enabled: !!supplierId,
    placeholderData: (prev) => prev,
    queryFn: () => rpc<SupplierProductRow[]>('shop_supplier_products', { p_supplier_id: supplierId, p_status: status, p_query: query.trim() || null, p_limit: 100 }),
  });
}

export function useCategories() {
  return useQuery({
    queryKey: ['shop', 'categories'],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('shop_categories').select('id, slug, names, parent_id, required_documents, sort_order').order('sort_order');
      if (error) throw error;
      return data;
    },
  });
}

export function useProductEditor(productId: string | undefined) {
  return useQuery({
    queryKey: shopKeys.editor(productId ?? ''),
    enabled: !!productId,
    queryFn: async () => {
      const [p, v, i, d] = await Promise.all([
        supabase.from('shop_products').select('*').eq('id', productId!).single(),
        supabase.from('shop_product_variants').select('*').eq('product_id', productId!).order('sort_order').order('created_at'),
        supabase.from('shop_product_images').select('*').eq('product_id', productId!).order('sort_order').order('created_at'),
        supabase.from('shop_product_documents').select('*').eq('product_id', productId!).order('created_at'),
      ]);
      for (const r of [p, v, i, d]) if (r.error) throw r.error;
      return { product: p.data!, variants: v.data ?? [], images: i.data ?? [], documents: d.data ?? [] };
    },
  });
}

export function useSaveProduct() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { id?: string; values: TablesInsert<'shop_products'> }) => {
      if (v.id) {
        const { data, error } = await supabase.from('shop_products').update(v.values).eq('id', v.id).select().single();
        if (error) throw error;
        return data;
      }
      const { data, error } = await supabase.from('shop_products').insert(v.values).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useSaveVariant() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { id?: string; values: Omit<TablesInsert<'shop_product_variants'>, 'supplier_id'> }) => {
      // supplier_id is filled by the server trigger from the product.
      const row = v.values as TablesInsert<'shop_product_variants'>;
      const { error } = v.id
        ? await supabase.from('shop_product_variants').update(row).eq('id', v.id)
        : await supabase.from('shop_product_variants').insert(row);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteVariant() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('shop_product_variants').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useUploadProductImage() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { supplierId: string; productId: string; uri: string; mimeType: string; sortOrder: number }) => {
      const path = `suppliers/${v.supplierId}/products/${v.productId}/${Date.now()}.${extensionFor(v.mimeType)}`;
      await uploadFile('shop-media', path, v.uri, v.mimeType);
      const { error } = await supabase.from('shop_product_images').insert({ product_id: v.productId, storage_path: path, sort_order: v.sortOrder });
      if (error) {
        await supabase.storage.from('shop-media').remove([path]);
        throw error;
      }
    },
    onSuccess: invalidate,
  });
}

export function useDeleteProductImage() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { id: string; path: string }) => {
      const { error } = await supabase.from('shop_product_images').delete().eq('id', v.id);
      if (error) throw error;
      await supabase.storage.from('shop-media').remove([v.path]);
    },
    onSuccess: invalidate,
  });
}

export function useUploadProductDocument() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { supplierId: string; productId: string; kind: DocumentKind; uri: string; mimeType: string; fileName: string | null; isPublic: boolean }) => {
      const path = `suppliers/${v.supplierId}/products/${v.productId}/${v.kind}-${Date.now()}.${extensionFor(v.mimeType, v.fileName)}`;
      await uploadFile('shop-documents', path, v.uri, v.mimeType);
      const { error } = await supabase.from('shop_product_documents').insert({
        product_id: v.productId, kind: v.kind, storage_path: path, file_name: v.fileName, is_public: v.isPublic,
      });
      if (error) {
        await supabase.storage.from('shop-documents').remove([path]);
        throw error;
      }
    },
    onSuccess: invalidate,
  });
}

export function useDeleteProductDocument() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: async (v: { id: string; path: string }) => {
      const { error } = await supabase.from('shop_product_documents').delete().eq('id', v.id);
      if (error) throw error;
      await supabase.storage.from('shop-documents').remove([v.path]);
    },
    onSuccess: invalidate,
  });
}

export function useSubmitProduct() {
  const invalidate = useInvalidateShop();
  return useMutation({ mutationFn: (productId: string) => rpc('shop_submit_product', { p_product_id: productId }), onSuccess: invalidate });
}

export function useArchiveProduct() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: (v: { productId: string; archived: boolean }) => rpc('shop_set_product_archived', { p_product_id: v.productId, p_archived: v.archived }),
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------- platform admin
export function useAdminQueue(enabled: boolean) {
  return useQuery({ queryKey: shopKeys.adminQueue(), enabled, queryFn: () => rpc<AdminQueue>('shop_admin_queue') });
}

export function useReviewSupplier() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: (v: { supplierId: string; action: 'approve' | 'reject' | 'suspend'; reason?: string | null }) =>
      rpc('shop_review_supplier', { p_supplier_id: v.supplierId, p_action: v.action, p_reason: v.reason ?? null }),
    onSuccess: invalidate,
  });
}

export function useModerateProduct() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: (v: { productId: string; action: 'approve' | 'reject' | 'block'; reason?: string | null }) =>
      rpc('shop_moderate_product', { p_product_id: v.productId, p_action: v.action, p_reason: v.reason ?? null }),
    onSuccess: invalidate,
  });
}

export function useReviewDocument() {
  const invalidate = useInvalidateShop();
  return useMutation({
    mutationFn: (v: { documentId: string; status: Exclude<DocumentStatus, 'pending'>; note?: string | null }) =>
      rpc('shop_review_document', { p_document_id: v.documentId, p_status: v.status, p_note: v.note ?? null }),
    onSuccess: invalidate,
  });
}

export type SupplierMember = { id: string; user_id: string; role: SupplierRole; created_at: string; name: string | null; email: string };
export function useSupplierMembers(supplierId: string) {
  return useQuery({ queryKey: [...shopKeys.supplier(supplierId), 'members'], enabled: !!supplierId, queryFn: () => rpc<SupplierMember[]>('shop_list_members', { p_supplier_id: supplierId }) });
}
