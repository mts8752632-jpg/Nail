import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

/**
 * Server-side app configuration (migration 1300). `billing_mode = 'free'` means the testing mode:
 * no subscriptions, paywall or Academy payments; all money flows exist but are switched off on the server.
 */
export type AppConfig = { billing_mode: 'free' | 'live'; academy_video_provider: 'supabase_storage' | 'cloudflare_stream'; trial_days: number };

export const configKeys = { app: ['config', 'app'] as const };

export function useAppConfig() {
  return useQuery({
    queryKey: configKeys.app,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_app_config');
      if (error) throw error;
      return data as unknown as AppConfig;
    },
  });
}
