/**
 * Stage 2 — master core: availability engine (incl. DST), appointments (conflicts, statuses,
 * repeat), visits & income, calendar, CRM segments/metrics, client card, dashboard.
 */
import { describe, expect, it, onTestFinished } from 'vitest';
import { admin, as, createClient, createMaster, createUser, expectError, setBillingMode } from './helpers';

type Pro = Awaited<ReturnType<typeof createMaster>>;

async function service(pro: Pro, name: string, price: number, minutes: number) {
  const [s] = await as(pro.user, (q) =>
    q(`insert into public.services (business_id, name, price_minor, currency, duration_minutes) values ($1, $2, $3, 'PLN', $4) returning *`, [
      pro.business.id, name, price, minutes,
    ]),
  );
  return s;
}

function slots(pro: Pro, from: string, to: string, minutes: number) {
  return as(pro.user, async (q) => {
    const [r] = await q(`select public.get_available_slots($1, $2, $3, $4, $5) as s`, [pro.business.id, pro.member.id, from, to, minutes]);
    return r.s as { starts_at: string; ends_at: string }[];
  });
}

function book(pro: Pro, clientId: string, startsAt: string, serviceIds: string[], extra: Record<string, unknown> = {}) {
  return as(pro.user, async (q) => {
    const [a] = await q(
      `select * from public.create_appointment(p_business_id => $1, p_client_id => $2, p_starts_at => $3, p_service_ids => $4,
         p_duration_minutes => $5, p_price_minor => $6, p_allow_overlap => $7, p_client_request_id => $8, p_note => $9)`,
      [pro.business.id, clientId, startsAt, serviceIds, extra.duration ?? null, extra.price ?? null, extra.allowOverlap ?? false,
        extra.requestId ?? null, extra.note ?? null],
    );
    return a;
  });
}

const utc = (s: string) => new Date(s).toISOString();

describe('availability engine', () => {
  it('default hours Mon–Fri 09–18 Warsaw: first/last 60-min slot, nothing on Saturday', async () => {
    const pro = await createMaster();
    const mon = await slots(pro, '2027-01-04', '2027-01-04', 60); // Monday, CET (UTC+1)
    expect(utc(mon[0].starts_at)).toBe('2027-01-04T08:00:00.000Z');
    expect(utc(mon.at(-1)!.starts_at)).toBe('2027-01-04T16:00:00.000Z');
    expect(mon).toHaveLength(33); // 09:00…17:00 every 15 min
    expect(await slots(pro, '2027-01-09', '2027-01-10', 60)).toEqual([]);
  });

  it('DST: local 09:00 is 08:00Z before and 07:00Z after the March switch', async () => {
    const pro = await createMaster();
    const before = await slots(pro, '2027-03-26', '2027-03-26', 60); // Fri, CET
    const after = await slots(pro, '2027-03-29', '2027-03-29', 60); // Mon, CEST
    expect(utc(before[0].starts_at)).toBe('2027-03-26T08:00:00.000Z');
    expect(utc(after[0].starts_at)).toBe('2027-03-29T07:00:00.000Z');
    expect(after).toHaveLength(33);
  });

  it('busy time, buffer, blocked time and date exceptions remove slots', async () => {
    const pro = await createMaster();
    const client = await createClient(pro.user, pro.business.id);
    await book(pro, client.id, '2027-01-04T10:00:00+01:00', [], { duration: 90 });
    await admin(`update public.business_settings set buffer_minutes = 15 where business_id = $1`, [pro.business.id]);
    // Busy 10:00–11:30 local + 15 min buffer ⇒ [09:45, 11:45): the first 60-min slot is 11:45 local.
    const s = (await slots(pro, '2027-01-04', '2027-01-04', 60)).map((x) => utc(x.starts_at));
    expect(s[0]).toBe('2027-01-04T10:45:00.000Z');
    await as(pro.user, (q) =>
      q(`insert into public.blocked_time (business_id, staff_member_id, kind, starts_at, ends_at) values ($1, $2, 'vacation', '2027-01-05T00:00:00+01:00', '2027-01-07T00:00:00+01:00')`, [
        pro.business.id, pro.member.id,
      ]),
    );
    expect(await slots(pro, '2027-01-05', '2027-01-06', 30)).toEqual([]);

    await as(pro.user, async (q) => {
      await q(`insert into public.availability (business_id, staff_member_id, date, is_closed) values ($1, $2, '2027-01-07', true)`, [pro.business.id, pro.member.id]);
      await q(`insert into public.availability (business_id, staff_member_id, date, start_time, end_time) values ($1, $2, '2027-01-09', '12:00', '14:00')`, [
        pro.business.id, pro.member.id,
      ]);
    });
    expect(await slots(pro, '2027-01-07', '2027-01-07', 30)).toEqual([]);
    const sat = await slots(pro, '2027-01-09', '2027-01-09', 60);
    expect(sat.map((x) => utc(x.starts_at))).toEqual(['2027-01-09T11:00:00.000Z', '2027-01-09T11:15:00.000Z', '2027-01-09T11:30:00.000Z', '2027-01-09T11:45:00.000Z', '2027-01-09T12:00:00.000Z']);
  });

  it('set_working_hours replaces the week atomically and rejects overlaps', async () => {
    const pro = await createMaster();
    const rows = await as(pro.user, (q) =>
      q(`select * from public.set_working_hours($1, $2)`, [pro.member.id, JSON.stringify([
        { weekday: 1, start: '09:00', end: '13:00' }, { weekday: 1, start: '14:00', end: '19:00' }, { weekday: 6, start: '10:00', end: '15:00' },
      ])]),
    );
    expect(rows).toHaveLength(3);
    const mon = (await slots(pro, '2027-01-04', '2027-01-04', 60)).map((x) => utc(x.starts_at));
    expect(mon).not.toContain('2027-01-04T12:00:00.000Z'); // 13:00 local = lunch break
    expect(mon).toContain('2027-01-04T13:00:00.000Z'); // 14:00 local
    await expectError(
      as(pro.user, (q) => q(`select * from public.set_working_hours($1, $2)`, [pro.member.id, JSON.stringify([{ weekday: 2, start: '09:00', end: '13:00' }, { weekday: 2, start: '12:00', end: '15:00' }])])),
      'NF_HOURS_OVERLAP',
    );
    const other = await createMaster();
    await expectError(as(other.user, (q) => q(`select * from public.set_working_hours($1, '[]')`, [pro.member.id])), 'NF_FORBIDDEN');
  });
});

describe('date exceptions', () => {
  it('set_day_exception replaces the day atomically, validates overlaps and permissions', async () => {
    const pro = await createMaster();
    const set = (closed: boolean, intervals: object[]) =>
      as(pro.user, (q) => q(`select * from public.set_day_exception($1, '2027-01-08', $2, $3, 'Inwentaryzacja')`, [pro.member.id, closed, JSON.stringify(intervals)]));
    expect(await set(false, [{ start: '10:00', end: '12:00' }, { start: '15:00', end: '17:00' }])).toHaveLength(2);
    expect((await slots(pro, '2027-01-08', '2027-01-08', 120)).map((x) => utc(x.starts_at))).toEqual(['2027-01-08T09:00:00.000Z', '2027-01-08T14:00:00.000Z']);
    const closed = await set(true, []);
    expect(closed).toMatchObject([{ is_closed: true, note: 'Inwentaryzacja' }]);
    expect(await slots(pro, '2027-01-08', '2027-01-08', 30)).toEqual([]);
    await expectError(set(false, [{ start: '10:00', end: '12:00' }, { start: '11:00', end: '13:00' }]), 'NF_HOURS_OVERLAP');
    expect(await admin(`select is_closed from public.availability where staff_member_id = $1`, [pro.member.id])).toEqual([{ is_closed: true }]);
    const other = await createMaster();
    await expectError(as(other.user, (q) => q(`select * from public.set_day_exception($1, '2027-01-08', true)`, [pro.member.id])), 'NF_FORBIDDEN');
  });
});

describe('appointments', () => {
  it('totals come from services; snapshots survive price changes', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    const s1 = await service(pro, 'Manicure hybrydowy', 12000, 75);
    const s2 = await service(pro, 'Zdobienie', 2000, 15);
    const a = await book(pro, c.id, '2027-01-04T09:00:00+01:00', [s1.id, s2.id]);
    expect(Number(a.price_minor)).toBe(14000);
    expect(new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()).toBe(90 * 60_000);
    await as(pro.user, (q) => q(`update public.services set price_minor = 99900 where id = $1`, [s1.id]));
    const [snap] = await admin(`select price_minor::int from public.appointment_services where appointment_id = $1 and service_id = $2`, [a.id, s1.id]);
    expect(snap.price_minor).toBe(12000);
  });

  it('conflicts are refused unless overlap is explicitly allowed; blocked time too', async () => {
    const pro = await createMaster();
    const c1 = await createClient(pro.user, pro.business.id, 'Ola');
    const c2 = await createClient(pro.user, pro.business.id, 'Kasia');
    await book(pro, c1.id, '2027-01-04T10:00:00+01:00', [], { duration: 60 });
    await expectError(book(pro, c2.id, '2027-01-04T10:30:00+01:00', [], { duration: 60 }), 'NF_APPOINTMENT_CONFLICT');
    const ok = await book(pro, c2.id, '2027-01-04T11:00:00+01:00', [], { duration: 60 }); // touching end is fine
    expect(ok.id).toBeTruthy();
    const forced = await book(pro, c2.id, '2027-01-04T10:30:00+01:00', [], { duration: 30, allowOverlap: true });
    expect(forced.allow_overlap).toBe(true);
    await as(pro.user, (q) =>
      q(`insert into public.blocked_time (business_id, staff_member_id, starts_at, ends_at) values ($1, $2, '2027-01-04T14:00:00+01:00', '2027-01-04T15:00:00+01:00')`, [pro.business.id, pro.member.id]),
    );
    await expectError(book(pro, c1.id, '2027-01-04T14:30:00+01:00', [], { duration: 60 }), 'NF_TIME_BLOCKED');
  });

  it('idempotent by client_request_id; tenant and validation guards', async () => {
    const pro = await createMaster();
    const other = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    const foreign = await createClient(other.user, other.business.id);
    const rid = crypto.randomUUID();
    const a1 = await book(pro, c.id, '2027-01-05T09:00:00+01:00', [], { duration: 60, requestId: rid });
    const a2 = await book(pro, c.id, '2027-01-05T09:00:00+01:00', [], { duration: 60, requestId: rid });
    expect(a2.id).toBe(a1.id);
    await expectError(book(pro, foreign.id, '2027-01-05T12:00:00+01:00', [], { duration: 60 }), 'NF_CLIENT_NOT_IN_BUSINESS');
    await expectError(book(pro, c.id, '2027-01-05T12:00:00+01:00', []), 'NF_VALIDATION');
    await expectError(
      as(other.user, (q) => q(`select public.create_appointment($1, $2, '2027-01-05T12:00:00+01:00', '{}', $3, 60)`, [pro.business.id, c.id, pro.member.id])),
      'NF_FORBIDDEN',
    );
    const s = await service(other, 'Foreign', 100, 30);
    await expectError(book(pro, c.id, '2027-01-05T13:00:00+01:00', [s.id]), 'NF_SERVICE_NOT_FOUND');
  });

  it('expired subscription makes the calendar read-only (live billing)', async () => {
    await setBillingMode('live');
    onTestFinished(() => setBillingMode('free'));
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    await admin(`update public.subscriptions set status = 'expired', trial_ends_at = now() - interval '1 day' where business_id = $1`, [pro.business.id]);
    await admin(`update public.businesses set trial_ends_at = now() - interval '1 day' where id = $1`, [pro.business.id]);
    await expectError(book(pro, c.id, '2027-01-05T09:00:00+01:00', [], { duration: 60 }), 'NF_FORBIDDEN');
    const [cal] = await as(pro.user, (q) => q(`select public.get_calendar($1, '2027-01-04', '2027-01-10') as c`, [pro.business.id]));
    expect(cal.c.work.length).toBeGreaterThan(0);
  });

  it('reschedule: moving the time resolves a reschedule request; conflicts still refused', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    const a = await book(pro, c.id, '2027-01-06T10:00:00+01:00', [], { duration: 60 });
    await book(pro, c.id, '2027-01-06T13:00:00+01:00', [], { duration: 60 });
    await as(pro.user, (q) => q(`select public.change_appointment_status($1, 'reschedule_requested', 'Nie mogę o 10')`, [a.id]));
    await expectError(as(pro.user, (q) => q(`select * from public.update_appointment($1, '2027-01-06T12:30:00+01:00')`, [a.id])), 'NF_APPOINTMENT_CONFLICT');
    const [moved] = await as(pro.user, (q) => q(`select * from public.update_appointment($1, '2027-01-06T15:00:00+01:00')`, [a.id]));
    expect(moved.status).toBe('active');
    expect(utc(moved.starts_at)).toBe('2027-01-06T14:00:00.000Z');
    expect(new Date(moved.ends_at).getTime() - new Date(moved.starts_at).getTime()).toBe(3600_000);
    const hist = await admin(`select from_status::text, to_status::text from public.appointment_status_history where appointment_id = $1 order by created_at`, [a.id]);
    expect(hist.map((h) => h.to_status)).toEqual(['active', 'reschedule_requested', 'active']);
  });

  it('status rules: cancel frees the slot, cancelled is terminal, future no-show/complete refused', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    const a = await book(pro, c.id, '2027-01-07T10:00:00+01:00', [], { duration: 60 });
    await as(pro.user, (q) => q(`select public.change_appointment_status($1, 'confirmed')`, [a.id]));
    await expectError(as(pro.user, (q) => q(`select public.change_appointment_status($1, 'no_show')`, [a.id])), 'NF_VALIDATION');
    await expectError(as(pro.user, (q) => q(`select public.complete_visit($1)`, [a.id])), 'NF_VALIDATION');
    await as(pro.user, (q) => q(`select public.change_appointment_status($1, 'cancelled', 'Choroba')`, [a.id]));
    await expectError(as(pro.user, (q) => q(`select public.change_appointment_status($1, 'active')`, [a.id])), 'NF_INVALID_STATUS_TRANSITION');
    const again = await book(pro, c.id, '2027-01-07T10:00:00+01:00', [], { duration: 60 });
    expect(again.id).toBeTruthy();
  });

  it('complete_visit creates the visit and income exactly once; no-show correction removes the visit', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    const s = await service(pro, 'Pedicure', 15000, 60);
    const start = new Date(Date.now() - 3 * 3600_000).toISOString();
    const a = await book(pro, c.id, start, [s.id]);
    const [v] = await as(pro.user, (q) => q(`select * from public.complete_visit($1, 16000, 'card', 1000, 'Klientka zadowolona')`, [a.id]));
    expect(v).toMatchObject({ service_summary: 'Pedicure', master_note: 'Klientka zadowolona' });
    await as(pro.user, (q) => q(`select * from public.complete_visit($1, 16000, 'card')`, [a.id]));
    const tx = await admin(`select amount_minor::int, tip_minor::int from public.financial_transactions where appointment_id = $1`, [a.id]);
    expect(tx).toEqual([{ amount_minor: 16000, tip_minor: 1000 }]);
    const [appt] = await admin(`select status::text, payment_status::text from public.appointments where id = $1`, [a.id]);
    expect(appt).toEqual({ status: 'completed', payment_status: 'paid' });
    await as(pro.user, (q) => q(`select public.change_appointment_status($1, 'no_show')`, [a.id]));
    expect(await admin(`select 1 from public.client_visits where appointment_id = $1`, [a.id])).toEqual([]);
  });

  it('repeat series keeps local time across DST and reports conflicts', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    await book(pro, c.id, '2027-03-29T10:00:00+02:00', [], { duration: 60 }); // occupies the 3rd occurrence
    const [r] = await as(pro.user, (q) =>
      q(`select public.create_appointment_series($1, $2, '2027-03-15T10:00:00+01:00', 1, 4, '{}', null, 60) as r`, [pro.business.id, c.id]),
    );
    expect(r.r.created.map((x: any) => utc(x.starts_at))).toEqual(['2027-03-15T09:00:00.000Z', '2027-03-22T09:00:00.000Z', '2027-04-05T08:00:00.000Z']);
    expect(r.r.conflicts).toHaveLength(1);
    expect(r.r.conflicts[0].code).toBe('NF_APPOINTMENT_CONFLICT');
    expect(utc(r.r.conflicts[0].starts_at)).toBe('2027-03-29T08:00:00.000Z');
  });

  it('calendar returns appointments with client prefs, blocked time, working intervals and exceptions', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id, 'Marta');
    await as(pro.user, (q) => q(`insert into public.client_preferences (client_id, business_id, drink, colors) values ($1, $2, 'Cappuccino bez cukru', '{nude,milky}')`, [c.id, pro.business.id]));
    await book(pro, c.id, '2027-01-04T09:00:00+01:00', [], { duration: 60, note: 'Francuz' });
    await as(pro.user, (q) => q(`insert into public.availability (business_id, staff_member_id, date, is_closed, note) values ($1, $2, '2027-01-06', true, 'Święto')`, [pro.business.id, pro.member.id]));
    const [{ c: cal }] = await as(pro.user, (q) => q(`select public.get_calendar($1, '2027-01-04', '2027-01-10') as c`, [pro.business.id]));
    expect(cal.appointments).toHaveLength(1);
    expect(cal.appointments[0]).toMatchObject({ note: 'Francuz', client: { first_name: 'Marta' }, preferences: { drink: 'Cappuccino bez cukru' } });
    expect(cal.work.map((w: any) => w.day)).toEqual(['2027-01-04', '2027-01-05', '2027-01-07', '2027-01-08']);
    expect(cal.exceptions[0]).toMatchObject({ date: '2027-01-06', is_closed: true });
    const stranger = await createMaster();
    await expectError(as(stranger.user, (q) => q(`select public.get_calendar($1, '2027-01-04', '2027-01-10')`, [pro.business.id])), 'NF_FORBIDDEN');
  });
});

describe('CRM', () => {
  async function visit(pro: Pro, clientId: string, daysAgo: number, price = 10000) {
    await admin(
      `insert into public.client_visits (business_id, client_id, staff_member_id, visited_at, service_summary, price_minor, currency)
       values ($1, $2, $3, now() - make_interval(days => $4), 'Manicure', $5, 'PLN')`,
      [pro.business.id, clientId, pro.member.id, daysAgo, price],
    );
  }

  it('segments: new, regular, time to book, lapsed, no-show, birthday; metrics', async () => {
    const pro = await createMaster();
    const fresh = await createClient(pro.user, pro.business.id, 'Nowa');
    const regular = await createClient(pro.user, pro.business.id, 'Stała');
    const due = await createClient(pro.user, pro.business.id, 'Pora');
    const gone = await createClient(pro.user, pro.business.id, 'Zniknęła');
    for (const d of [60, 35, 10]) await visit(pro, regular.id, d);
    for (const d of [78, 53, 28]) await visit(pro, due.id, d); // avg 25 days, last 28 ago (spec §9.1 example)
    await visit(pro, gone.id, 90);
    const bday = new Date(Date.now() + 5 * 86400_000);
    await admin(`update public.clients set birth_date = make_date(1990, $2, $3) where id = $1`, [fresh.id, bday.getUTCMonth() + 1, bday.getUTCDate()]);
    const ns = await book(pro, fresh.id, new Date(Date.now() - 5 * 3600_000).toISOString(), [], { duration: 60 });
    await as(pro.user, (q) => q(`select public.change_appointment_status($1, 'no_show')`, [ns.id]));

    const [{ r }] = await as(pro.user, (q) => q(`select public.search_clients($1) as r`, [pro.business.id]));
    const seg = Object.fromEntries(r.items.map((i: any) => [i.first_name, i.segments.sort()]));
    expect(seg['Nowa']).toEqual(['birthday', 'new', 'no_show']);
    expect(seg['Stała']).toEqual(['regular']);
    expect(seg['Pora']).toEqual(['regular', 'time_to_book']);
    expect(seg['Zniknęła']).toEqual(['lapsed']);
    expect(r.segment_counts).toMatchObject({ all: 4, time_to_book: 1, lapsed: 1, birthday: 1, no_show: 1 });

    const [{ r: due2 }] = await as(pro.user, (q) => q(`select public.search_clients($1, null, 'time_to_book') as r`, [pro.business.id]));
    expect(due2.items.map((i: any) => i.first_name)).toEqual(['Pora']);

    const [{ card }] = await as(pro.user, (q) => q(`select public.get_client_card($1) as card`, [due.id]));
    expect(card.metrics).toMatchObject({ visits_count: 3, avg_check_minor: 10000, avg_interval_days: 25, cancellations: 0 });
  });

  it('search by name, phone digits and Instagram; other businesses are invisible', async () => {
    const pro = await createMaster();
    await createClient(pro.user, pro.business.id, 'Agnieszka', '+48600111222');
    await createClient(pro.user, pro.business.id, 'Basia', '+48600999888');
    const [{ r }] = await as(pro.user, (q) => q(`select public.search_clients($1, '111 222') as r`, [pro.business.id]));
    expect(r.items.map((i: any) => i.first_name)).toEqual(['Agnieszka']);
    const [{ r: byName }] = await as(pro.user, (q) => q(`select public.search_clients($1, 'bas') as r`, [pro.business.id]));
    expect(byName.items.map((i: any) => i.first_name)).toEqual(['Basia']);
    const other = await createMaster();
    await expectError(as(other.user, (q) => q(`select public.search_clients($1)`, [pro.business.id])), 'NF_FORBIDDEN');
    await expectError(as(other.user, (q) => q(`select public.get_client_card($1)`, [byName.items[0].id])), 'NF_NOT_FOUND');
  });

  it('client card: health notes need consent and are hidden from receptionists', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    await expectError(
      as(pro.user, (q) => q(`insert into public.client_health_notes (business_id, client_id, kind, body) values ($1, $2, 'allergy', 'HEMA')`, [pro.business.id, c.id])),
      '42501',
    );
    await as(pro.user, (q) =>
      q(`insert into public.consent_records (client_id, business_id, consent_type, granted, source, recorded_by) values ($1, $2, 'health_data', true, 'master_recorded', $3)`, [
        c.id, pro.business.id, pro.user.id,
      ]),
    );
    await as(pro.user, (q) => q(`insert into public.client_health_notes (business_id, client_id, kind, body) values ($1, $2, 'allergy', 'HEMA')`, [pro.business.id, c.id]));
    const [{ card }] = await as(pro.user, (q) => q(`select public.get_client_card($1) as card`, [c.id]));
    expect(card.health).toMatchObject({ can_access: true, consent: true });
    expect(card.health.notes[0].body).toBe('HEMA');

    const rec = await createUser();
    await admin(`insert into public.business_members (business_id, user_id, role, display_name, joined_at) values ($1, $2, 'receptionist', 'Recepcja', now())`, [pro.business.id, rec.id]);
    const [{ card: rc }] = await as(rec, (q) => q(`select public.get_client_card($1) as card`, [c.id]));
    expect(rc.health).toEqual({ can_access: false, consent: true, notes: [] });
  });

  it('appointment defaults: last services, price, duration and preferences', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id);
    const s = await service(pro, 'Żel', 15000, 120);
    await as(pro.user, (q) => q(`insert into public.client_preferences (client_id, business_id, nail_shapes) values ($1, $2, '{almond}')`, [c.id, pro.business.id]));
    await book(pro, c.id, '2027-01-04T09:00:00+01:00', [s.id], { price: 14000 });
    const [{ d }] = await as(pro.user, (q) => q(`select public.get_appointment_defaults($1) as d`, [c.id]));
    expect(d).toMatchObject({ service_ids: [s.id], price_minor: 14000, duration_minutes: 120, preferences: { nail_shapes: ['almond'] } });
  });
});

describe('dashboard', () => {
  it('revenue, visits, today list with preferences and the confirmation summary', async () => {
    const pro = await createMaster();
    const c = await createClient(pro.user, pro.business.id, 'Iza');
    await as(pro.user, (q) => q(`insert into public.client_preferences (client_id, business_id, drink) values ($1, $2, 'Herbata')`, [c.id, pro.business.id]));
    const [{ tz }] = await admin(`select timezone as tz from public.businesses where id = $1`, [pro.business.id]);
    // A visit earlier today (local) + one appointment later today + one tomorrow.
    const [{ t0 }] = await admin(`select ((now() at time zone $1)::date::timestamp at time zone $1) as t0`, [tz]);
    const startOfDay = new Date(t0).getTime();
    const past = Math.max(startOfDay + 60_000, Date.now() - 2 * 3600_000);
    const done = await book(pro, c.id, new Date(past).toISOString(), [], { duration: 15, price: 20000, allowOverlap: true });
    await as(pro.user, (q) => q(`select public.complete_visit($1, null, 'cash')`, [done.id]));
    await book(pro, c.id, new Date(startOfDay + 36 * 3600_000).toISOString(), [], { duration: 60, allowOverlap: true });

    const [{ d }] = await as(pro.user, (q) => q(`select public.get_dashboard($1) as d`, [pro.business.id]));
    expect(Number(d.revenue.today)).toBe(20000);
    expect(Number(d.revenue.month)).toBeGreaterThanOrEqual(20000);
    expect(d.visits.month).toBeGreaterThanOrEqual(1);
    expect(d.today_appointments[0]).toMatchObject({ status: 'completed', preferences: { drink: 'Herbata' } });
    expect(d.summary).toMatchObject({ tomorrow: 1, unanswered: 1, needs_reminder: 1 });
    expect(d.net_profit).not.toBeNull();
  });
});
