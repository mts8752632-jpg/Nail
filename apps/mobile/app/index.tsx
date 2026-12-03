import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingState, Screen } from '@/components/ui';
import { useMyContext } from '@/features/auth/api';
import { DemoAutoSignIn, isDemoEnabled } from '@/features/auth/demo';
import { isConfigured } from '@/lib/env';
import { errorMessage } from '@/lib/errors';
import { useAuthStore } from '@/store/auth';
import { usePreferencesStore } from '@/store/preferences';

/** Splash gate: restores the session and routes to the right UI for the active role. */
export default function Index() {
  const { t } = useTranslation();
  const { session, ready, recovery } = useAuthStore();
  const onboardingSeen = usePreferencesStore((s) => s.onboardingSeen);
  const demoDeclined = usePreferencesStore((s) => s.demoDeclined);
  const ctx = useMyContext();

  if (!isConfigured) return <Screen scroll={false}><ErrorState message={t('errors.configMissing')} /></Screen>;
  if (!ready) return <Screen scroll={false}><LoadingState /></Screen>;
  if (!session && isDemoEnabled && !demoDeclined) return <DemoAutoSignIn />;
  if (!session) return <Redirect href={onboardingSeen ? '/(auth)/sign-in' : '/(auth)/language'} />;
  if (recovery) return <Redirect href="/reset-password" />;
  if (ctx.isPending) return <Screen scroll={false}><LoadingState label={t('common.loading')} /></Screen>;
  if (ctx.error) return <Screen scroll={false}><ErrorState message={errorMessage(ctx.error, t)} onRetry={() => void ctx.refetch()} /></Screen>;

  const { profile, memberships } = ctx.data;
  const wantsMaster = profile?.active_role === 'master' || (profile?.active_role == null && memberships.length > 0);
  if (wantsMaster && memberships.length > 0) return <Redirect href="/(master)" />;
  return <Redirect href="/(client)" />;
}
