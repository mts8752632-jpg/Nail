/**
 * Calendar helpers working in the BUSINESS time zone (spec §23: time zones & DST), independent
 * of the device time zone. Dates are 'YYYY-MM-DD' keys; instants are ISO strings / Date.
 */

export type DateKey = string; // YYYY-MM-DD

const pad = (n: number) => String(n).padStart(2, '0');

function parts(date: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, string> = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const n = (k: string) => Number(p[k] ?? 0);
  return { y: n('year'), m: n('month'), d: n('day'), h: n('hour'), mi: n('minute'), s: n('second') };
}

/** Splits 'YYYY-MM-DD' or 'HH:mm' into numbers (missing parts = 0). */
function nums(v: string, sep: string): [number, number, number] {
  const [a = 0, b = 0, c = 0] = v.split(sep).map(Number);
  return [a, b, c];
}

/** Offset (ms) of `timeZone` from UTC at the given instant. */
export function tzOffsetMs(date: Date, timeZone: string): number {
  const p = parts(date, timeZone);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** Local calendar date of an instant in the time zone. */
export function localDateKey(instant: string | Date, timeZone: string): DateKey {
  const p = parts(typeof instant === 'string' ? new Date(instant) : instant, timeZone);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** Local wall-clock 'HH:mm' of an instant in the time zone. */
export function localTime(instant: string | Date, timeZone: string): string {
  const p = parts(typeof instant === 'string' ? new Date(instant) : instant, timeZone);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

/** Minutes since local midnight. */
export function localMinutes(instant: string | Date, timeZone: string): number {
  const p = parts(typeof instant === 'string' ? new Date(instant) : instant, timeZone);
  return p.h * 60 + p.mi;
}

/**
 * Instant of a local wall-clock time. Non-existent times (spring-forward gap) move forward by the
 * gap, ambiguous times (fall-back) resolve to standard time — same as PostgreSQL AT TIME ZONE.
 */
export function zonedToUtc(date: DateKey, time: string, timeZone: string): Date {
  const [y, m, d] = nums(date, '-');
  const [h, mi] = nums(time, ':');
  const wall = Date.UTC(y, m - 1, d, h, mi);
  const o1 = tzOffsetMs(new Date(wall), timeZone);
  let t = wall - o1;
  const o2 = tzOffsetMs(new Date(t), timeZone);
  if (o2 !== o1) {
    // Either a gap or the guess crossed the transition: try the other offset.
    const t2 = wall - o2;
    t = tzOffsetMs(new Date(t2), timeZone) === o2 ? Math.min(t, t2) : Math.max(t, t2);
  }
  return new Date(t);
}

export function addDays(key: DateKey, n: number): DateKey {
  const [y, m, d] = nums(key, '-');
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** ISO weekday 1 = Monday … 7 = Sunday. */
export function isoWeekday(key: DateKey): number {
  const [y, m, d] = nums(key, '-');
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}

export function startOfWeek(key: DateKey): DateKey {
  return addDays(key, 1 - isoWeekday(key));
}

export function weekDays(key: DateKey): DateKey[] {
  const start = startOfWeek(key);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function startOfMonth(key: DateKey): DateKey {
  return `${key.slice(0, 7)}-01`;
}

export function addMonths(key: DateKey, n: number): DateKey {
  const [y, m] = nums(key, '-');
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-01`;
}

/** 6×7 month grid starting on Monday; `inMonth` marks days of the requested month. */
export function monthGrid(key: DateKey): { date: DateKey; inMonth: boolean }[] {
  const first = startOfMonth(key);
  const start = startOfWeek(first);
  const month = first.slice(0, 7);
  return Array.from({ length: 42 }, (_, i) => {
    const date = addDays(start, i);
    return { date, inMonth: date.slice(0, 7) === month };
  });
}

export type Interval = { start: number; end: number }; // epoch ms

/** Working intervals minus busy intervals → free windows of at least `minMinutes`. */
export function freeWindows(work: Interval[], busy: Interval[], minMinutes = 15): Interval[] {
  const sortedBusy = [...busy].sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const w of [...work].sort((a, b) => a.start - b.start)) {
    let cursor = w.start;
    for (const b of sortedBusy) {
      if (b.end <= cursor || b.start >= w.end) continue;
      if (b.start > cursor) out.push({ start: cursor, end: Math.min(b.start, w.end) });
      cursor = Math.max(cursor, b.end);
      if (cursor >= w.end) break;
    }
    if (cursor < w.end) out.push({ start: cursor, end: w.end });
  }
  return out.filter((i) => i.end - i.start >= minMinutes * 60_000);
}

export function durationMinutes(startIso: string, endIso: string): number {
  return Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000);
}
