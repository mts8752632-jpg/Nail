/** Phone normalization to E.164 (what the DB check constraint requires). */
const COUNTRY_CODES: Record<string, { code: string; nationalLength: number[]; trunkPrefix?: string }> = {
  PL: { code: '48', nationalLength: [9] },
  UA: { code: '380', nationalLength: [9], trunkPrefix: '0' },
  DE: { code: '49', nationalLength: [10, 11], trunkPrefix: '0' },
  CZ: { code: '420', nationalLength: [9] },
  GB: { code: '44', nationalLength: [10], trunkPrefix: '0' },
  LT: { code: '370', nationalLength: [8], trunkPrefix: '8' },
};

export function normalizePhone(input: string, defaultCountry = 'PL'): string | null {
  if (!input) return null;
  let s = input.trim().replace(/[\s()\-. ]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (s.startsWith('+')) {
    return /^\+[1-9]\d{6,14}$/.test(s) ? s : null;
  }
  if (!/^\d+$/.test(s)) return null;
  const c = COUNTRY_CODES[defaultCountry.toUpperCase()];
  if (!c) return null;
  if (c.trunkPrefix && s.startsWith(c.trunkPrefix)) s = s.slice(c.trunkPrefix.length);
  if (s.startsWith(c.code) && c.nationalLength.includes(s.length - c.code.length)) s = s.slice(c.code.length);
  if (!c.nationalLength.includes(s.length)) return null;
  return `+${c.code}${s}`;
}

export function isValidE164(phone: string): boolean {
  return /^\+[1-9]\d{6,14}$/.test(phone);
}

/** "+48500100200" → "+48 500 100 200" for display (country code + national groups of 3). */
export function formatPhone(e164: string): string {
  const m = /^\+(48|380|420|370)(\d+)$/.exec(e164);
  if (!m) return e164;
  const groups = m[2]!.match(/.{1,3}/g) ?? [];
  return `+${m[1]} ${groups.join(' ')}`;
}

export function maskPhone(e164: string): string {
  return e164.length > 6 ? e164.slice(0, 4) + '•'.repeat(e164.length - 7) + e164.slice(-3) : e164;
}
