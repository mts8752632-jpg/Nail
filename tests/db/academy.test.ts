/**
 * NAILFLOW ACADEMY (spec §32.14): catalog visibility, creator studio, moderation, server-verified
 * purchases, entitlements, refunds, commission ledger, payouts, reviews, reports, isolation.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, as, asAnon, createMaster, createUser, expectError, setBillingMode, type TestUser } from './helpers';

// Paid Academy (store purchases, ledgers, payouts) — production billing mode. Free mode: billing-mode.test.ts.
beforeAll(() => setBillingMode('live'));
afterAll(() => setBillingMode('free'));

type Pro = Awaited<ReturnType<typeof createMaster>>;

async function makeCreator(pro: Pro, name = 'Creator Anna') {
  const [c] = await as(pro.user, (q) => q(`select * from public.academy_become_creator($1, $2, $3)`, [name, 'Bio', 'creator-terms-2026-12']));
  return c;
}

async function makeCourse(pro: Pro, creatorId: string, title = 'Aparatowy manicure od A do Z') {
  const [cat] = await admin(`select id from public.academy_categories where slug = 'e-file-manicure'`);
  const [course] = await as(pro.user, (q) =>
    q(
      `insert into public.academy_courses (creator_id, category_id, price_tier_code, language, level, title, description, cover_path, rights_confirmed_at, tags)
       values ($1, $2, 'tier_999', 'pl', 'intermediate', $3, 'Opis lekcji', 'covers/x.jpg', now(), '{frez,manicure}') returning *`,
      [creatorId, cat.id, title],
    ),
  );
  return course;
}

/** Simulates the Cloudflare Stream webhook (service role) marking the upload as ready. */
async function readyVideo(courseId: string, duration = 1800) {
  await admin(
    `insert into public.academy_course_assets (course_id, kind, provider_asset_id, status, duration_seconds) values ($1, 'video', $2, 'ready', $3)`,
    [courseId, `cf_${randomUUID()}`, duration],
  );
}

async function makeAdmin() {
  const u = await createUser();
  await admin(`insert into public.platform_admins (user_id) values ($1)`, [u.id]);
  return u;
}

async function publishedCourse(pro: Pro, moderator: TestUser, title?: string) {
  const creator = await makeCreator(pro);
  const course = await makeCourse(pro, creator.id, title);
  await readyVideo(course.id);
  await as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id]));
  await as(moderator, (q) => q(`select public.academy_moderate_course($1, 'approved')`, [course.id]));
  return { creator, course };
}

/** What academy-verify does after the App Store Server API confirms the signed transaction. */
async function verifiedPurchase(buyer: TestUser, courseId: string, opts: { txn?: string; price?: number; tax?: number } = {}) {
  const [intent] = await as(buyer, (q) => q(`select * from public.academy_create_purchase_intent($1, 'app_store')`, [courseId]));
  const txn = opts.txn ?? `2000000${Math.floor(Math.random() * 1e9)}`;
  const [purchase] = await admin(
    `select * from app.academy_grant_purchase($1, $2, $2, $3, $4, 'PLN', $5, 'POL', now())`,
    [intent.id, txn, intent.product_id, opts.price ?? 4999, opts.tax ?? 935],
  );
  return { intent, purchase, txn };
}

describe('academy', () => {
  let moderator: TestUser;
  beforeAll(async () => {
    moderator = await makeAdmin();
  });

  it('1. client-only accounts and anon never see Academy', async () => {
    const pro = await createMaster();
    await publishedCourse(pro, moderator);
    const client = await createUser({ role: 'client' });
    await as(client, async (q) => {
      expect(await q(`select * from public.academy_courses`)).toEqual([]);
      expect(await q(`select * from public.academy_categories`)).toEqual([]);
      expect(await q(`select * from public.academy_creators`)).toEqual([]);
      expect(await q(`select * from public.academy_price_tiers`)).toEqual([]);
    });
    const [course] = await admin(`select id from public.academy_courses where creator_id = (select id from public.academy_creators where user_id = $1)`, [pro.user.id]);
    await expectError(as(client, (q) => q(`select public.academy_create_purchase_intent($1, 'app_store')`, [course.id])), 'NF_ACADEMY_PRO_ONLY');
    await expectError(as(client, (q) => q(`select public.academy_become_creator('X Y', null, 't')`)), 'NF_ACADEMY_PRO_ONLY');
    await expectError(asAnon((q) => q(`select * from public.academy_courses`)), '42501');
  });

  it('2. a professional sees the published catalog with 16 localized categories', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator, 'Francuski manicure krok po kroku');
    const viewer = await createMaster();
    await as(viewer.user, async (q) => {
      const cats = await q(`select names from public.academy_categories`);
      expect(cats).toHaveLength(16);
      for (const c of cats) expect(Object.keys(c.names).sort()).toEqual(['en', 'pl', 'ru', 'uk']);
      const found = await q(`select id from public.academy_courses where search @@ plainto_tsquery('simple', 'francuski')`);
      expect(found.map((r) => r.id)).toContain(course.id);
    });
  });

  it('3. drafts and lessons under review are visible only to their creator', async () => {
    const pro = await createMaster();
    const creator = await makeCreator(pro);
    const course = await makeCourse(pro, creator.id);
    const other = await createMaster();
    expect(await as(other.user, (q) => q(`select id from public.academy_courses where id = $1`, [course.id]))).toEqual([]);
    expect(await as(pro.user, (q) => q(`select id from public.academy_courses where id = $1`, [course.id]))).toHaveLength(1);
  });

  it('4. creator cannot self-publish or forge counters', async () => {
    const pro = await createMaster();
    const creator = await makeCreator(pro);
    const course = await makeCourse(pro, creator.id);
    await expectError(as(pro.user, (q) => q(`update public.academy_courses set status = 'published' where id = $1`, [course.id])), 'NF_FORBIDDEN');
    await expectError(as(pro.user, (q) => q(`update public.academy_courses set purchase_count = 999 where id = $1`, [course.id])), 'NF_FORBIDDEN');
    const [forged] = await as(pro.user, (q) =>
      q(`insert into public.academy_courses (creator_id, title, status, purchase_count) values ($1, 'Forged lesson', 'published', 50) returning status, purchase_count`, [creator.id]),
    );
    expect(forged).toEqual({ status: 'draft', purchase_count: 0 });
    await as(pro.user, (q) => q(`update public.academy_creators set status = 'active', sales_count = 1000 where id = $1`, [creator.id]));
    const [cr] = await admin(`select sales_count from public.academy_creators where id = $1`, [creator.id]);
    expect(cr.sales_count).toBe(0);
  });

  it('5. creating a course for another creator is rejected', async () => {
    const a = await createMaster();
    const b = await createMaster();
    const ca = await makeCreator(a);
    await makeCreator(b);
    await expectError(as(b.user, (q) => q(`insert into public.academy_courses (creator_id, title) values ($1, 'Hijack')`, [ca.id])), '42501');
  });

  it('6. submission requires a ready video, rights confirmation and terms', async () => {
    const pro = await createMaster();
    const creator = await makeCreator(pro);
    const course = await makeCourse(pro, creator.id);
    await expectError(as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id])), 'NF_ACADEMY_VIDEO_NOT_READY');
    await admin(`insert into public.academy_course_assets (course_id, kind, status) values ($1, 'video', 'processing')`, [course.id]);
    await expectError(as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id])), 'NF_ACADEMY_VIDEO_NOT_READY');
    await as(pro.user, (q) => q(`update public.academy_courses set rights_confirmed_at = null where id = $1`, [course.id]));
    await readyVideo(course.id);
    await expectError(as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id])), 'NF_ACADEMY_RIGHTS_REQUIRED');
    await as(pro.user, (q) => q(`update public.academy_courses set rights_confirmed_at = now() where id = $1`, [course.id]));
    const [v] = await as(pro.user, (q) => q(`select * from public.academy_submit_for_review($1)`, [course.id]));
    expect(v.version_no).toBe(1);
    await expectError(as(pro.user, (q) => q(`update public.academy_courses set title = 'Changed while in review' where id = $1`, [course.id])), 'NF_ACADEMY_UNDER_REVIEW');
  });

  it('7. moderation: rejection needs a reason, non-admins cannot moderate, approval publishes', async () => {
    const pro = await createMaster();
    const creator = await makeCreator(pro);
    const course = await makeCourse(pro, creator.id);
    await readyVideo(course.id);
    await as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id]));
    await expectError(as(pro.user, (q) => q(`select public.academy_moderate_course($1, 'approved')`, [course.id])), 'NF_FORBIDDEN');
    await expectError(as(moderator, (q) => q(`select public.academy_moderate_course($1, 'rejected')`, [course.id])), 'NF_VALIDATION');
    await as(moderator, (q) => q(`select public.academy_moderate_course($1, 'rejected', 'Słaba jakość wideo')`, [course.id]));
    let [c] = await admin(`select status from public.academy_courses where id = $1`, [course.id]);
    expect(c.status).toBe('rejected');
    const log = await as(pro.user, (q) => q(`select action, reason from public.academy_moderation where course_id = $1 order by created_at`, [course.id]));
    expect(log.map((l) => l.action)).toEqual(['submitted', 'rejected']);
    await as(pro.user, (q) => q(`select public.academy_submit_for_review($1, 'Lepsze światło')`, [course.id]));
    await as(moderator, (q) => q(`select public.academy_moderate_course($1, 'approved')`, [course.id]));
    [c] = await admin(`select status, published_version_id, duration_seconds from public.academy_courses where id = $1`, [course.id]);
    expect(c.status).toBe('published');
    expect(c.published_version_id).not.toBeNull();
    expect(c.duration_seconds).toBe(1800);
  });

  it('8. purchase is granted only by the server; the client cannot write purchases or entitlements', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    await expectError(as(buyer.user, (q) => q(`insert into public.academy_entitlements (user_id, course_id, source) values ($1, $2, 'purchase')`, [buyer.user.id, course.id])), '42501');
    await expectError(as(buyer.user, (q) => q(`select app.academy_grant_purchase(gen_random_uuid(), 't', 't', 'p', 1, 'PLN', 0, 'POL', now())`)), '42501');
    const [intent] = await as(buyer.user, (q) => q(`select * from public.academy_create_purchase_intent($1, 'app_store')`, [course.id]));
    expect(intent.product_id).toBe('academy_tier_999');
    expect(await as(buyer.user, (q) => q(`select 1 from public.academy_entitlements where course_id = $1`, [course.id]))).toEqual([]);
    await expectError(admin(`select app.academy_grant_purchase($1, 'tx-x', 'tx-x', 'academy_tier_4999', 4999, 'PLN', 0, 'POL', now())`, [intent.id]), 'NF_ACADEMY_PRODUCT_MISMATCH');
  });

  it('9. verified purchase unlocks the lesson; duplicate verification never double-credits', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    const { intent, purchase, txn } = await verifiedPurchase(buyer.user, course.id);
    const [again] = await admin(`select * from app.academy_grant_purchase($1, $2, $2, $3, 4999, 'PLN', 935, 'POL', now())`, [intent.id, txn, intent.product_id]);
    expect(again.id).toBe(purchase.id);
    const [counts] = await admin(
      `select (select count(*) from public.academy_sales where course_id = $1)::int as sales,
              (select count(*) from public.academy_entitlements where course_id = $1)::int as ents,
              (select purchase_count from public.academy_courses where id = $1) as pc`,
      [course.id],
    );
    expect(counts).toEqual({ sales: 1, ents: 1, pc: 1 });
    expect(await as(buyer.user, (q) => q(`select course_id from public.academy_entitlements`))).toEqual([{ course_id: course.id }]);
    await expectError(as(buyer.user, (q) => q(`select public.academy_create_purchase_intent($1, 'app_store')`, [course.id])), 'NF_ACADEMY_ALREADY_OWNED');
    // A creator cannot buy their own lesson.
    await expectError(as(pro.user, (q) => q(`select public.academy_create_purchase_intent($1, 'play_store')`, [course.id])), 'NF_ACADEMY_OWN_COURSE');
    expect(creator.id).toBeTruthy();
  });

  it('10. restore = account sync: entitlements are tied to the account, not the device', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    await verifiedPurchase(buyer.user, course.id);
    // New device = same account, fresh session: the library comes from the server.
    const lib = await as(buyer.user, (q) =>
      q(`select c.id from public.academy_entitlements e join public.academy_courses c on c.id = e.course_id where e.revoked_at is null`),
    );
    expect(lib).toEqual([{ id: course.id }]);
  });

  it('11. purchased lessons survive PRO subscription expiry', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    await verifiedPurchase(buyer.user, course.id);
    await admin(`update public.subscriptions set status = 'expired', trial_ends_at = now() - interval '1 day' where business_id = $1`, [buyer.business.id]);
    await admin(`update public.businesses set trial_ends_at = now() - interval '1 day' where id = $1`, [buyer.business.id]);
    const rows = await as(buyer.user, async (q) => {
      await q(`select public.academy_save_progress($1, 120, 1800)`, [course.id]);
      return q(`select id from public.academy_courses where id = $1`, [course.id]);
    });
    expect(rows).toHaveLength(1);
  });

  it('12. watch progress: only owners can save it, completion at 95 %, private to the user', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    const stranger = await createMaster();
    await expectError(as(stranger.user, (q) => q(`select public.academy_save_progress($1, 10)`, [course.id])), 'NF_ACADEMY_NOT_PURCHASED');
    await verifiedPurchase(buyer.user, course.id);
    const [p1] = await as(buyer.user, (q) => q(`select * from public.academy_save_progress($1, 600, 1800)`, [course.id]));
    expect(p1.completed).toBe(false);
    const [p2] = await as(buyer.user, (q) => q(`select * from public.academy_save_progress($1, 1750, 1800)`, [course.id]));
    expect(p2.completed).toBe(true);
    const [p3] = await as(buyer.user, (q) => q(`select * from public.academy_save_progress($1, 30, 1800)`, [course.id]));
    expect(p3).toMatchObject({ completed: true, position_seconds: 30 });
    expect(await as(pro.user, (q) => q(`select * from public.academy_watch_progress`))).toEqual([]);
  });

  it('13. commission split: distributable = gross − VAT − store fee, creator gets 80 %', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    await verifiedPurchase(buyer.user, course.id, { price: 4999, tax: 935 });
    const [sale] = await admin(`select * from public.academy_sales where course_id = $1`, [course.id]);
    // net of VAT 4064, store fee 15 % = 610, distributable 3454, creator 80 % = 2763, platform 691
    expect([Number(sale.tax_minor), Number(sale.store_fee_minor), Number(sale.distributable_minor)]).toEqual([935, 610, 3454]);
    const [cm] = await admin(`select * from public.academy_commissions where sale_id = $1`, [sale.id]);
    expect([Number(cm.creator_amount_minor), Number(cm.platform_amount_minor), cm.creator_share_bps]).toEqual([2763, 691, 8000]);
    const [bal] = await as(pro.user, (q) => q(`select pending_minor, available_minor from public.academy_creator_balances where creator_id = $1`, [creator.id]));
    expect([Number(bal.pending_minor), Number(bal.available_minor)]).toEqual([2763, 0]);
  });

  it('14. creators see sales but never buyer identities', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    await verifiedPurchase(buyer.user, course.id);
    const rows = await as(pro.user, (q) => q(`select id, gross_minor from public.academy_sales where course_id = $1`, [course.id]));
    expect(rows).toHaveLength(1);
    await expectError(as(pro.user, (q) => q(`select buyer_id from public.academy_sales`)), '42501');
    expect(await as(pro.user, (q) => q(`select * from public.academy_purchases`))).toEqual([]);
    expect(await as(pro.user, (q) => q(`select * from public.academy_entitlements where course_id = $1`, [course.id]))).toEqual([]);
  });

  it('15. hold period: earnings become available only after maturity; balances match the ledger', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    const b1 = await createMaster();
    const b2 = await createMaster();
    await verifiedPurchase(b1.user, course.id);
    await verifiedPurchase(b2.user, course.id);
    await admin(`select app.academy_release_matured_sales(now())`);
    let [bal] = await admin(`select * from public.academy_creator_balances where creator_id = $1`, [creator.id]);
    expect(Number(bal.available_minor)).toBe(0);
    const [released] = await admin(`select app.academy_release_matured_sales(now() + interval '46 days') as n`);
    expect(released.n).toBeGreaterThanOrEqual(2); // global job: also releases other creators' sales
    [bal] = await admin(`select * from public.academy_creator_balances where creator_id = $1`, [creator.id]);
    expect([Number(bal.pending_minor), Number(bal.available_minor)]).toEqual([0, 2763 * 2]);
    const [ledger] = await admin(
      `select coalesce(sum(cm.creator_amount_minor), 0)::bigint as total from public.academy_commissions cm where cm.creator_id = $1`,
      [creator.id],
    );
    expect(Number(ledger.total)).toBe(Number(bal.pending_minor) + Number(bal.available_minor) + Number(bal.paid_out_minor));
  });

  it('16. refund revokes access, reverses the commission with a negative line and is idempotent', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    const { txn } = await verifiedPurchase(buyer.user, course.id);
    await admin(`select app.academy_process_refund('app_store', $1, 'notif-1', 'REFUND', now())`, [txn]);
    await admin(`select app.academy_process_refund('app_store', $1, 'notif-1', 'REFUND', now())`, [txn]);
    expect(await as(buyer.user, (q) => q(`select 1 from public.academy_entitlements where revoked_at is null`))).toEqual([]);
    await expectError(as(buyer.user, (q) => q(`select public.academy_save_progress($1, 10)`, [course.id])), 'NF_ACADEMY_NOT_PURCHASED');
    const lines = await admin(`select kind, creator_amount_minor::int as amt from public.academy_commissions where creator_id = $1 order by created_at, kind desc`, [creator.id]);
    expect(lines).toEqual([{ kind: 'sale', amt: 2763 }, { kind: 'refund_reversal', amt: -2763 }]);
    const [bal] = await admin(`select pending_minor::int, available_minor::int from public.academy_creator_balances where creator_id = $1`, [creator.id]);
    expect(bal).toEqual({ pending_minor: 0, available_minor: 0 });
    expect((await admin(`select count(*)::int as n from public.academy_refunds`)).length).toBe(1);
    // The buyer can purchase again after a refund.
    await verifiedPurchase(buyer.user, course.id);
    expect(await as(buyer.user, (q) => q(`select 1 from public.academy_entitlements where revoked_at is null`))).toHaveLength(1);
  });

  it('17. refund after payout puts the balance negative (offset against future earnings)', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    const { txn } = await verifiedPurchase(buyer.user, course.id);
    await verifiedPurchase((await createMaster()).user, course.id);
    await admin(`select app.academy_release_matured_sales(now() + interval '46 days')`);
    await admin(
      `insert into public.academy_payout_accounts (creator_id, status, payouts_enabled, payout_currency) values ($1, 'verified', true, 'PLN')`,
      [creator.id],
    );
    const [p] = await as(pro.user, (q) => q(`select * from public.academy_request_payout(5500, 'PLN')`));
    await admin(`select app.academy_settle_payout($1, 'paid', 'po_neg')`, [p.id]);
    await admin(`select app.academy_process_refund('app_store', $1, null, 'chargeback', now())`, [txn]);
    const [bal] = await admin(`select available_minor::int from public.academy_creator_balances where creator_id = $1`, [creator.id]);
    expect(bal.available_minor).toBe(2763 * 2 - 5500 - 2763);
    await expectError(as(pro.user, (q) => q(`select public.academy_request_payout(5000, 'PLN')`)), 'NF_ACADEMY_INSUFFICIENT_BALANCE');
  });

  it('18. payouts: verified account, minimum, available balance, reservation and settlement', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    for (let i = 0; i < 3; i++) await verifiedPurchase((await createMaster()).user, course.id);
    await admin(`select app.academy_release_matured_sales(now() + interval '46 days')`);
    await expectError(as(pro.user, (q) => q(`select public.academy_request_payout(5000, 'PLN')`)), 'NF_ACADEMY_PAYOUT_NOT_VERIFIED');
    await admin(
      `insert into public.academy_payout_accounts (creator_id, provider_account_id, status, payouts_enabled, seller_type, legal_name, country, payout_currency)
       values ($1, $2, 'verified', true, 'individual', 'Anna Kowalska', 'PL', 'PLN')`,
      [creator.id, `acct_${randomUUID().slice(0, 8)}`],
    );
    await expectError(as(pro.user, (q) => q(`select public.academy_request_payout(100, 'PLN')`)), 'NF_ACADEMY_PAYOUT_TOO_SMALL');
    await expectError(as(pro.user, (q) => q(`select public.academy_request_payout(9000, 'PLN')`)), 'NF_ACADEMY_INSUFFICIENT_BALANCE');
    const [p] = await as(pro.user, (q) => q(`select * from public.academy_request_payout(5000, 'PLN')`));
    // available 8289, reserved 5000 → a second request for 5000 exceeds the unreserved remainder.
    await expectError(as(pro.user, (q) => q(`select public.academy_request_payout(5000, 'PLN')`)), 'NF_ACADEMY_INSUFFICIENT_BALANCE');
    await admin(`select app.academy_settle_payout($1, 'paid', 'po_123')`, [p.id]);
    await admin(`select app.academy_settle_payout($1, 'paid', 'po_123')`, [p.id]);
    const [bal] = await admin(`select available_minor::int, reserved_minor::int, paid_out_minor::int from public.academy_creator_balances where creator_id = $1`, [creator.id]);
    expect(bal).toEqual({ available_minor: 2763 * 3 - 5000, reserved_minor: 0, paid_out_minor: 5000 });
    const other = await createMaster();
    expect(await as(other.user, (q) => q(`select * from public.academy_payouts`))).toEqual([]);
    expect(await as(other.user, (q) => q(`select * from public.academy_payout_accounts`))).toEqual([]);
    expect(await as(other.user, (q) => q(`select * from public.academy_creator_balances`))).toEqual([]);
  });

  it('19. reviews: buyers only, one per lesson, aggregates by trigger, creator replies', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    const stranger = await createMaster();
    await expectError(as(stranger.user, (q) => q(`insert into public.academy_reviews (course_id, user_id, author_name, rating) values ($1, $2, 'x', 5)`, [course.id, stranger.user.id])), 'NF_ACADEMY_NOT_PURCHASED');
    await expectError(as(pro.user, (q) => q(`insert into public.academy_reviews (course_id, user_id, author_name, rating) values ($1, $2, 'x', 5)`, [course.id, pro.user.id])), 'NF_ACADEMY_NOT_PURCHASED');
    await verifiedPurchase(buyer.user, course.id);
    const [r] = await as(buyer.user, (q) =>
      q(`insert into public.academy_reviews (course_id, user_id, author_name, rating, body, status) values ($1, $2, 'Fake Name', 4, 'Świetnie', 'published') returning *`, [course.id, buyer.user.id]),
    );
    expect(r.author_name).toBe('Test');
    await expectError(as(buyer.user, (q) => q(`insert into public.academy_reviews (course_id, user_id, author_name, rating) values ($1, $2, 'x', 5)`, [course.id, buyer.user.id])), '23505');
    let [c] = await admin(`select rating_avg::float, rating_count from public.academy_courses where id = $1`, [course.id]);
    expect(c).toEqual({ rating_avg: 4, rating_count: 1 });
    await as(pro.user, (q) => q(`select public.academy_reply_to_review($1, 'Dziękuję!')`, [r.id]));
    await expectError(as(stranger.user, (q) => q(`select public.academy_reply_to_review($1, 'spam')`, [r.id])), 'NF_NOT_FOUND');
    await as(buyer.user, (q) => q(`update public.academy_reviews set creator_reply = 'forged', rating = 5 where id = $1`, [r.id]));
    const [rr] = await admin(`select creator_reply, rating from public.academy_reviews where id = $1`, [r.id]);
    expect(rr).toEqual({ creator_reply: 'Dziękuję!', rating: 5 });
    [c] = await admin(`select rating_avg::float from public.academy_creators where id = $1`, [creator.id]);
    expect(c.rating_avg).toBe(5);
  });

  it('20. reports go to the admin queue only; one report per target per user', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const reporter = await createMaster();
    await as(reporter.user, (q) =>
      q(`insert into public.academy_reports (reporter_id, target_type, target_id, reason, body) values ($1, 'course', $2, 'copyright', 'Kopia mojego kursu')`, [reporter.user.id, course.id]),
    );
    await expectError(as(reporter.user, (q) => q(`insert into public.academy_reports (reporter_id, target_type, target_id, reason) values ($1, 'course', $2, 'spam')`, [reporter.user.id, course.id])), '23505');
    expect(await as(pro.user, (q) => q(`select * from public.academy_reports`))).toEqual([]);
    expect(await as(moderator, (q) => q(`select * from public.academy_reports where target_id = $1`, [course.id]))).toHaveLength(1);
    const client = await createUser({ role: 'client' });
    await expectError(as(client, (q) => q(`insert into public.academy_reports (reporter_id, target_type, target_id, reason) values ($1, 'course', $2, 'spam')`, [client.id, course.id])), '42501');
  });

  it('21. blocking a creator hides the catalog but buyers keep access; removal for illegality revokes', async () => {
    const pro = await createMaster();
    const { course, creator } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    const browser = await createMaster();
    await verifiedPurchase(buyer.user, course.id);
    await expectError(as(moderator, (q) => q(`select public.academy_set_creator_status($1, 'suspended', '')`, [creator.id])), 'NF_VALIDATION');
    await as(moderator, (q) => q(`select public.academy_set_creator_status($1, 'suspended', 'Naruszenie regulaminu')`, [creator.id]));
    expect(await as(browser.user, (q) => q(`select id from public.academy_courses where id = $1`, [course.id]))).toEqual([]);
    await expectError(as(browser.user, (q) => q(`select public.academy_create_purchase_intent($1, 'app_store')`, [course.id])), 'NF_NOT_FOUND');
    expect(await as(buyer.user, (q) => q(`select id from public.academy_courses where id = $1`, [course.id]))).toHaveLength(1);
    await expectError(as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id])), 'NF_ACADEMY_CREATOR_BLOCKED');
    await as(moderator, (q) => q(`select public.academy_moderate_course($1, 'removed', 'Naruszenie praw autorskich')`, [course.id]));
    expect(await as(buyer.user, (q) => q(`select 1 from public.academy_entitlements where revoked_at is null`))).toEqual([]);
  });

  it('22. a new version goes through moderation while the old one stays live for buyers', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const [before] = await admin(`select published_version_id from public.academy_courses where id = $1`, [course.id]);
    await as(pro.user, (q) => q(`update public.academy_courses set description = 'Nowa wersja' where id = $1`, [course.id]));
    await readyVideo(course.id, 2400);
    await as(pro.user, (q) => q(`select public.academy_submit_for_review($1, 'Nowe wideo')`, [course.id]));
    let [c] = await admin(`select status, published_version_id from public.academy_courses where id = $1`, [course.id]);
    expect(c).toEqual({ status: 'under_review', published_version_id: before.published_version_id });
    await as(moderator, (q) => q(`select public.academy_moderate_course($1, 'rejected', 'Za ciemno')`, [course.id]));
    [c] = await admin(`select status, published_version_id from public.academy_courses where id = $1`, [course.id]);
    expect(c).toEqual({ status: 'published', published_version_id: before.published_version_id });
    await as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id]));
    await as(moderator, (q) => q(`select public.academy_moderate_course($1, 'approved')`, [course.id]));
    const versions = await admin(`select version_no, status from public.academy_course_versions where course_id = $1 order by version_no`, [course.id]);
    expect(versions).toEqual([
      { version_no: 1, status: 'superseded' },
      { version_no: 2, status: 'rejected' },
      { version_no: 3, status: 'approved' },
    ]);
  });

  it('23. provider asset IDs are never exposed to buyers', async () => {
    const pro = await createMaster();
    const { course } = await publishedCourse(pro, moderator);
    const buyer = await createMaster();
    await verifiedPurchase(buyer.user, course.id);
    expect(await as(buyer.user, (q) => q(`select * from public.academy_course_assets where course_id = $1`, [course.id]))).toEqual([]);
    expect(await as(pro.user, (q) => q(`select * from public.academy_course_assets where course_id = $1`, [course.id]))).toHaveLength(1);
  });
});
