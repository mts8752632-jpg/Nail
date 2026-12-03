import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button, Card, EmptyState, ErrorState, LoadingState, Screen, Text } from '@/components/ui';
import { useMyContext, useSetActiveRole, useSignOut } from '@/features/auth/api';
import { greetingKey } from '@/lib/datetime';
import { errorMessage } from '@/lib/errors';

/** Stage 1 client home: linked masters from the server. Full client tabs arrive in stage 3. */
export function ClientHomeScreen() {
  const { t } = useTranslation();
  const ctx = useMyContext();
  const setRole = useSetActiveRole();
  const signOut = useSignOut();
  if (ctx.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (ctx.error) return <Screen scroll={false}><ErrorState message={errorMessage(ctx.error, t)} onRetry={() => void ctx.refetch()} /></Screen>;
  const { profile, client_links, memberships } = ctx.data;
  return (
    <Screen refreshing={ctx.isRefetching} onRefresh={() => void ctx.refetch()}>
      <Text variant="largeTitle" accessibilityRole="header">{t(greetingKey(), { name: profile?.full_name.split(' ')[0] ?? '' })}</Text>
      {client_links.length === 0 ? (
        <EmptyState icon="qr-code-outline" title={t('common.nothingHere')} />
      ) : (
        client_links.map((l) => (
          <Card key={l.business_id}>
            <Text variant="title3">{l.business_name}</Text>
          </Card>
        ))
      )}
      {memberships.length > 0 ? (
        <Button title={t('home.switchToMaster')} variant="secondary" loading={setRole.isPending}
          onPress={() => setRole.mutate('master', { onSuccess: () => router.replace('/(master)') })} />
      ) : null}
      <Button title={t('common.signOut')} variant="ghost" loading={signOut.isPending} onPress={() => signOut.mutate(undefined, { onSettled: () => router.replace('/') })} />
    </Screen>
  );
}
