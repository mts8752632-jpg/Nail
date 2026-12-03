/** Launch markets: Poland & Europe (spec header). Default currency/timezone per country. */
export const COUNTRIES = [
  { code: 'PL', currency: 'PLN', timezone: 'Europe/Warsaw' },
  { code: 'DE', currency: 'EUR', timezone: 'Europe/Berlin' },
  { code: 'CZ', currency: 'CZK', timezone: 'Europe/Prague' },
  { code: 'UA', currency: 'UAH', timezone: 'Europe/Kyiv' },
  { code: 'LT', currency: 'EUR', timezone: 'Europe/Vilnius' },
  { code: 'SK', currency: 'EUR', timezone: 'Europe/Bratislava' },
  { code: 'AT', currency: 'EUR', timezone: 'Europe/Vienna' },
  { code: 'NL', currency: 'EUR', timezone: 'Europe/Amsterdam' },
  { code: 'IE', currency: 'EUR', timezone: 'Europe/Dublin' },
  { code: 'GB', currency: 'GBP', timezone: 'Europe/London' },
  { code: 'ES', currency: 'EUR', timezone: 'Europe/Madrid' },
  { code: 'IT', currency: 'EUR', timezone: 'Europe/Rome' },
  { code: 'FR', currency: 'EUR', timezone: 'Europe/Paris' },
] as const;

export const TIMEZONES = [...new Set(COUNTRIES.map((c) => c.timezone))].sort();

export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
