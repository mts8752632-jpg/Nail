/**
 * Form/input validation shared by the app (React Hook Form + zod) and Edge Functions.
 * Messages are translation keys (validation.*), resolved by the UI layer.
 */
import { z } from 'zod';
import { BUSINESS_TYPES, LOCALES, SUPPORTED_CURRENCIES } from './domain';
import { normalizePhone } from './phone';

export const emailSchema = z.string().trim().toLowerCase().email({ message: 'validation.email' }).max(254);

export const passwordSchema = z
  .string()
  .min(8, { message: 'validation.password_min' })
  .max(128)
  .regex(/[A-Za-zА-Яа-яЁёĄąĆćĘęŁłŃńÓóŚśŹźŻżІіЇїЄєҐґ]/, { message: 'validation.password_letter' })
  .regex(/\d/, { message: 'validation.password_digit' });

/** Accepts local or international input; outputs E.164. */
export const phoneSchema = (defaultCountry = 'PL') =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      const n = normalizePhone(v, defaultCountry);
      if (!n) {
        ctx.addIssue({ code: 'custom', message: 'validation.phone' });
        return z.NEVER;
      }
      return n;
    });

export const optionalPhoneSchema = (defaultCountry = 'PL') =>
  z.union([z.literal('').transform(() => null), phoneSchema(defaultCountry)]).nullable().optional();

export const nameSchema = z.string().trim().min(1, { message: 'validation.required' }).max(80, { message: 'validation.too_long' });

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { message: 'validation.required' }),
});

export const masterSignUpSchema = z.object({
  fullName: nameSchema,
  businessName: z.string().trim().min(2, { message: 'validation.required' }).max(120),
  email: emailSchema,
  phone: phoneSchema(),
  password: passwordSchema,
  businessType: z.enum(BUSINESS_TYPES),
  country: z.string().length(2),
  city: z.string().trim().max(80).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES),
  locale: z.enum(LOCALES),
  timezone: z.string().min(3),
  acceptTerms: z.literal(true, { message: 'validation.accept_terms' }),
});
export type MasterSignUpInput = z.input<typeof masterSignUpSchema>;

/** Client sign-up is intentionally short (spec §3.2): name + email + password; phone optional. */
export const clientSignUpSchema = z.object({
  fullName: nameSchema,
  email: emailSchema,
  phone: optionalPhoneSchema(),
  password: passwordSchema,
  locale: z.enum(LOCALES),
  acceptTerms: z.literal(true, { message: 'validation.accept_terms' }),
});
export type ClientSignUpInput = z.input<typeof clientSignUpSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'validation.passwords_match' });

export const LEGAL_VERSIONS = { terms: '2026-12-01', privacy: '2026-12-01' } as const;

/** 'DD.MM.YYYY' (or 'YYYY-MM-DD') → 'YYYY-MM-DD'; null for empty; error for impossible dates. */
export function parseBirthDate(input: string, today = new Date()): string | null | 'invalid' {
  const s = input.trim();
  if (!s) return null;
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s) ?? null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const [d, mo, y] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : iso ? [Number(iso[3]), Number(iso[2]), Number(iso[1])] : [0, 0, 0];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (!y || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return 'invalid';
  if (y < 1900 || dt > today) return 'invalid';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** CRM client card (spec §8.2 «Контактная информация»). */
export const clientFormSchema = (defaultCountry = 'PL') =>
  z.object({
    firstName: z.string().trim().min(1, { message: 'validation.required' }).max(80),
    lastName: z.string().trim().max(80).optional().transform((v) => v || null),
    phone: z.string().trim().optional().transform((v, ctx) => {
      if (!v) return null;
      const n = normalizePhone(v, defaultCountry);
      if (!n) { ctx.addIssue({ code: 'custom', message: 'validation.phone' }); return z.NEVER; }
      return n;
    }),
    email: z.string().trim().toLowerCase().optional().transform((v, ctx) => {
      if (!v) return null;
      if (!z.string().email().safeParse(v).success) { ctx.addIssue({ code: 'custom', message: 'validation.email' }); return z.NEVER; }
      return v;
    }),
    instagram: z.string().trim().optional().transform((v, ctx) => {
      const h = (v ?? '').replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '');
      if (!h) return null;
      if (!/^[A-Za-z0-9._]{1,30}$/.test(h)) { ctx.addIssue({ code: 'custom', message: 'validation.instagram' }); return z.NEVER; }
      return h;
    }),
    locale: z.enum(LOCALES).nullable().optional().transform((v) => v ?? null),
    birthDate: z.string().optional().transform((v, ctx) => {
      const r = parseBirthDate(v ?? '');
      if (r === 'invalid') { ctx.addIssue({ code: 'custom', message: 'validation.date' }); return z.NEVER; }
      return r;
    }),
    importantNote: z.string().trim().max(500).optional().transform((v) => v || null),
  });
export type ClientFormInput = z.input<ReturnType<typeof clientFormSchema>>;
export type ClientFormValues = z.output<ReturnType<typeof clientFormSchema>>;
