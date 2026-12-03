import { useMyContext, type Membership } from '@/features/auth/api';
import { usePreferencesStore } from '@/store/preferences';

/**
 * The business the master is working in. Accounts may own up to 3 businesses (A2): the selection
 * is remembered on the device; the first membership is the default.
 */
export function useActiveMembership(): Membership | undefined {
  const ctx = useMyContext();
  const selected = usePreferencesStore((s) => s.activeBusinessId);
  const list = ctx.data?.memberships ?? [];
  return list.find((m) => m.business_id === selected) ?? list[0];
}

/** Same as useActiveMembership but asserts presence (used under the master layout gate). */
export function useBusiness(): Membership {
  const m = useActiveMembership();
  if (!m) throw new Error('useBusiness() used outside the master area');
  return m;
}

export const isManager = (m: Membership) => m.role === 'owner' || m.role === 'admin';
