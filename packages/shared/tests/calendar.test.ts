import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES, addDays, addMonths, freeWindows, isoWeekday, localDateKey, localMinutes, localTime, monthGrid, startOfWeek,
  toAppError, weekDays, zonedToUtc,
} from '../src';

const TZ = 'Europe/Warsaw';

describe('calendar (business time zone, DST)', () => {
  it('zonedToUtc follows CET/CEST', () => {
    expect(zonedToUtc('2027-01-04', '09:00', TZ).toISOString()).toBe('2027-01-04T08:00:00.000Z');
    expect(zonedToUtc('2027-03-29', '09:00', TZ).toISOString()).toBe('2027-03-29T07:00:00.000Z');
  });

  it('spring-forward gap moves forward, fall-back ambiguity resolves to standard time (like PostgreSQL)', () => {
    expect(zonedToUtc('2027-03-28', '02:30', TZ).toISOString()).toBe('2027-03-28T01:30:00.000Z');
    expect(zonedToUtc('2027-10-31', '02:30', TZ).toISOString()).toBe('2027-10-31T01:30:00.000Z');
  });

  it('local date/time of an instant ignores the device time zone', () => {
    expect(localDateKey('2027-01-04T23:30:00Z', TZ)).toBe('2027-01-05');
    expect(localTime('2027-07-01T07:15:00Z', TZ)).toBe('09:15');
    expect(localMinutes('2027-07-01T07:15:00Z', TZ)).toBe(555);
    expect(localDateKey('2027-01-04T23:30:00Z', 'America/New_York')).toBe('2027-01-04');
  });

  it('week and month helpers start on Monday', () => {
    expect(isoWeekday('2027-01-10')).toBe(7);
    expect(startOfWeek('2027-01-10')).toBe('2027-01-04');
    expect(weekDays('2027-01-06')).toEqual(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']);
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-01');
    const grid = monthGrid('2027-02-15');
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ date: '2027-02-01', inMonth: true }); // Feb 2027 starts on Monday
    expect(grid.filter((g) => g.inMonth)).toHaveLength(28);
  });

  it('freeWindows subtracts busy time and drops short gaps', () => {
    const h = (x: number) => x * 3600_000;
    const w = freeWindows([{ start: h(9), end: h(18) }], [{ start: h(10), end: h(11) }, { start: h(11) + 600_000, end: h(13) }, { start: h(17), end: h(19) }], 15);
    expect(w).toEqual([{ start: h(9), end: h(10) }, { start: h(13), end: h(17) }]);
  });
});

describe('error code registry', () => {
  it('every NF_* code raised by the database is registered and translatable', () => {
    const dir = resolve(__dirname, '../../../supabase/migrations');
    const raised = new Set<string>();
    for (const f of readdirSync(dir)) {
      for (const m of readFileSync(resolve(dir, f), 'utf8').matchAll(/raise_error\('(NF_[A-Z_]+)'/g)) raised.add(m[1]!);
    }
    const missing = [...raised].filter((c) => !(ERROR_CODES as readonly string[]).includes(c));
    expect(missing).toEqual([]);
  });

  it('maps duplicate client phone', () => {
    expect(toAppError({ code: '23505', message: 'duplicate key value violates unique constraint "uq_clients_business_phone"' }).code).toBe('NF_CLIENT_PHONE_EXISTS');
  });
});

import { clientFormSchema, parseBirthDate } from '../src';

describe('client form', () => {
  it('normalizes phone, email, Instagram handle and birth date', () => {
    const v = clientFormSchema('PL').parse({ firstName: ' Ola ', phone: '600 111 222', email: 'Ola@Mail.PL', instagram: 'https://instagram.com/ola.nails/', birthDate: '29.02.1992' });
    expect(v).toMatchObject({ firstName: 'Ola', lastName: null, phone: '+48600111222', email: 'ola@mail.pl', instagram: 'ola.nails', birthDate: '1992-02-29', importantNote: null });
  });
  it('rejects bad input with translation keys', () => {
    const r = clientFormSchema('PL').safeParse({ firstName: '', phone: '12', instagram: 'bad handle!', birthDate: '31.02.1990' });
    expect(r.success).toBe(false);
    const msgs = r.success ? [] : r.error.issues.map((i) => i.message).sort();
    expect(msgs).toEqual(['validation.date', 'validation.instagram', 'validation.phone', 'validation.required']);
  });
  it('birth date bounds', () => {
    expect(parseBirthDate('')).toBeNull();
    expect(parseBirthDate('01.01.1899')).toBe('invalid');
    expect(parseBirthDate('2999-01-01')).toBe('invalid');
    expect(parseBirthDate('1990-05-07')).toBe('1990-05-07');
  });
});
