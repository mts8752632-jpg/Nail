/**
 * Auth & account bootstrap. All state lives in Supabase; nothing here is local-only.
 */
import * as Linking from 'expo-linking';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LEGAL_VERSIONS, type AppLocale, type ClientSignUpInput, type MasterSignUpInput, clientSignUpSchema, masterSignUpSchema } from '@nailflow/shared';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/auth';

export type Membership = {
  member_id: string; business_id: string; business_name: string; role: 'owner' | 'admin' | 'master' | 'receptionist';
  currency: string; timezone: string; type: 'solo' | 'salon'; country: string; has_access: boolean;
  subscription_status: string | null; plan_code: string | null; trial_ends_at: string | null;
};
export type ClientLink = { client_id: string; business_id: string; business_name: string; avatar_path: string | null; currency: string; timezone: string };
export type MyContext = {
  profile: { id: string; full_name: string; email: string | null; phone: string | null; locale: AppLocale; active_role: 'master' | 'client' | null; timezone: string } | null;
  memberships: Membership[];
  client_links: ClientLink[];
  is_platform_admin: boolean;
};

export const authKeys = { context: ['me', 'context'] as const };

const redirectTo = (path: string) => Linking.createURL(path);

/** Business data captured at master sign-up, kept in user metadata until the business is created. */
type PendingBusiness = { name: string; type: 'solo' | 'salon'; country: string; city?: string; currency: string; timezone: string; locale: AppLocale; phone: string };

export async function fetchMyContext(): Promise<MyContext> {
  const { data, error } = await supabase.rpc('get_my_context');
  if (error) throw error;
  return data as unknown as MyContext;
}

/** Creates the pending business (if any) once the master has a session. Idempotent. */
export async function ensurePendingBusiness(ctx: MyContext): Promise<boolean> {
  if (ctx.memberships.length > 0) return false;
  const { data: userData } = await supabase.auth.getUser();
  const pending = userData.user?.user_metadata?.pending_business as PendingBusiness | undefined;
  if (!pending) return false;
  const { error } = await supabase.rpc('create_business', {
    p_name: pending.name,
    p_type: pending.type,
    p_country: pending.country,
    p_city: pending.city ?? undefined,
    p_currency: pending.currency,
    p_timezone: pending.timezone,
    p_locale: pending.locale,
    p_phone: pending.phone,
  });
  if (error) throw error;
  await supabase.auth.updateUser({ data: { pending_business: null } });
  return true;
}

export function useMyContext() {
  const session = useAuthStore((s) => s.session);
  return useQuery({
    queryKey: authKeys.context,
    enabled: !!session,
    queryFn: async () => {
      let ctx = await fetchMyContext();
      if (await ensurePendingBusiness(ctx)) ctx = await fetchMyContext();
      return ctx;
    },
  });
}

export function useSignIn() {
  return useMutation({
    mutationFn: async (v: { email: string; password: string }) => {
      const { data, error } = await supabase.auth.signInWithPassword({ email: v.email.trim().toLowerCase(), password: v.password });
      if (error) throw error;
      return data;
    },
  });
}

export function useSignUpMaster() {
  return useMutation({
    mutationFn: async (input: MasterSignUpInput) => {
      const v = masterSignUpSchema.parse(input);
      const pending: PendingBusiness = {
        name: v.businessName, type: v.businessType, country: v.country, city: v.city, currency: v.currency,
        timezone: v.timezone, locale: v.locale, phone: v.phone,
      };
      const { data, error } = await supabase.auth.signUp({
        email: v.email,
        password: v.password,
        options: {
          emailRedirectTo: redirectTo('auth/callback'),
          data: {
            full_name: v.fullName, phone: v.phone, locale: v.locale, role: 'master', country: v.country, timezone: v.timezone,
            terms_version: LEGAL_VERSIONS.terms, privacy_version: LEGAL_VERSIONS.privacy, pending_business: pending,
          },
        },
      });
      if (error) throw error;
      // Session exists immediately when email confirmation is disabled → create the business now.
      if (data.session) await ensurePendingBusiness(await fetchMyContext());
      return { needsEmailConfirmation: !data.session, email: v.email };
    },
  });
}

export function useSignUpClient() {
  return useMutation({
    mutationFn: async (input: ClientSignUpInput) => {
      const v = clientSignUpSchema.parse(input);
      const { data, error } = await supabase.auth.signUp({
        email: v.email,
        password: v.password,
        options: {
          emailRedirectTo: redirectTo('auth/callback'),
          data: {
            full_name: v.fullName, phone: v.phone ?? undefined, locale: v.locale, role: 'client',
            terms_version: LEGAL_VERSIONS.terms, privacy_version: LEGAL_VERSIONS.privacy,
          },
        },
      });
      if (error) throw error;
      return { needsEmailConfirmation: !data.session, email: v.email };
    },
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: async (email: string) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: redirectTo('auth/callback?next=reset-password') });
      // Do not reveal whether the account exists (account enumeration protection).
      if (error && error.status !== 400 && error.status !== 404) throw error;
    },
  });
}

export function useUpdatePassword() {
  return useMutation({
    mutationFn: async (password: string) => {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
    },
  });
}

export function useSetActiveRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (role: 'master' | 'client') => {
      const { error } = await supabase.rpc('set_active_role', { p_role: role });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: authKeys.context }),
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    },
    onSettled: () => qc.clear(),
  });
}

/** Handles nailflow://auth/callback?code=… (email confirmation, password recovery; PKCE). */
export async function exchangeAuthCode(code: string) {
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) throw error;
}

/** Saves the interface language on the profile (used for server-side push/email texts, spec §23). */
export function useUpdateProfileLocale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (locale: AppLocale) => {
      const { data: auth } = await supabase.auth.getSession();
      const uid = auth.session?.user.id;
      if (!uid) throw new Error('NF_UNAUTHENTICATED');
      const { error } = await supabase.from('profiles').update({ locale }).eq('id', uid);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: authKeys.context }),
  });
}
