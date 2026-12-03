/**
 * Stable error codes raised by the database (app.raise_error) and Edge Functions.
 * The app maps them to localized messages via `errors.<CODE>` translation keys.
 */
export const ERROR_CODES = [
  'NF_NOT_AUTHENTICATED', 'NF_FORBIDDEN', 'NF_VALIDATION', 'NF_NOT_FOUND',
  'NF_BUSINESS_LIMIT', 'NF_INVALID_TIMEZONE', 'NF_NO_BUSINESS', 'NF_NOT_LINKED',
  'NF_OWNER_IMMUTABLE', 'NF_STAFF_NOT_IN_BUSINESS', 'NF_CLIENT_NOT_IN_BUSINESS',
  'NF_INVALID_STATUS_TRANSITION', 'NF_SLOT_TAKEN', 'NF_SLOT_UNAVAILABLE', 'NF_APPOINTMENT_CONFLICT',
  'NF_BOOKING_DISABLED', 'NF_NEW_CLIENTS_DISABLED', 'NF_TOO_LATE', 'NF_OUTSIDE_HORIZON',
  'NF_LOYALTY_INSUFFICIENT_BALANCE', 'NF_SUBSCRIPTION_REQUIRED', 'NF_STAFF_LIMIT',
  'NF_INTEGRATION_NOT_CONFIGURED', 'NF_RATE_LIMITED', 'NF_NETWORK', 'NF_UNKNOWN',
  // Stage 2 — master core
  'NF_TIME_BLOCKED', 'NF_HOURS_OVERLAP', 'NF_SERVICE_NOT_FOUND', 'NF_APPOINTMENT_CLOSED', 'NF_CLIENT_PHONE_EXISTS',
  // Billing mode (migration 1300)
  'NF_BILLING_DISABLED',
  // Academy (§32)
  'NF_ACADEMY_PRO_ONLY', 'NF_ACADEMY_UNDER_REVIEW', 'NF_ACADEMY_NOT_PURCHASED', 'NF_ACADEMY_CREATOR_BLOCKED',
  'NF_ACADEMY_TERMS_REQUIRED', 'NF_ACADEMY_RIGHTS_REQUIRED', 'NF_ACADEMY_INCOMPLETE', 'NF_ACADEMY_VIDEO_NOT_READY',
  'NF_ACADEMY_OWN_COURSE', 'NF_ACADEMY_ALREADY_OWNED', 'NF_ACADEMY_PRODUCT_MISMATCH', 'NF_ACADEMY_INTENT_USED',
  'NF_ACADEMY_PAYOUT_NOT_VERIFIED', 'NF_ACADEMY_PAYOUT_TOO_SMALL', 'NF_ACADEMY_INSUFFICIENT_BALANCE',
  // SHOP (docs/SHOP.md)
  'NF_SHOP_PRO_ONLY', 'NF_SHOP_SUPPLIER_LIMIT', 'NF_SHOP_INCOMPLETE', 'NF_SHOP_SUPPLIER_NOT_APPROVED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export class AppError extends Error {
  constructor(public readonly code: ErrorCode, message?: string, public readonly cause?: unknown) {
    super(message ?? code);
    this.name = 'AppError';
  }
}

const KNOWN = new Set<string>(ERROR_CODES);

/** Normalizes Supabase/PostgREST/network errors to an AppError with a stable code. */
export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const anyE = e as { message?: string; code?: string; details?: string; status?: number; name?: string } | null;
  const msg = anyE?.message ?? String(e);
  const m = /NF_[A-Z_]+/.exec(msg) ?? /NF_[A-Z_]+/.exec(anyE?.details ?? '');
  if (m && KNOWN.has(m[0])) return new AppError(m[0] as ErrorCode, anyE?.details ?? msg, e);
  if (anyE?.code === '23P01' || /appointments_no_double_booking/.test(msg)) return new AppError('NF_APPOINTMENT_CONFLICT', msg, e);
  if (anyE?.code === '23505' && /uq_clients_business_phone/.test(msg + (anyE?.details ?? ''))) return new AppError('NF_CLIENT_PHONE_EXISTS', msg, e);
  if (anyE?.code === '42501' || /row-level security/.test(msg)) return new AppError('NF_FORBIDDEN', msg, e);
  if (/Network request failed|Failed to fetch|fetch failed|timeout/i.test(msg)) return new AppError('NF_NETWORK', msg, e);
  return new AppError('NF_UNKNOWN', msg, e);
}
