import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { env } from './env';
import { secureStorage } from './secureStorage';
import type { Database } from '@/types/database';

const isTest = process.env.NODE_ENV === 'test';

export const supabase = createClient<Database>(env.supabaseUrl || 'http://localhost:54321', env.supabaseAnonKey || 'missing-key', {
  auth: {
    storage: Platform.OS === 'web' ? undefined : secureStorage,
    autoRefreshToken: !isTest,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});

// Refresh tokens only while the app is in the foreground (Supabase RN guidance).
if (!isTest) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}
