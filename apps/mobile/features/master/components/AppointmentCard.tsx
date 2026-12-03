import { durationMinutes } from '@nailflow/shared';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, StatusBadge, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { STATUS_TONE, useFormat } from '../format';
import type { AppointmentView } from '../types';

/**
 * Appointment Card (spec §4.3, §6.3): time, client, services, duration, price, status and the
 * client's comfort preferences (drink, colours, movie, important note).
 */
export function AppointmentCard({ a, timezone, onPress, showPreferences = true }: { a: AppointmentView; timezone: string; onPress?: () => void; showPreferences?: boolean }) {
  const { colors } = useTheme();
  const f = useFormat(timezone, a.currency);
  const name = [a.client.first_name, a.client.last_name].filter(Boolean).join(' ');
  const services = a.services.map((s) => s.name).join(', ') || f.t('appointment.noService');
  const minutes = durationMinutes(a.starts_at, a.ends_at);
  const p = a.preferences;
  const prefs = showPreferences && p ? [
    p.drink ? { icon: 'cafe-outline' as const, text: [p.drink, p.drink_preparation].filter(Boolean).join(', ') } : null,
    p.colors?.length ? { icon: 'color-palette-outline' as const, text: p.colors.map((c) => f.t(`prefs.color.${c}`, { defaultValue: c })).join(', ') } : null,
    p.no_movies ? { icon: 'film-outline' as const, text: f.t('prefs.noMovies') } : p.movie_preference ? { icon: 'film-outline' as const, text: p.movie_preference } : null,
  ].filter((x): x is { icon: 'cafe-outline' | 'color-palette-outline' | 'film-outline'; text: string } => !!x) : [];
  const dimmed = a.status === 'cancelled' || a.status === 'no_show';
  return (
    <Card onPress={onPress} accessibilityLabel={`${f.time(a.starts_at)} ${name}, ${services}, ${f.status(a.status)}`} style={dimmed ? { opacity: 0.6 } : undefined}>
      <View style={styles.row}>
        <View style={[styles.timeCol, { borderRightColor: colors.border }]}>
          <Text variant="bodyStrong" style={styles.tabular}>{f.time(a.starts_at)}</Text>
          <Text variant="caption" tone="tertiary" style={styles.tabular}>{f.time(a.ends_at)}</Text>
        </View>
        <View style={styles.main}>
          <View style={styles.titleRow}>
            <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>{name}</Text>
            <Text variant="subhead" style={styles.tabular}>{f.money(a.price_minor)}</Text>
          </View>
          <Text variant="footnote" tone="secondary" numberOfLines={2}>{`${services} · ${f.duration(minutes)}`}</Text>
          <StatusBadge label={f.status(a.status)} tone={STATUS_TONE[a.status]} />
          {prefs.map((x) => (
            <View key={x.icon} style={styles.pref}>
              <Icon name={x.icon} size={14} color={colors.secondary} />
              <Text variant="footnote" tone="secondary" numberOfLines={1} style={styles.flex}>{x.text}</Text>
            </View>
          ))}
          {showPreferences && a.client.important_note ? (
            <View style={[styles.note, { backgroundColor: colors.warningSoft }]}>
              <Icon name="alert-circle-outline" size={14} color={colors.warning} />
              <Text variant="footnote" style={styles.flex} numberOfLines={2}>{a.client.important_note}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  timeCol: { width: 56, borderRightWidth: StyleSheet.hairlineWidth, paddingRight: 8, gap: 2 },
  main: { flex: 1, gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  pref: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, borderRadius: 10 },
});
