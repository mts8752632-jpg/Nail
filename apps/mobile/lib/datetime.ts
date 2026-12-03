import { intlLocale } from '@nailflow/shared';

/** Formats an instant in a business time zone (spec §23: correct TZ & DST handling). */
export function formatDate(iso: string | Date, locale: string, timeZone?: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) {
  return new Intl.DateTimeFormat(intlLocale(locale), { ...opts, timeZone }).format(typeof iso === 'string' ? new Date(iso) : iso);
}

export function greetingKey(date = new Date()): 'home.goodMorning' | 'home.goodAfternoon' | 'home.goodEvening' {
  const h = date.getHours();
  return h < 12 ? 'home.goodMorning' : h < 18 ? 'home.goodAfternoon' : 'home.goodEvening';
}
