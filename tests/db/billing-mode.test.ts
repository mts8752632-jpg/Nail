/**
 * Free testing mode (migration 1300): everything that involves money is switched off on the server,
 * while the paid flows stay intact for billing_mode = 'live' (covered in academy/tenancy tests).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admin, as, asAnon, createClient, createMaster, createUser, expectError, setBillingMode, type TestUser } from './helpers';

type Pro = Awaited<ReturnType<typeof createMaster>>;

beforeAll(() => setBillingMode('free'));
afterAll(() => setBillingMode('free'));

const expire = async (pro: Pro) => {
  await admin(`update public.subscriptions set status = 'expired', trial_ends_at = now() - interval '1 day' where business_id = $1`, [pro.business.id]);
  await admin(`update public.businesses set trial_ends_at = now() - interval '1 day' where id = $1`, [pro.business.id]);
};

async function moderator() {
  const u = await createUser();
  await admin(`insert into public.platform_admins (user_id) values ($1)`, [u.id]);
  return u;
}

/** A creator lesson without any price tier, video stored in Supabase Storage. */
async function freeLesson(pro: Pro, mod: TestUser) {
  const [creator] = await as(pro.user, (q) => q(`select * from public.academy_become_creator('Anna', 'Bio', 'creator-terms-2026-12')`));
  const [cat] = await admin(`select id from public.academy_categories where slug = 'e-file-manicure'`);
  const [course] = await as(pro.user, (q) => q(
    `insert into public.academy_courses (creator_id, category_id, language, level, title, cover_path, rights_confirmed_at)
     values ($1, $2, 'pl', 'beginner', 'Lekcja testowa', 'covers/x.jpg', now()) returning *`, [creator.id, cat.id]));
  const path = `${course.id}/lesson.mp4`;
  await as(pro.user, (q) => q(`insert into storage.objects (bucket_id, name, metadata) values ('academy-videos', $1, '{"size": 1048576}')`, [path]));
  const [asset] = await as(pro.user, (q) => q(`select * from public.academy_register_storage_video($1, $2, 600)`, [course.id, path]));
  expect(asset).toMatchObject({ provider: 'supabase_storage', status: 'ready' });
  expect(Number(asset.size_bytes)).toBe(1048576);
  await as(pro.user, (q) => q(`select public.academy_submit_for_review($1)`, [course.id]));
  await as(mod, (q) => q(`select public.academy_moderate_course($1, 'approved')`, [course.id]));
  return { creator, course, path };
}

describe('free testing mode', () => {
  it('app config tells the app that billing is off (also before sign-in)', async () => {
    const [r] = await asAnon((q) => q(`select public.get_app_config() as c`));
    expect(r.c).toEqual({ billing_mode: 'free', academy_video_provider: 'supabase_storage', trial_days: 14 });
  });

  it('a business with an expired trial keeps full access, all features and Studio seats', async () => {
    const pro = await createMaster();
    await expire(pro);
    const c = await createClient(pro.user, pro.business.id);
    expect(c.id).toBeTruthy();
    const [{ ctx }] = await as(pro.user, (q) => q(`select public.get_my_context() as ctx`));
    expect(ctx.memberships[0].has_access).toBe(true);
    const [f] = await admin(`select app.business_feature($1, 'team') as team, app.business_staff_limit($1) as seats`, [pro.business.id]);
    expect(f).toEqual({ team: true, seats: 5 });
  });

  it('no payment rows can be created: purchase intents and payouts are refused', async () => {
    const pro = await createMaster();
    const buyer = await createMaster();
    const { course } = await freeLesson(pro, await moderator());
    await expectError(as(buyer.user, (q) => q(`select public.academy_create_purchase_intent($1, 'app_store')`, [course.id])), 'NF_BILLING_DISABLED');
    await expectError(
      admin(`insert into public.academy_purchase_intents (user_id, course_id, store, product_id) values ($1, $2, 'app_store', 'x')`, [buyer.user.id, course.id]),
      'NF_BILLING_DISABLED',
    );
    const [n] = await admin(`select (select count(*) from public.academy_sales where course_id = $1)::int + (select count(*) from public.academy_payouts where creator_id = (select creator_id from public.academy_courses where id = $1))::int as n`, [course.id]);
    expect(n.n).toBe(0);
  });

  it('a lesson without price is published and any professional adds it to the library for free', async () => {
    const pro = await createMaster();
    const buyer = await createMaster();
    const outsider = await createUser();
    const { course, path } = await freeLesson(pro, await moderator());
    // Before claiming: the video file is not readable.
    expect(await as(buyer.user, (q) => q(`select name from storage.objects where bucket_id = 'academy-videos' and name = $1`, [path]))).toHaveLength(0);
    const [e] = await as(buyer.user, (q) => q(`select * from public.academy_claim_free($1)`, [course.id]));
    expect(e).toMatchObject({ source: 'free_access', purchase_id: null });
    expect(await as(buyer.user, (q) => q(`select name from storage.objects where bucket_id = 'academy-videos' and name = $1`, [path]))).toHaveLength(1);
    await expectError(as(buyer.user, (q) => q(`select public.academy_claim_free($1)`, [course.id])), 'NF_ACADEMY_ALREADY_OWNED');
    await expectError(as(pro.user, (q) => q(`select public.academy_claim_free($1)`, [course.id])), 'NF_ACADEMY_OWN_COURSE');
    await expectError(as(outsider, (q) => q(`select public.academy_claim_free($1)`, [course.id])), 'NF_ACADEMY_PRO_ONLY');
    const [s] = await admin(`select count(*)::int as n from public.academy_purchases where course_id = $1`, [course.id]);
    expect(s.n).toBe(0);
  });

  it('only the course creator can upload and register lesson videos', async () => {
    const pro = await createMaster();
    const other = await createMaster();
    const [creator] = await as(pro.user, (q) => q(`select * from public.academy_become_creator('Anna', 'Bio', 'creator-terms-2026-12')`));
    const [course] = await as(pro.user, (q) => q(
      `insert into public.academy_courses (creator_id, title) values ($1, 'Szkic lekcji') returning *`, [creator.id]));
    await expectError(as(other.user, (q) => q(`insert into storage.objects (bucket_id, name) values ('academy-videos', $1)`, [`${course.id}/x.mp4`])), 'row-level security');
    await expectError(as(pro.user, (q) => q(`select public.academy_register_storage_video($1, $2, 60)`, [course.id, `${course.id}/missing.mp4`])), 'NF_ACADEMY_VIDEO_NOT_READY');
    await expectError(as(other.user, (q) => q(`select public.academy_register_storage_video($1, $2, 60)`, [course.id, `${course.id}/x.mp4`])), 'NF_NOT_FOUND');
  });

  it('switching to live: free claims stop, lessons need a price, and every business gets a fresh trial', async () => {
    const pro = await createMaster();
    await expire(pro);
    const buyer = await createMaster();
    const { course } = await freeLesson(pro, await moderator());
    try {
      const [{ n }] = await admin(`select app.enable_live_billing() as n`);
      expect(n).toBeGreaterThanOrEqual(1);
      const [sub] = await admin(`select status, trial_ends_at from public.subscriptions where business_id = $1`, [pro.business.id]);
      expect(sub.status).toBe('trialing');
      expect(new Date(sub.trial_ends_at).getTime()).toBeGreaterThan(Date.now() + 13 * 86_400_000);
      await expectError(as(buyer.user, (q) => q(`select public.academy_claim_free($1)`, [course.id])), 'NF_BILLING_DISABLED');
      // No price tier yet → cannot be sold until the creator sets one.
      await expectError(as(buyer.user, (q) => q(`select public.academy_create_purchase_intent($1, 'app_store')`, [course.id])), 'NF_ACADEMY_INCOMPLETE');
    } finally {
      await setBillingMode('free');
    }
  });

  it('enable_live_billing is not callable by app users', async () => {
    const pro = await createMaster();
    await expectError(as(pro.user, (q) => q(`select app.enable_live_billing()`)), 'permission denied');
  });
});
