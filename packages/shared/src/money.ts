/** Money is always integer minor units + ISO currency. Never floats in storage or arithmetic. */
const MINOR_DIGITS: Record<string, number> = { PLN: 2, EUR: 2, UAH: 2, USD: 2, GBP: 2, CZK: 2, JPY: 0 };

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

const INTL_LOCALE: Record<string, string> = { ru: 'ru-RU', pl: 'pl-PL', en: 'en-GB', uk: 'uk-UA' };
export function intlLocale(locale: string): string {
  return INTL_LOCALE[locale] ?? locale;
}

export function formatMoney(amountMinor: number | bigint, currency: string, locale = 'pl', opts: { compact?: boolean } = {}): string {
  const digits = minorDigits(currency);
  const value = Number(amountMinor) / 10 ** digits;
  const whole = Number.isInteger(value);
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency,
    minimumFractionDigits: opts.compact && whole ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/**
 * Parses user input like "120", "120,50", "1 200.5", "1.200,50" into minor units.
 * Returns null for invalid or negative input.
 */
export function parseMoneyInput(input: string, currency = 'PLN'): number | null {
  const digits = minorDigits(currency);
  let s = input.replace(/[\s  ]/g, '').replace(/[^\d.,-]/g, '');
  if (!s || s.startsWith('-')) return null;
  const lastSep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let intPart = s;
  let fracPart = '';
  if (lastSep >= 0) {
    const tail = s.slice(lastSep + 1);
    // A separator followed by exactly 3 digits with no other separator is a thousands separator ("1.200").
    const isThousands = tail.length === 3 && (s.match(/[.,]/g) ?? []).length === 1 && digits !== 3;
    if (!isThousands) {
      intPart = s.slice(0, lastSep);
      fracPart = tail;
      // The decimal separator must not also be used as a thousands separator ("12.345.6").
      if (intPart.includes(s[lastSep]!)) return null;
    }
  }
  // Thousands groups, if present, must be well-formed: 1.234.567 / 1 234 / 1,234
  if (/[.,]/.test(intPart) && !/^\d{1,3}([.,]\d{3})+$/.test(intPart)) return null;
  intPart = intPart.replace(/[.,]/g, '');
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart) || (intPart === '' && fracPart === '')) return null;
  if (fracPart.length > digits) return null;
  const minor = Number(intPart || '0') * 10 ** digits + Number(fracPart.padEnd(digits, '0') || '0');
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Percentage change between two periods; null when the previous period is zero. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}
