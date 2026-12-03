import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Card, EmptyState, ErrorState, IconButton, LoadingState, Screen, StatusBadge, Text } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useServices } from '../api';
import { useFormat } from '../format';
import { useBusiness, isManager } from '../useBusiness';

/** Services & price list (spec §16). */
export function ServicesScreen() {
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const q = useServices(m.business_id);
  const canEdit = isManager(m) && m.has_access;
  const groups = new Map<string, NonNullable<typeof q.data>>();
  for (const s of q.data ?? []) {
    const k = s.category?.trim() || t('services.noCategory');
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title1" accessibilityRole="header" style={styles.flex}>{t('services.title')}</Text>
        {canEdit ? <IconButton icon="add-circle" label={t('services.add')} onPress={() => router.push('/(master)/services/new')} /> : null}
      </View>
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        : q.data.length === 0 ? <EmptyState icon="pricetags-outline" title={t('services.emptyTitle')} body={t('services.emptyBody')} actionLabel={canEdit ? t('services.add') : undefined} onAction={() => router.push('/(master)/services/new')} />
        : [...groups.entries()].map(([g, list]) => (
          <View key={g} style={styles.group}>
            <Text variant="subhead" tone="secondary">{g}</Text>
            {list.map((s) => (
              <Card key={s.id} onPress={canEdit ? () => router.push({ pathname: '/(master)/services/[id]', params: { id: s.id } }) : undefined} accessibilityLabel={s.name}>
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{s.name}</Text>
                    <Text variant="footnote" tone="secondary">{f.duration(s.duration_minutes)}</Text>
                  </View>
                  <Text variant="bodyStrong">{`${s.price_is_from ? `${t('services.from')} ` : ''}${f.money(Number(s.price_minor))}`}</Text>
                </View>
                <View style={styles.badges}>
                  {!s.is_active ? <StatusBadge label={t('services.inactive')} tone="neutral" /> : null}
                  {s.is_active && !s.is_online_bookable ? <StatusBadge label={t('services.notOnline')} tone="warning" /> : null}
                </View>
              </Card>
            ))}
          </View>
        ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  group: { gap: 8 },
  badges: { flexDirection: 'row', gap: 6, marginTop: 4 },
});
