/**
 * SHOP phase 1 (migration 1400): supplier lifecycle, product moderation, catalog visibility,
 * search/filters, commission priority, favorites, stock alerts, roles, storage.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { admin, as, createMaster, createUser, expectError, type TestUser } from './helpers';

type Ctx = { owner: TestUser; supplierId: string };

let platformAdmin: TestUser;
let buyer: Awaited<ReturnType<typeof createMaster>>;
let gelCategory: string;
let toolsCategory: string;

async function registerSupplier(name = 'Nail Supply PL'): Promise<Ctx> {
  const owner = await createUser();
  const [s] = await as(owner, (q) => q(`select * from public.shop_register_supplier($1, $2, $3)`, [name, `${name} sp. z o.o.`, '5250001009']));
  return { owner, supplierId: s.id };
}

async function completeSupplier(c: Ctx) {
  await as(c.owner, async (q) => {
    await q(`update public.shop_suppliers set email = 'shop@example.com', phone = '+48500100200', return_policy = '14 days',
             return_address = '{"line1":"Prosta 1","city":"Warszawa","postal_code":"00-001","country":"PL"}' where id = $1`, [c.supplierId]);
    await q(`update public.shop_supplier_private set registered_address = '{"line1":"Prosta 1","city":"Warszawa","postal_code":"00-001","country":"PL"}'
             where supplier_id = $1`, [c.supplierId]);
    await q(`insert into public.shop_shipping_options (supplier_id, name, carrier, price_minor, min_days, max_days) values ($1, 'InPost', 'inpost_locker', 1299, 1, 2)`, [c.supplierId]);
    await q(`insert into public.shop_supplier_documents (supplier_id, kind, storage_path) values ($1, 'registration', $2)`,
      [c.supplierId, `suppliers/${c.supplierId}/docs/krs.pdf`]);
  });
}

async function approvedSupplier(name?: string): Promise<Ctx> {
  const c = await registerSupplier(name);
  await completeSupplier(c);
  await as(c.owner, (q) => q(`select public.shop_submit_supplier($1, 'v1')`, [c.supplierId]));
  await as(platformAdmin, (q) => q(`select public.shop_review_supplier($1, 'approve')`, [c.supplierId]));
  return c;
}

async function draftProduct(c: Ctx, opts: { title?: string; brand?: string; category?: string; price?: number; stock?: number; sku?: string; attrs?: object } = {}) {
  return as(c.owner, async (q) => {
    const [p] = await q(
      `insert into public.shop_products (supplier_id, category_id, brand, title, description, attributes) values ($1, $2, $3, $4, $5, $6) returning *`,
      [c.supplierId, opts.category ?? toolsCategory, opts.brand ?? 'Staleks', opts.title ?? 'Pusher steel', 'Professional stainless steel tool for manicure.', JSON.stringify(opts.attrs ?? {})],
    );
    const [v] = await q(`insert into public.shop_product_variants (product_id, sku, name, price_minor, stock) values ($1, $2, 'Standard', $3, $4) returning *`,
      [p.id, opts.sku ?? `SKU-${p.id.slice(0, 8)}`, opts.price ?? 4900, opts.stock ?? 10]);
    await q(`insert into public.shop_product_images (product_id, storage_path) values ($1, $2)`, [p.id, `suppliers/${c.supplierId}/products/${p.id}/1.jpg`]);
    return { product: p, variant: v };
  });
}

async function publishedProduct(c: Ctx, opts: Parameters<typeof draftProduct>[1] = {}) {
  const r = await draftProduct(c, opts);
  await as(c.owner, (q) => q(`select public.shop_submit_product($1)`, [r.product.id]));
  await as(platformAdmin, (q) => q(`select public.shop_moderate_product($1, 'approve')`, [r.product.id]));
  return r;
}

const search = (u: TestUser, args: Record<string, unknown> = {}) => {
  const names = Object.keys(args);
  const sql = `select public.shop_search(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`;
  return as(u, (q) => q(sql, Object.values(args))).then((rows) => rows[0].r);
};

beforeAll(async () => {
  platformAdmin = await createUser();
  await admin(`insert into public.platform_admins (user_id) values ($1)`, [platformAdmin.id]);
  buyer = await createMaster('Buyer Studio');
  [{ id: gelCategory }] = await admin(`select id from public.shop_categories where slug = 'gel-polish'`);
  [{ id: toolsCategory }] = await admin(`select id from public.shop_categories where slug = 'nail-tools'`);
});

describe('suppliers', () => {
  it('registration creates owner membership and private legal data hidden from others', async () => {
    const c = await registerSupplier();
    const [m] = await admin(`select role from public.shop_supplier_members where supplier_id = $1`, [c.supplierId]);
    expect(m.role).toBe('owner');
    expect(await as(c.owner, (q) => q(`select tax_id from public.shop_supplier_private where supplier_id = $1`, [c.supplierId]))).toEqual([{ tax_id: '5250001009' }]);
    expect(await as(buyer.user, (q) => q(`select * from public.shop_suppliers where id = $1`, [c.supplierId]))).toHaveLength(0);
    expect(await as(buyer.user, (q) => q(`select * from public.shop_supplier_private where supplier_id = $1`, [c.supplierId]))).toHaveLength(0);
  });

  it('submission lists missing requirements, then goes to review and notifies admins', async () => {
    const c = await registerSupplier();
    const e = await expectError(as(c.owner, (q) => q(`select public.shop_submit_supplier($1, 'v1')`, [c.supplierId])), 'NF_SHOP_INCOMPLETE');
    expect(e.message).toContain('shipping');
    await completeSupplier(c);
    const [s] = await as(c.owner, (q) => q(`select * from public.shop_submit_supplier($1, 'v1')`, [c.supplierId]));
    expect(s.status).toBe('pending_review');
    const n = await admin(`select title, category from public.in_app_notifications where user_id = $1 and data ->> 'supplier_id' = $2`, [platformAdmin.id, c.supplierId]);
    expect(n).toEqual([{ title: 'Новая заявка поставщика', category: 'shop' }]); // admin profile locale = ru
  });

  it('only platform admins review; status cannot be set directly; rejection needs a reason', async () => {
    const c = await registerSupplier();
    await completeSupplier(c);
    await as(c.owner, (q) => q(`select public.shop_submit_supplier($1, 'v1')`, [c.supplierId]));
    await as(c.owner, (q) => q(`update public.shop_suppliers set status = 'approved', verified_at = now() where id = $1`, [c.supplierId]));
    expect((await admin(`select status from public.shop_suppliers where id = $1`, [c.supplierId]))[0].status).toBe('pending_review');
    await expectError(as(c.owner, (q) => q(`select public.shop_review_supplier($1, 'approve')`, [c.supplierId])), 'NF_FORBIDDEN');
    await expectError(as(platformAdmin, (q) => q(`select public.shop_review_supplier($1, 'reject')`, [c.supplierId])), 'NF_VALIDATION');
    await as(platformAdmin, (q) => q(`select public.shop_review_supplier($1, 'approve')`, [c.supplierId]));
    const [n] = await admin(`select title from public.in_app_notifications where user_id = $1 and data ->> 'kind' = 'supplier_approved'`, [c.owner.id]);
    expect(n.title).toBe('Ваш магазин одобрен'); // owner profile locale = ru
  });

  it('supplier limit per account', async () => {
    const u = await createUser();
    for (const n of ['A1 store', 'A2 store', 'A3 store']) await as(u, (q) => q(`select public.shop_register_supplier($1, 'X', 'Y')`, [n]));
    await expectError(as(u, (q) => q(`select public.shop_register_supplier('A4 store', 'X', 'Y')`)), 'NF_SHOP_SUPPLIER_LIMIT');
  });

  it('member roles: catalog cannot change settings, manager cannot manage members, owner is immutable', async () => {
    const c = await registerSupplier();
    const catalog = await createUser();
    const manager = await createUser();
    await as(c.owner, (q) => q(`select public.shop_add_member($1, $2, 'catalog')`, [c.supplierId, catalog.email]));
    await as(c.owner, (q) => q(`select public.shop_add_member($1, $2, 'manager')`, [c.supplierId, manager.email]));
    await expectError(as(catalog, (q) => q(`insert into public.shop_shipping_options (supplier_id, name, price_minor) values ($1, 'DPD', 1500)`, [c.supplierId])), 'row-level security');
    await expectError(as(manager, (q) => q(`select public.shop_add_member($1, $2, 'orders')`, [c.supplierId, buyer.user.email])), 'NF_FORBIDDEN');
    await expectError(as(c.owner, (q) => q(`select public.shop_add_member($1, $2, 'owner')`, [c.supplierId, manager.email])), 'NF_OWNER_IMMUTABLE');
    const [ownerRow] = await admin(`select id from public.shop_supplier_members where supplier_id = $1 and role = 'owner'`, [c.supplierId]);
    await expectError(as(c.owner, (q) => q(`select public.shop_remove_member($1)`, [ownerRow.id])), 'NF_OWNER_IMMUTABLE');
    const list = (u: TestUser) => as(u, (q) => q(`select public.shop_list_members($1) as m`, [c.supplierId])).then((r) => r[0].m);
    expect((await list(catalog)).map((x: any) => x.role)).toEqual(['owner', 'catalog', 'manager']);
    await expectError(list(buyer.user), 'NF_FORBIDDEN');
    // catalog member can create products
    const [p] = await as(catalog, (q) => q(`insert into public.shop_products (supplier_id, title) values ($1, 'Cuticle nipper') returning status`, [c.supplierId]));
    expect(p.status).toBe('draft');
  });
});

describe('products and moderation', () => {
  it('category document requirements block submission; approval publishes', async () => {
    const c = await approvedSupplier();
    const { product } = await draftProduct(c, { category: gelCategory, title: 'Gel polish #23 Nude' });
    const e = await expectError(as(c.owner, (q) => q(`select public.shop_submit_product($1)`, [product.id])), 'NF_SHOP_INCOMPLETE');
    expect(e.message).toContain('document_sds');
    await as(c.owner, (q) => q(`insert into public.shop_product_documents (product_id, kind, storage_path) values ($1, 'sds', $2)`,
      [product.id, `suppliers/${c.supplierId}/products/${product.id}/sds.pdf`]));
    await as(c.owner, (q) => q(`select public.shop_submit_product($1)`, [product.id]));
    expect((await search(buyer.user, { p_query: 'Nude' })).total).toBe(0); // pending review → invisible
    await as(platformAdmin, (q) => q(`select public.shop_moderate_product($1, 'approve')`, [product.id]));
    const r = await search(buyer.user, { p_query: 'Nude' });
    expect(r.items.map((i: any) => i.id)).toEqual([product.id]);
    expect(r.items[0].price_minor).toBe(4900);
  });

  it('suppliers cannot set status or server fields directly', async () => {
    const c = await approvedSupplier();
    const [p] = await as(c.owner, (q) => q(`insert into public.shop_products (supplier_id, title, status, sales_count) values ($1, 'Fake approved', 'approved', 999) returning status, sales_count`, [c.supplierId]));
    expect(p).toEqual({ status: 'draft', sales_count: 0 });
  });

  it('content edit of a published product returns it to review; price/stock edits do not', async () => {
    const c = await approvedSupplier();
    const { product, variant } = await publishedProduct(c, { title: 'Cuticle pusher P30' });
    await as(c.owner, (q) => q(`update public.shop_product_variants set price_minor = 5500, stock = 3 where id = $1`, [variant.id]));
    let [row] = await admin(`select status, min_price_minor from public.shop_products where id = $1`, [product.id]);
    expect(row).toEqual({ status: 'approved', min_price_minor: '5500' });
    expect(await admin(`select price_minor from public.shop_price_history where variant_id = $1 order by changed_at`, [variant.id])).toHaveLength(2);
    await as(c.owner, (q) => q(`update public.shop_products set title = 'Cuticle pusher P30 PRO' where id = $1`, [product.id]));
    [row] = await admin(`select status from public.shop_products where id = $1`, [product.id]);
    expect(row.status).toBe('pending_review');
  });

  it('rejection and blocking require a reason and notify the supplier', async () => {
    const c = await approvedSupplier();
    const { product } = await draftProduct(c);
    await as(c.owner, (q) => q(`select public.shop_submit_product($1)`, [product.id]));
    await expectError(as(platformAdmin, (q) => q(`select public.shop_moderate_product($1, 'reject')`, [product.id])), 'NF_VALIDATION');
    await as(platformAdmin, (q) => q(`select public.shop_moderate_product($1, 'reject', 'Blurry photos')`, [product.id]));
    const [n] = await admin(`select body from public.in_app_notifications where user_id = $1 and data ->> 'kind' = 'product_rejected'`, [c.owner.id]);
    expect(n.body).toContain('Blurry photos');
    // can be fixed and resubmitted
    await as(c.owner, (q) => q(`select public.shop_submit_product($1)`, [product.id]));
  });

  it('suppliers are isolated from each other', async () => {
    const a = await approvedSupplier();
    const b = await approvedSupplier();
    const { product, variant } = await draftProduct(a);
    expect(await as(b.owner, (q) => q(`select * from public.shop_products where id = $1`, [product.id]))).toHaveLength(0);
    await as(b.owner, (q) => q(`update public.shop_product_variants set price_minor = 1 where id = $1`, [variant.id]));
    expect((await admin(`select price_minor from public.shop_product_variants where id = $1`, [variant.id]))[0].price_minor).toBe('4900');
    await expectError(as(b.owner, (q) => q(`select public.shop_submit_product($1)`, [product.id])), 'NF_NOT_FOUND');
    await expectError(as(b.owner, (q) => q(`select public.shop_get_product($1)`, [product.id])), 'NF_SHOP_PRO_ONLY'); // not a buyer, not a member
  });

  it('suppliers from a suspended store disappear from the catalog', async () => {
    const c = await approvedSupplier();
    const { product } = await publishedProduct(c, { title: 'Suspended store lamp' });
    await as(platformAdmin, (q) => q(`select public.shop_review_supplier($1, 'suspend', 'Fake documents')`, [c.supplierId]));
    expect((await search(buyer.user, { p_query: 'Suspended store lamp' })).total).toBe(0);
    await expectError(as(buyer.user, (q) => q(`select public.shop_get_product($1)`, [product.id])), 'NF_NOT_FOUND');
  });
});

describe('catalog for buyers', () => {
  let c: Ctx;
  beforeAll(async () => {
    c = await approvedSupplier('Filter Test Store');
    await publishedProduct(c, { title: 'Zebra file 180', brand: 'ZetaBrand', price: 1500, attrs: { grit: '180' } });
    await publishedProduct(c, { title: 'Zebra file 100', brand: 'ZetaBrand', price: 1200, attrs: { grit: '100' } });
    await publishedProduct(c, { title: 'Zebra buffer', brand: 'OtherBrand', price: 900, stock: 0 });
  });

  it('requires a professional account', async () => {
    const plain = await createUser();
    await expectError(as(plain, (q) => q(`select public.shop_search()`)), 'NF_SHOP_PRO_ONLY');
    await expectError(as(plain, (q) => q(`select public.shop_home()`)), 'NF_SHOP_PRO_ONLY');
  });

  it('server-side filters, facets, sort and pagination', async () => {
    const all = await search(buyer.user, { p_query: 'zebra', p_supplier_id: c.supplierId, p_sort: 'price_asc' });
    expect(all.total).toBe(3);
    expect(all.items.map((i: any) => i.price_minor)).toEqual([900, 1200, 1500]);
    expect(all.facets.brands).toEqual([{ brand: 'ZetaBrand', count: 2 }, { brand: 'OtherBrand', count: 1 }]);
    expect((await search(buyer.user, { p_query: 'zebra', p_supplier_id: c.supplierId, p_brands: ['ZetaBrand'] })).total).toBe(2);
    expect((await search(buyer.user, { p_query: 'zebra', p_supplier_id: c.supplierId, p_in_stock: true })).total).toBe(2);
    expect((await search(buyer.user, { p_supplier_id: c.supplierId, p_price_min: 1000, p_price_max: 1300 })).items).toHaveLength(1);
    expect((await search(buyer.user, { p_supplier_id: c.supplierId, p_attributes: JSON.stringify({ grit: '180' }) })).items[0].title).toBe('Zebra file 180');
    const page2 = await search(buyer.user, { p_supplier_id: c.supplierId, p_sort: 'price_asc', p_limit: 2, p_offset: 2 });
    expect(page2.total).toBe(3);
    expect(page2.items.map((i: any) => i.price_minor)).toEqual([1500]);
    await expectError(search(buyer.user, { p_limit: 500 }), 'NF_VALIDATION');
  });

  it('home blocks and free mode flag', async () => {
    const [{ shop_home: h }] = await as(buyer.user, (q) => q(`select public.shop_home()`));
    expect(h.commerce_enabled).toBe(false);
    expect(h.categories).toHaveLength(14);
    expect(h.categories.find((x: any) => x.slug === 'nail-tools').name).toBe('Инструменты');
    expect(h.trusted_suppliers.some((s: any) => s.id === c.supplierId)).toBe(true);
    expect(h.new_arrivals.length).toBeGreaterThan(0);
  });

  it('product page hides stock numbers unless the supplier opts in, and never exposes legal data', async () => {
    const { product } = await publishedProduct(c, { title: 'Stock visibility test', stock: 7 });
    let [{ shop_get_product: p }] = await as(buyer.user, (q) => q(`select public.shop_get_product($1)`, [product.id]));
    expect(p.variants[0]).toMatchObject({ available: true, stock: null });
    expect(JSON.stringify(p)).not.toContain('5250001009');
    await as(c.owner, (q) => q(`update public.shop_suppliers set show_stock = true where id = $1`, [c.supplierId]));
    [{ shop_get_product: p }] = await as(buyer.user, (q) => q(`select public.shop_get_product($1)`, [product.id]));
    expect(p.variants[0].stock).toBe(7);
  });

  it('favorites only for visible products', async () => {
    const { product } = await publishedProduct(c, { title: 'Favorite me' });
    const { product: draft } = await draftProduct(c, { title: 'Hidden draft' });
    await as(buyer.user, (q) => q(`insert into public.shop_favorites (user_id, product_id) values ($1, $2)`, [buyer.user.id, product.id]));
    await expectError(as(buyer.user, (q) => q(`insert into public.shop_favorites (user_id, product_id) values ($1, $2)`, [buyer.user.id, draft.id])), 'row-level security');
    const [{ shop_my_favorites: f }] = await as(buyer.user, (q) => q(`select public.shop_my_favorites()`));
    expect(f.map((x: any) => x.id)).toContain(product.id);
    expect(f.find((x: any) => x.id === product.id).is_favorite).toBe(true);
  });

  it('back-in-stock alert fires once when stock returns; reservations are server-owned', async () => {
    const { product, variant } = await publishedProduct(c, { title: 'Restock lamp', stock: 0 });
    await as(buyer.user, (q) => q(`insert into public.shop_stock_alerts (user_id, variant_id) values ($1, $2)`, [buyer.user.id, variant.id]));
    await as(c.owner, (q) => q(`update public.shop_product_variants set stock = 5, reserved = 5 where id = $1`, [variant.id]));
    const [v] = await admin(`select reserved from public.shop_product_variants where id = $1`, [variant.id]);
    expect(v.reserved).toBe(0);
    const n = await admin(`select title, data from public.in_app_notifications where user_id = $1 and data ->> 'kind' = 'back_in_stock'`, [buyer.user.id]);
    expect(n).toHaveLength(1);
    expect(n[0].data.product_id).toBe(product.id);
    expect(n[0].title).toBe('Снова в наличии');
    // in stock now → nobody can subscribe
    const other = await createMaster('Other buyer');
    await expectError(as(other.user, (q) => q(`insert into public.shop_stock_alerts (user_id, variant_id) values ($1, $2)`, [other.user.id, variant.id])), 'row-level security');
  });
});

describe('commission rules', () => {
  it('priority product > supplier > category > default', async () => {
    const c = await approvedSupplier();
    const { product } = await draftProduct(c);
    const bps = async () => (await admin(`select app.shop_commission_bps($1) as b`, [product.id]))[0].b;
    expect(await bps()).toBe(1200);
    await admin(`insert into public.shop_commission_rules (scope, scope_id, commission_bps) values ('category', $1, 1000)`, [toolsCategory]);
    expect(await bps()).toBe(1000);
    await admin(`insert into public.shop_commission_rules (scope, scope_id, commission_bps) values ('supplier', $1, 800)`, [c.supplierId]);
    expect(await bps()).toBe(800);
    await admin(`insert into public.shop_commission_rules (scope, scope_id, commission_bps, valid_from) values ('product', $1, 500, now() + interval '1 day')`, [product.id]);
    expect(await bps()).toBe(800); // not valid yet
    await admin(`insert into public.shop_commission_rules (scope, scope_id, commission_bps) values ('product', $1, 600)`, [product.id]);
    expect(await bps()).toBe(600);
    await admin(`delete from public.shop_commission_rules where scope = 'category' and scope_id = $1`, [toolsCategory]);
  });

  it('only admins manage commission rules', async () => {
    const c = await approvedSupplier();
    await expectError(as(c.owner, (q) => q(`insert into public.shop_commission_rules (scope, scope_id, commission_bps) values ('supplier', $1, 0)`, [c.supplierId])), 'row-level security');
    expect(await as(c.owner, (q) => q(`select * from public.shop_commission_rules`))).toHaveLength(0);
  });
});

describe('storage', () => {
  it('company documents are private; public SDS of an approved product is readable by professionals', async () => {
    const c = await approvedSupplier();
    const { product } = await draftProduct(c, { category: gelCategory });
    const sds = `suppliers/${c.supplierId}/products/${product.id}/sds.pdf`;
    const krs = `suppliers/${c.supplierId}/docs/krs.pdf`;
    await as(c.owner, async (q) => {
      await q(`insert into storage.objects (bucket_id, name) values ('shop-documents', $1), ('shop-documents', $2)`, [sds, krs]);
      await q(`insert into public.shop_product_documents (product_id, kind, storage_path) values ($1, 'sds', $2)`, [product.id, sds]);
    });
    const read = (u: TestUser) => as(u, (q) => q(`select name from storage.objects where bucket_id = 'shop-documents' order by name`)).then((r) => r.map((x) => x.name));
    expect(await read(buyer.user)).toEqual([]);
    await as(c.owner, (q) => q(`select public.shop_submit_product($1)`, [product.id]));
    await as(platformAdmin, (q) => q(`select public.shop_moderate_product($1, 'approve')`, [product.id]));
    expect(await read(buyer.user)).toEqual([sds]);
    expect((await read(platformAdmin)).sort()).toEqual([krs, sds].sort());
    const other = await approvedSupplier();
    await expectError(as(other.owner, (q) => q(`insert into storage.objects (bucket_id, name) values ('shop-media', $1)`, [`suppliers/${c.supplierId}/x.jpg`])), 'row-level security');
  });
});
