import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/auth';

type Result = { data?: unknown; error?: unknown; count?: number };
type RpcHandler = Result | ((args: Record<string, unknown>) => Result);

/**
 * Replaces the network layer of the Supabase client for screen tests: RPCs answer from `rpc`,
 * table queries (any chain of .select/.eq/.order/…) resolve to `tables[name]`.
 */
export function mockSupabase(opts: { rpc?: Record<string, RpcHandler>; tables?: Record<string, Result> }) {
  const rpc = jest.spyOn(supabase, 'rpc').mockImplementation(((fn: string, args: Record<string, unknown>) => {
    const h = opts.rpc?.[fn];
    if (!h) return Promise.resolve({ data: null, error: { message: `unexpected rpc ${fn}` } });
    const r = typeof h === 'function' ? h(args ?? {}) : h;
    return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
  }) as never);
  const from = jest.spyOn(supabase, 'from').mockImplementation(((table: string) => {
    const r = opts.tables?.[table] ?? { data: [] };
    const result = { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null };
    const chain: Record<string, unknown> = {};
    const proxy: unknown = new Proxy(chain, {
      get: (_t, p) => (p === 'then' ? (res: (v: unknown) => void, rej: (e: unknown) => void) => Promise.resolve(result).then(res, rej) : () => proxy),
    });
    return proxy;
  }) as never);
  jest.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null } as never);
  useAuthStore.setState({ session: { user: { id: 'user-1' } } as never, ready: true });
  return { rpc, from };
}

export const membership = {
  member_id: 'staff-1', business_id: 'biz-1', business_name: 'Ola Nails', role: 'owner', currency: 'PLN', timezone: 'Europe/Warsaw',
  type: 'solo', country: 'PL', has_access: true, subscription_status: 'trialing', plan_code: null, trial_ends_at: '2026-12-17T00:00:00Z',
};

export const myContext = {
  profile: { id: 'user-1', full_name: 'Ola Kowalska', email: 'ola@example.com', phone: null, locale: 'en', active_role: 'master', timezone: 'Europe/Warsaw' },
  memberships: [membership], client_links: [], is_platform_admin: false,
};

export function appointment(over: Record<string, unknown> = {}) {
  return {
    id: 'appt-1', business_id: 'biz-1', staff_member_id: 'staff-1', staff_name: 'Ola', starts_at: '2026-12-03T09:00:00Z', ends_at: '2026-12-03T10:30:00Z',
    status: 'confirmed', source: 'master', price_minor: 15000, currency: 'PLN', note: null, client_comment: null, reschedule_note: null,
    cancellation_reason: null, payment_status: 'unpaid', allow_overlap: false, confirmed_at: null,
    client: { id: 'client-1', first_name: 'Anna', last_name: 'Nowak', phone: '+48500100200', important_note: null },
    preferences: null, services: [{ service_id: 'svc-1', name: 'Gel polish', price_minor: 15000, duration_minutes: 90 }], visit_id: null,
    ...over,
  };
}
