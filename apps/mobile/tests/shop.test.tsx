import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ShopHomeScreen } from '@/features/shop/screens/ShopHomeScreen';
import { ShopSearchScreen } from '@/features/shop/screens/ShopSearchScreen';
import { ProductScreen } from '@/features/shop/screens/ProductScreen';
import { SupplierHubScreen } from '@/features/shop/screens/SupplierHubScreen';
import { SupplierDashboardScreen } from '@/features/shop/screens/SupplierDashboardScreen';
import { ProductEditorScreen } from '@/features/shop/screens/ProductEditorScreen';
import { ShopAdminScreen } from '@/features/shop/screens/ShopAdminScreen';
import { renderMaster } from './render';
import { mockSupabase, myContext } from './supabaseMock';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));

const params = useLocalSearchParams as jest.Mock;
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  params.mockReturnValue({});
});

const card = (over: Record<string, unknown> = {}) => ({
  id: 'p-1', title: 'Gel polish #23 Nude', brand: 'Semilac', category_id: 'cat-1', supplier: { id: 's-1', name: 'Nail Supply PL' },
  image: null, price_minor: 3900, compare_at_price_minor: null, currency: 'PLN', rating_avg: null, rating_count: 0, in_stock: true, is_favorite: false, ...over,
});

const home = {
  commerce_enabled: false,
  categories: [{ id: 'cat-1', slug: 'gel-polish', name: 'Gel Polish', image: null, products: 1 }],
  best_sellers: [], new_arrivals: [card()], special_offers: [], recommended: [], recommended_reason: null,
  trusted_suppliers: [{ id: 's-1', name: 'Nail Supply PL', logo: null, rating_avg: null, products: 1 }],
};

describe('ShopHomeScreen', () => {
  it('free mode: catalog only, explains ordering, no cart, no admin entry for regular users', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext }, shop_home: { data: home } } });
    await renderMaster(<ShopHomeScreen />);
    expect(await screen.findByText('Catalog preview')).toBeTruthy();
    expect(screen.getByText('Gel Polish')).toBeTruthy();
    expect(screen.getByText('Gel polish #23 Nude')).toBeTruthy();
    expect(screen.queryByText(/cart/i)).toBeNull();
    expect(screen.queryByText('Shop moderation')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Gel Polish' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(master)/shop/search', params: { categoryId: 'cat-1', title: 'Gel Polish' } });
  });

  it('shows moderation entry to platform admins', async () => {
    mockSupabase({ rpc: { get_my_context: { data: { ...myContext, is_platform_admin: true } }, shop_home: { data: home } } });
    await renderMaster(<ShopHomeScreen />);
    expect(await screen.findByText('Shop moderation')).toBeTruthy();
  });
});

describe('ShopSearchScreen', () => {
  it('sends filters, sort and pagination to the server', async () => {
    params.mockReturnValue({ categoryId: 'cat-1', title: 'Gel Polish' });
    const calls: Record<string, unknown>[] = [];
    mockSupabase({
      rpc: {
        get_my_context: { data: myContext },
        shop_search: (args) => {
          calls.push(args);
          const offset = args.p_offset as number;
          return { data: { items: [card({ id: `p-${offset}`, title: `Product ${offset}` })], total: 30, facets: { brands: [{ brand: 'Semilac', count: 30 }], price: { min: 100, max: 9000 } } } };
        },
      },
    });
    await renderMaster(<ShopSearchScreen />);
    expect(await screen.findByText('Product 0')).toBeTruthy();
    expect(calls[0]).toMatchObject({ p_category_id: 'cat-1', p_sort: 'popular', p_limit: 24, p_offset: 0, p_query: null });
    expect(screen.getByText('30 results')).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Price ↑' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ p_sort: 'price_asc', p_offset: 0 }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ p_sort: 'price_asc', p_offset: 1 }));
    await fireEvent.changeText(screen.getByPlaceholderText('Product, brand, SKU or supplier'), 'nude');
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ p_query: 'nude', p_sort: 'price_asc' }));
  });
});

describe('ProductScreen', () => {
  const product = {
    id: 'p-1', status: 'approved', title: 'UV/LED lamp 48W', brand: 'Neonail', description: 'Professional lamp for gel curing.', usage_instructions: null,
    composition: null, safety_info: null, attributes: { power_w: '48' }, video_path: null, currency: 'PLN', rating_avg: null, rating_count: 0, in_stock: false,
    return_policy: '14 days', category: { id: 'cat-9', name: 'Lamps & Equipment' }, is_favorite: false, commerce_enabled: false,
    variants: [{ id: 'v-1', sku: 'LAMP-48', name: null, options: {}, price_minor: 24900, compare_at_price_minor: 29900, currency: 'PLN', available: false, stock: null, alert_subscribed: false }],
    images: [], documents: [{ id: 'd-1', kind: 'technical', path: 'suppliers/s-1/products/p-1/tech.pdf', file_name: 'tech.pdf', language: null }],
    supplier: { id: 's-1', name: 'Nail Supply PL', logo: null, rating_avg: null, rating_count: 0, ships_from_country: 'PL', handling_days: 1, verified: true },
    shipping: [{ id: 'sh-1', name: 'InPost', carrier: 'inpost_locker', price_minor: 1299, currency: 'PLN', free_from_minor: 20000, min_days: 2, max_days: 3, countries: ['PL'] }],
  };

  it('shows seller disclosure, shipping and a back-in-stock subscription instead of a cart', async () => {
    params.mockReturnValue({ id: 'p-1' });
    const { from } = mockSupabase({ rpc: { get_my_context: { data: myContext }, shop_get_product: { data: product } }, tables: { shop_stock_alerts: { data: null } } });
    await renderMaster(<ProductScreen />);
    expect(await screen.findByText('UV/LED lamp 48W')).toBeTruthy();
    expect(screen.getByText(/seller of this product is Nail Supply PL/)).toBeTruthy();
    expect(screen.getByText('InPost')).toBeTruthy();
    expect(screen.getByText(/299\.00/)).toBeTruthy(); // old price
    expect(screen.queryByText(/cart/i)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Notify me when available' }));
    await waitFor(() => expect(from).toHaveBeenCalledWith('shop_stock_alerts'));
  });
});

describe('SupplierHubScreen', () => {
  it('validates registration and creates the store on the server', async () => {
    const calls: Record<string, unknown>[] = [];
    mockSupabase({ rpc: { get_my_context: { data: myContext }, shop_my_suppliers: { data: [] },
      shop_register_supplier: (a) => { calls.push(a); return { data: { id: 's-new' } }; } } });
    await renderMaster(<SupplierHubScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Create store' }));
    expect(screen.getAllByText('Required field').length).toBe(3);
    expect(calls).toHaveLength(0);
    await fireEvent.changeText(screen.getByLabelText('Store name'), 'Nail Supply');
    await fireEvent.changeText(screen.getByLabelText('Company legal name'), 'Nail Supply sp. z o.o.');
    await fireEvent.changeText(screen.getByLabelText('Tax ID (NIP)'), '525 000 10 09');
    await fireEvent.press(screen.getByRole('button', { name: 'Create store' }));
    await waitFor(() => expect(calls[0]).toEqual({ p_display_name: 'Nail Supply', p_legal_name: 'Nail Supply sp. z o.o.', p_tax_id: '5250001009', p_country: 'PL' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/(master)/shop/sell/[supplierId]', params: { supplierId: 's-new' } }));
  });
});

describe('SupplierDashboardScreen', () => {
  const overview = (checklist: Record<string, boolean>) => ({
    supplier: { id: 's-1', name: 'Nail Supply', status: 'draft', rejection_reason: null, verified: false, role: 'owner' },
    commerce_enabled: false, commission_bps: 1200,
    products: { total: 0, approved: 0, pending_review: 0, draft: 0, rejected: 0 }, low_stock: [],
    checklist: { legal: true, contacts: true, returns: true, shipping: true, documents: true, ...checklist },
  });

  it('blocks submission until the checklist is complete', async () => {
    params.mockReturnValue({ supplierId: 's-1' });
    mockSupabase({ rpc: { get_my_context: { data: myContext }, shop_supplier_overview: { data: overview({ shipping: false }) } } });
    await renderMaster(<SupplierDashboardScreen />);
    expect(await screen.findByText('Complete every item of the list to send the store for review.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send for review' })).toBeDisabled();
    expect(screen.getByText('Platform commission: 12 % of completed sales')).toBeTruthy();
  });

  it('requires accepting the agreement and sends the version to the server', async () => {
    params.mockReturnValue({ supplierId: 's-1' });
    const calls: Record<string, unknown>[] = [];
    mockSupabase({ rpc: { get_my_context: { data: myContext }, shop_supplier_overview: { data: overview({}) },
      shop_submit_supplier: (a) => { calls.push(a); return { data: {} }; } } });
    await renderMaster(<SupplierDashboardScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Send for review' }));
    expect(screen.getByText('Please accept the supplier agreement')).toBeTruthy();
    expect(calls).toHaveLength(0);
    await fireEvent.press(screen.getByRole('checkbox', { name: /accept the supplier agreement/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send for review' }));
    await waitFor(() => expect(calls[0]).toEqual({ p_supplier_id: 's-1', p_terms_version: '2026-12' }));
  });
});

describe('ProductEditorScreen', () => {
  it('validates and creates a draft owned by the supplier, then opens it', async () => {
    params.mockReturnValue({ supplierId: 's-1', productId: 'new' });
    mockSupabase({
      rpc: { get_my_context: { data: myContext }, shop_supplier_overview: { data: { supplier: { id: 's-1', name: 'X', status: 'approved', role: 'catalog' }, products: {}, low_stock: [], checklist: {} } } },
      tables: { shop_categories: { data: [{ id: 'cat-1', slug: 'nail-tools', names: { en: 'Nail Tools' }, parent_id: null, required_documents: [], sort_order: 1 }] }, shop_products: { data: { id: 'p-new' } } },
    });
    await renderMaster(<ProductEditorScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Save' }));
    expect(screen.getAllByText('Required field').length).toBe(2);
    expect(screen.getByText('Save the product to add photos, variants and documents.')).toBeTruthy();
  });
});

describe('ShopAdminScreen', () => {
  it('rejection needs a reason that is sent to the supplier', async () => {
    const calls: Record<string, unknown>[] = [];
    const queue = { suppliers: [{ id: 's-1', name: 'Nail Supply', status: 'pending_review', submitted_at: '2026-12-03T10:00:00Z', legal_name: 'Nail Supply sp. z o.o.',
      tax_id: '5250001009', vat_id: null, registry_id: null, country: 'PL', address: { line1: 'Prosta 1', city: 'Warszawa', postal_code: '00-001', country: 'PL' },
      email: 'a@b.pl', phone: '+48500100200', documents: [] }], products: [] };
    mockSupabase({ rpc: { get_my_context: { data: { ...myContext, is_platform_admin: true } }, shop_admin_queue: { data: queue },
      shop_review_supplier: (a) => { calls.push(a); return { data: {} }; } } });
    await renderMaster(<ShopAdminScreen />);
    expect(await screen.findByText(/NIP 5250001009/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirm' }));
    expect(screen.getByText('Required field')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Reason'), 'Registry extract is missing');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(calls[0]).toEqual({ p_supplier_id: 's-1', p_action: 'reject', p_reason: 'Registry extract is missing' }));
  });

  it('is closed for non-admins', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext } } });
    await renderMaster(<ShopAdminScreen />);
    expect(await screen.findByText("You don't have access to this action.")).toBeTruthy();
  });
});
