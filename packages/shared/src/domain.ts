/** Domain enums mirrored from the PostgreSQL schema (supabase/migrations). Keep in sync. */
export const LOCALES = ['ru', 'pl', 'en', 'uk'] as const;
export type AppLocale = (typeof LOCALES)[number];

export const USER_ROLES = ['master', 'client'] as const;
export type UserRoleKind = (typeof USER_ROLES)[number];

export const BUSINESS_ROLES = ['owner', 'admin', 'master', 'receptionist'] as const;
export type BusinessRole = (typeof BUSINESS_ROLES)[number];

export const BUSINESS_TYPES = ['solo', 'salon'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const APPOINTMENT_STATUSES = ['active', 'confirmed', 'reschedule_requested', 'completed', 'no_show', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Statuses that occupy the calendar (mirror of the exclusion constraint predicate). */
export const BLOCKING_STATUSES: readonly AppointmentStatus[] = ['active', 'confirmed', 'reschedule_requested'];

const TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  active: ['confirmed', 'reschedule_requested', 'completed', 'no_show', 'cancelled'],
  confirmed: ['active', 'reschedule_requested', 'completed', 'no_show', 'cancelled'],
  reschedule_requested: ['active', 'confirmed', 'cancelled', 'completed', 'no_show'],
  completed: ['no_show'],
  no_show: ['completed'],
  cancelled: [],
};
/** UI hint only — the database trigger app.appointment_transition_allowed is authoritative. */
export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export const PAYMENT_METHODS = ['cash', 'card', 'transfer', 'online', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const EXPENSE_CATEGORIES = ['materials', 'rent', 'taxes_zus', 'advertising', 'equipment', 'education', 'other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const PREF_SERVICES = ['gel_polish', 'classic_manicure', 'extensions', 'strengthening', 'french', 'design', 'pedicure'] as const;
export const PREF_SHAPES = ['square', 'soft_square', 'oval', 'almond', 'ballerina', 'stiletto'] as const;
export const PREF_LENGTHS = ['short', 'medium', 'long'] as const;
export const PREF_COLORS = ['nude', 'red', 'pink', 'milky', 'black', 'white', 'other'] as const;

export const SUPPORTED_CURRENCIES = ['PLN', 'EUR', 'UAH', 'USD', 'GBP', 'CZK'] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];

export const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'grace_period', 'billing_retry', 'cancelled', 'expired', 'paused'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
