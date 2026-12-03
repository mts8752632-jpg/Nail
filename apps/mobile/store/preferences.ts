import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { AppLocale } from '@nailflow/shared';

type PreferencesState = {
  /** null = follow device language (spec §23). */
  locale: AppLocale | null;
  colorScheme: 'system' | 'light' | 'dark';
  onboardingSeen: boolean;
  /** Role picked on the "Who are you?" screen before sign-up. */
  pendingRole: 'master' | 'client' | null;
  /** Invite code captured from a deep link before the client signed up. */
  pendingInviteCode: string | null;
  /** Selected business for accounts with several businesses. */
  activeBusinessId: string | null;
  /** Preview builds: the user signed out of the demo account and wants to see the real sign-in flow. */
  demoDeclined: boolean;
  setLocale: (l: AppLocale | null) => void;
  setColorScheme: (s: PreferencesState['colorScheme']) => void;
  setOnboardingSeen: () => void;
  setPendingRole: (r: PreferencesState['pendingRole']) => void;
  setPendingInviteCode: (c: string | null) => void;
  setActiveBusinessId: (id: string | null) => void;
  setDemoDeclined: (v: boolean) => void;
};

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      locale: null,
      colorScheme: 'system',
      onboardingSeen: false,
      pendingRole: null,
      pendingInviteCode: null,
      activeBusinessId: null,
      demoDeclined: false,
      setLocale: (locale) => set({ locale }),
      setColorScheme: (colorScheme) => set({ colorScheme }),
      setOnboardingSeen: () => set({ onboardingSeen: true }),
      setPendingRole: (pendingRole) => set({ pendingRole }),
      setPendingInviteCode: (pendingInviteCode) => set({ pendingInviteCode }),
      setActiveBusinessId: (activeBusinessId) => set({ activeBusinessId }),
      setDemoDeclined: (demoDeclined) => set({ demoDeclined }),
    }),
    { name: 'nailflow.preferences', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
