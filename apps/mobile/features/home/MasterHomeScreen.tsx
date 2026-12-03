import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Button, Card, ErrorState, LoadingState, Screen, StatusBadge, Text } from '@/components/ui';
import { useMyContext, useSetActiveRole, useSignOut } from '@/features/auth/api';
import { formatDate, greetingKey } from '@/lib/datetime';
import { errorMessage } from '@/lib/errors';

/**
 * Stage 1 master home: real server context (business, role, entitlement).
 * Replaced by the full Dashboard + tab bar in stage 2 (docs/ROADMAP.md).
 */
export function MasterHomeScreen() {
  const { t, i18n } = useTranslation();
  const ctx = useMyContext();
  const setRole = useSetActiveRole();
  const signOut = useSignOut();
  if (ctx.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (ctx.error) return <Screen scroll={false}><ErrorState message={errorMessage(ctx.error, t)} onRetry={() => void ctx.refetch()} /></Screen>;
  const m = ctx.data.memberships[0];
  const name = ctx.data.profile?.full_name.split(' ')[0] ?? '';
  return (
    <Screen refreshing={ctx.isRefetching} onRefresh={() => void ctx.refetch()}>
      <Text variant="footnote" tone="secondary">{formatDate(new Date(), i18n.language, m?.timezone, { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
      <Text variant="largeTitle" accessibilityRole="header">{t(greetingKey(), { name })}</Text>
      {m ? (
        <Card>
          <View style={{ gap: 8 }}>
            <Text variant="title3">{m.business_name}</Text>
            {m.has_access ? (
              m.subscription_status === 'trialing' && m.trial_ends_at ? (
                <StatusBadge tone="accent" label={t('home.trialEnds', { date: formatDate(m.trial_ends_at, i18n.language, m.timezone) })} />
              ) : (
                <StatusBadge tone="success" label={m.plan_code ?? ''} />
              )
            ) : (
              <StatusBadge tone="warning" label={t('home.subscriptionInactive')} />
            )}
          </View>
        </Card>
      ) : null}
      <View style={{ flex: 1 }} />
      <Button title={t('home.switchToClient')} variant="secondary" loading={setRole.isPending}
        onPress={() => setRole.mutate('client', { onSuccess: () => router.replace('/(client)') })} />
      <Button title={t('common.signOut')} variant="ghost" loading={signOut.isPending} onPress={() => signOut.mutate(undefined, { onSettled: () => router.replace('/') })} />
    </Screen>
  );
}
