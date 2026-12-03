import { formatPhone } from '@nailflow/shared';
import { StyleSheet, View } from 'react-native';
import { Avatar, Card, StatusBadge, Text } from '@/components/ui';
import type { ClientListItem } from '../types';
import { useFormat } from '../format';

/** Client Card (spec §4.3) in the CRM list. */
export function ClientRow({ c, timezone, currency, onPress }: { c: ClientListItem; timezone: string; currency: string; onPress: () => void }) {
  const f = useFormat(timezone, currency);
  const name = [c.first_name, c.last_name].filter(Boolean).join(' ');
  const sub = c.next_appointment_at
    ? f.t('clients.nextVisit', { date: f.date(c.next_appointment_at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })
    : c.last_visit_at ? f.t('clients.lastVisit', { date: f.date(c.last_visit_at, { day: 'numeric', month: 'short', year: 'numeric' }) }) : f.t('clients.noVisits');
  const badge = c.segments.find((s) => s !== 'regular') ?? c.segments[0];
  return (
    <Card onPress={onPress} accessibilityLabel={`${name}. ${sub}`}>
      <View style={styles.row}>
        <Avatar name={name} />
        <View style={styles.main}>
          <Text variant="bodyStrong" numberOfLines={1}>{name}</Text>
          <Text variant="footnote" tone="secondary" numberOfLines={1}>{c.phone ? `${formatPhone(c.phone)} · ${sub}` : sub}</Text>
        </View>
        {badge ? <StatusBadge label={f.t(`segments.${badge}`)} tone={badge === 'time_to_book' || badge === 'birthday' ? 'accent' : badge === 'lapsed' || badge === 'no_show' ? 'warning' : 'neutral'} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  main: { flex: 1, gap: 2 },
});
