/**
 * Message template rendering (spec §10.4). Canonical variables are English; the Russian aliases
 * from the spec ({имя}, {дата}, {время}, {услуга}, {имя_мастера}) are accepted as well.
 * Unknown variables are left untouched so the master sees them in the preview.
 * The same implementation is used by the app (preview) and the Edge Functions (sending).
 */
export const TEMPLATE_VARIABLES = ['name', 'date', 'time', 'service', 'master_name', 'business_name', 'link'] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];
export type TemplateVars = Partial<Record<TemplateVariable, string>>;

const ALIASES: Record<string, TemplateVariable> = {
  'имя': 'name', 'дата': 'date', 'время': 'time', 'услуга': 'service', 'имя_мастера': 'master_name',
  'imię': 'name', 'data': 'date', 'godzina': 'time', 'usługa': 'service',
  "ім'я": 'name', 'час': 'time', 'послуга': 'service',
};

export function renderTemplate(body: string, vars: TemplateVars): string {
  return body.replace(/\{([^{}\s]{1,32})\}/g, (match, raw: string) => {
    const key = (ALIASES[raw.toLowerCase()] ?? raw.toLowerCase()) as TemplateVariable;
    const value = vars[key];
    return value === undefined ? match : value;
  });
}

/** Returns variables referenced in a template that are not supported. */
export function unknownTemplateVariables(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(/\{([^{}\s]{1,32})\}/g)) {
    const raw = m[1]!.toLowerCase();
    if (!ALIASES[raw] && !(TEMPLATE_VARIABLES as readonly string[]).includes(raw)) out.add(m[1]!);
  }
  return [...out];
}

/** GSM-7 vs UCS-2 SMS segment estimate (SMSAPI bills per segment). */
const GSM7 = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;
export function smsSegments(text: string): { encoding: 'GSM-7' | 'UCS-2'; segments: number; length: number } {
  const gsm = GSM7.test(text);
  const length = gsm ? [...text].reduce((n, ch) => n + ('^{}\\[~]|€'.includes(ch) ? 2 : 1), 0) : [...text].length;
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  return { encoding: gsm ? 'GSM-7' : 'UCS-2', length, segments: length <= single ? 1 : Math.ceil(length / multi) };
}
