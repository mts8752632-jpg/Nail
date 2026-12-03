import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Card, EmptyState, ErrorState, IconButton, LoadingState, Screen, Text } from '@/components/ui';
import { formatDate } from '@/lib/datetime';
import { errorMessage } from '@/lib/errors';
import { useMarkAllRead, useNotifications } from './api';

/** In-app notification centre (spec §25 «Уведомления»). Opening it marks everything as read. */
export function NotificationsScreen() {
  const { t, i18n } = useTranslation();
  const list = useNotifications();
  const markAll = useMarkAllRead();
  const hasUnread = !!list.data?.some((n) => !n.read_at);
  useEffect(() => { if (hasUnread) markAll.mutate(); }, [hasUnread]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Screen refreshing={list.isRefetching} onRefresh={() => void list.refetch()}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title1" accessibilityRole="header">{t('notifications.title')}</Text>
      </View>
      {list.isPending ? <LoadingState /> : list.error ? <ErrorState message={errorMessage(list.error, t)} onRetry={() => void list.refetch()} />
        : list.data.length === 0 ? <EmptyState icon="notifications-outline" title={t('notifications.empty')} body={t('notifications.emptyBody')} />
        : list.data.map((n) => (
          <Card key={n.id}>
            <Text variant="bodyStrong">{n.title}</Text>
            {n.body ? <Text variant="footnote" tone="secondary">{n.body}</Text> : null}
            <Text variant="caption" tone="tertiary">{formatDate(n.created_at, i18n.language, undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
          </Card>
        ))}
    </Screen>
  );
}
