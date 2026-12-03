import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, ErrorState, ListRow, LoadingState, Screen, StatusBadge, Text } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useSupplierPublic } from '../api';
import { SupplierLogo } from '../components/SupplierLogo';
import { ScreenHeader } from '../components/ScreenHeader';

/** Public supplier profile shown to buyers. Legal data stays private (shown to admins only). */
export function SupplierPublicScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const q = useSupplierPublic(id);
  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const s = q.data;
  const since = new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(new Date(s.member_since));
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={s.name} />
      <View style={styles.hero}>
        <SupplierLogo name={s.name} path={s.logo} size={64} />
        <View style={styles.flex}>
          <Text variant="title3">{s.name}</Text>
          <View style={styles.badges}>
            {s.verified ? <StatusBadge label={t('shop.verifiedSupplier')} tone="success" /> : null}
            {s.rating_avg != null ? <StatusBadge label={`★ ${Number(s.rating_avg).toFixed(1)} (${s.rating_count})`} tone="neutral" /> : null}
          </View>
        </View>
      </View>
      {s.description ? <Text variant="body">{s.description}</Text> : null}
      <Card padded={false}>
        <ListRow icon="calendar-outline" title={t('shop.memberSince')} value={since} />
        <Divider />
        <ListRow icon="airplane-outline" title={t('shop.shipsFromTitle')} value={s.ships_from_country} />
        <Divider />
        <ListRow icon="globe-outline" title={t('shop.shipsTo')} value={s.ship_to_countries.join(', ')} />
        <Divider />
        <ListRow icon="time-outline" title={t('shop.handlingTime')} value={t('shop.daysCount', { count: s.handling_days })} />
      </Card>
      <Button title={t('shop.allProductsOf', { count: s.products })} disabled={s.products === 0}
        onPress={() => router.push({ pathname: '/(master)/shop/search', params: { supplierId: s.id, title: s.name } })} />
      {s.return_policy ? (
        <View style={styles.section}>
          <Text variant="title3" accessibilityRole="header">{t('shop.returns')}</Text>
          <Text variant="body">{s.return_policy}</Text>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  flex: { flex: 1, gap: 6 },
  badges: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  section: { gap: 8 },
});
