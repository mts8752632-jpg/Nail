import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';
import { supabase } from '@/lib/supabase';

type AuthState = { session: Session | null; ready: boolean; recovery: boolean; setSession: (s: Session | null) => void };

export const useAuthStore = create<AuthState>((set) => ({
  session: null,
  ready: false,
  recovery: false,
  setSession: (session) => set({ session, ready: true }),
}));

let started = false;
/** Restores the session from the Keychain and follows auth changes. Call once at startup. */
export function startAuthListener() {
  if (started) return;
  started = true;
  void supabase.auth.getSession().then(({ data }) => useAuthStore.getState().setSession(data.session));
  supabase.auth.onAuthStateChange((event, session) => {
    useAuthStore.setState({ session, ready: true, recovery: event === 'PASSWORD_RECOVERY' ? true : event === 'SIGNED_OUT' ? false : useAuthStore.getState().recovery });
  });
}
