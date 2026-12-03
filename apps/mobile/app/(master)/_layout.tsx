import { Redirect, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingState, Screen } from '@/components/ui';
import { useMyContext } from '@/features/auth/api';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { useAuthStore } from '@/store/auth';

/** Master area gate: signed in and member of at least one business. */
export default function MasterLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const session = useAuthStore((s) => s.session);
  const ctx = useMyContext();
  if (!session) return <Redirect href="/" />;
  if (ctx.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (ctx.error) return <Screen scroll={false}><ErrorState message={errorMessage(ctx.error, t)} onRetry={() => void ctx.refetch()} /></Screen>;
  if (ctx.data.memberships.length === 0) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
