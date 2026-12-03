import type { TFunction } from 'i18next';
import { toAppError } from '@nailflow/shared';

/** Maps any error (Supabase auth, PostgREST, network) to a human message (spec §27: "понятным языком"). */
export function errorMessage(e: unknown, t: TFunction): string {
  const anyE = e as { message?: string; code?: string; status?: number } | null;
  const msg = anyE?.message ?? '';
  // Supabase Auth errors
  if (anyE?.code === 'invalid_credentials' || /Invalid login credentials/i.test(msg)) return t('errors.invalidCredentials');
  if (anyE?.code === 'user_already_exists' || /already registered/i.test(msg)) return t('errors.emailTaken');
  if (anyE?.code === 'email_not_confirmed' || /Email not confirmed/i.test(msg)) return t('errors.emailNotConfirmed');
  if (anyE?.status === 429 || anyE?.code === 'over_request_rate_limit') return t('errors.NF_RATE_LIMITED');
  return t(`errors.${toAppError(e).code}`);
}
