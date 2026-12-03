import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Card, EmptyState, ErrorState, Icon, IconButton, ListRow, LoadingState, Screen, SectionHeader, StatCard, Text, Button, Divider } from '@/components/ui';
import { useUnreadCount } from '@/features/notifications/api';
import { useTheme } from '@/hooks/useTheme';
import { greetingKey } from '@/lib/datetime';
import { errorMessage } from '@/lib/errors';
import { useDashboard } from '../api';
import { AppointmentCard } from '../components/AppointmentCard';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';

/** Dashboard — «Главная» (spec §6). All figures come from get_dashboard (server-side). */
export function DashboardScreen() {
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const q = useDashboard(m.business_id);
  const unread = useUnreadCount();
  const { colors } = useTheme();
  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const d = q.data;
  const name = (d.display_name ?? '').split(' ')[0] ?? '';
  const s = d.summary;
  const openCalendar = () => router.push('/(master)/(tabs)/calendar');
  return (
    <Screen edges={['top']} refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); void unread.refetch(); }}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text variant="footnote" tone="secondary" style={styles.cap}>{f.day(d.today)}</Text>
          <Text variant="title1" accessibilityRole="header">{t(greetingKey(), { name })}</Text>
        </View>
        <IconButton icon="notifications-outline" label={t('notifications.title')} badge={unread.data ?? 0} onPress={() => router.push('/(master)/notifications')} />
      </View>

      {!m.has_access ? (
        <Card>
          <Text variant="bodyStrong" tone="warning">{t('home.subscriptionInactive')}</Text>
        </Card>
      ) : null}

      <View style={styles.grid}>
        <StatCard label={t('dashboard.revenueToday')} value={f.money(d.revenue.today)} current={d.revenue.today} previous={d.revenue.yesterday} comparisonLabel={t('dashboard.vsYesterday')} />
        <StatCard label={t('dashboard.revenueMonth')} value={f.money(d.revenue.month)} current={d.revenue.month} previous={d.revenue.prev_month} comparisonLabel={t('dashboard.vsPrevMonth')} />
      </View>
      <View style={styles.grid}>
        <StatCard label={t('dashboard.visitsMonth')} value={String(d.visits.month)} current={d.visits.month} previous={d.visits.prev_month} comparisonLabel={t('dashboard.vsPrevMonth')} />
        {d.net_profit ? (
          <StatCard label={t('dashboard.netProfit')} value={f.money(d.net_profit.month)} current={d.net_profit.month} previous={d.net_profit.prev_month} comparisonLabel={t('dashboard.vsPrevMonth')} />
        ) : null}
      </View>

      <View style={styles.grid}>
        <Button title={t('dashboard.newAppointment')} icon="add" size="md" style={styles.flex} disabled={!m.has_access}
          onPress={() => router.push('/(master)/appointment/new')} />
        <Button title={t('dashboard.addClient')} icon="person-add-outline" variant="secondary" size="md" style={styles.flex} disabled={!m.has_access}
          onPress={() => router.push('/(master)/client/new')} />
      </View>

      <Card onPress={() => router.push('/(master)/shop')} accessibilityLabel={t('shop.title')}>
        <View style={styles.header}>
          <Icon name="bag-handle-outline" size={26} color={colors.accent} />
          <View style={styles.flex}>
            <Text variant="bodyStrong">{t('shop.title')}</Text>
            <Text variant="footnote" tone="secondary">{t('shop.homeCardBody')}</Text>
          </View>
          <Icon name="chevron-forward" size={18} color={colors.textTertiary} />
        </View>
      </Card>

      <SectionHeader title={t('dashboard.todayAppointments')} action={t('dashboard.openCalendar')} onAction={openCalendar} />
      {d.today_appointments.length === 0 ? (
        <EmptyState icon="calendar-clear-outline" title={t('dashboard.noToday')} body={t('dashboard.noTodayBody')} />
      ) : d.today_appointments.map((a) => (
        <AppointmentCard key={a.id} a={a} timezone={d.timezone} onPress={() => router.push(`/(master)/appointment/${a.id}`)} />
      ))}

      <SectionHeader title={t('dashboard.summary')} />
      <Card>
        <ListRow title={t('dashboard.sumToday')} value={String(s.today)} onPress={openCalendar} />
        <Divider />
        <ListRow title={t('dashboard.sumTomorrow')} value={String(s.tomorrow)} onPress={openCalendar} />
        <Divider />
        <ListRow icon="checkmark-circle-outline" title={t('dashboard.sumConfirmed')} value={String(s.confirmed)} />
        <Divider />
        <ListRow icon="help-circle-outline" title={t('dashboard.sumUnanswered')} value={String(s.unanswered)} />
        <Divider />
        <ListRow icon="swap-horizontal-outline" title={t('dashboard.sumReschedule')} value={String(s.reschedule_requested)} />
        <Divider />
        <ListRow icon="notifications-outline" title={t('dashboard.sumNeedsReminder')} value={String(s.needs_reminder)} />
      </Card>

      {d.reschedule_requests.length > 0 ? (
        <>
          <SectionHeader title={t('dashboard.rescheduleRequests')} />
          {d.reschedule_requests.map((a) => (
            <AppointmentCard key={a.id} a={a} timezone={d.timezone} showPreferences={false} onPress={() => router.push(`/(master)/appointment/${a.id}`)} />
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  cap: { textTransform: 'capitalize' },
  grid: { flexDirection: 'row', gap: 12 },
});
