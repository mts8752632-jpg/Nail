import { formatMoney, intlLocale, localTime } from '@nailflow/shared';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { BadgeTone } from '@/components/ui';
import type { AppointmentStatus, Segment } from './types';

export const STATUS_TONE: Record<AppointmentStatus, BadgeTone> = {
  active: 'neutral', confirmed: 'success', reschedule_requested: 'warning', completed: 'accent', no_show: 'danger', cancelled: 'pink',
};

export const SEGMENTS: Segment[] = ['new', 'regular', 'time_to_book', 'lapsed', 'no_show', 'birthday'];

export function durationLabel(minutes: number, t: TFunction) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return t('time.hoursMinutes', { h, m });
  return h ? t('time.hours', { h }) : t('time.minutes', { m });
}

/** Formatting bound to the business time zone and currency (never the device time zone). */
export function useFormat(timezone: string, currency: string) {
  const { t, i18n } = useTranslation();
  const loc = intlLocale(i18n.language);
  return {
    t,
    locale: i18n.language,
    money: (minor: number) => formatMoney(minor, currency, i18n.language),
    time: (iso: string) => localTime(iso, timezone),
    date: (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) =>
      new Intl.DateTimeFormat(loc, { ...opts, timeZone: timezone }).format(new Date(iso)),
    /** Formats a 'YYYY-MM-DD' key (a calendar date, not an instant). */
    day: (key: string, opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
      new Intl.DateTimeFormat(loc, { ...opts, timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`)),
    duration: (minutes: number) => durationLabel(minutes, t),
    status: (s: AppointmentStatus) => t(`status.${s}`),
  };
}
