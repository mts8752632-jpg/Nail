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
