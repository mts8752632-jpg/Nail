/** Public runtime configuration. Only EXPO_PUBLIC_* values (safe to ship) are read here. */
function read(name: string, value: string | undefined, required: boolean): string {
  if (!value && required) {
    // Fail loudly in development; the app shows a configuration error screen instead of a broken UI.
    console.error(`Missing environment variable ${name}. Copy apps/mobile/.env.example to .env.`);
  }
  return value ?? '';
}

export const env = {
  supabaseUrl: read('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL, true),
  supabaseAnonKey: read('EXPO_PUBLIC_SUPABASE_ANON_KEY', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY, true),
  appUrl: read('EXPO_PUBLIC_APP_URL', process.env.EXPO_PUBLIC_APP_URL, false) || 'https://nailflow.app',
  revenueCatIosKey: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '',
  revenueCatAndroidKey: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
  sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? '',
  /** Preview builds only (EAS environment "preview"): shared demo account on the test project. Never set for production. */
  demoEmail: process.env.EXPO_PUBLIC_DEMO_EMAIL ?? '',
  demoPassword: process.env.EXPO_PUBLIC_DEMO_PASSWORD ?? '',
};

export const isConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);

export const isDemoEnabled = Boolean(env.demoEmail && env.demoPassword);
