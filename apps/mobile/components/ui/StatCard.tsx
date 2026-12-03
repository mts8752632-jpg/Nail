import { StyleSheet, View } from 'react-native';
import { percentChange } from '@nailflow/shared';
import { useTheme } from '@/hooks/useTheme';
import { Card } from './Card';
import { Icon } from './Icon';
import { Text } from './Text';

/** Financial Card (spec §4.3, §6.2): value plus change vs. the previous period. */
export function StatCard({ label, value, current, previous, comparisonLabel, onPress }: {
  label: string; value: string; current?: number; previous?: number; comparisonLabel?: string; onPress?: () => void;
}) {
  const { colors } = useTheme();
  const change = current !== undefined && previous !== undefined ? percentChange(current, previous) : null;
  const up = change !== null && change >= 0;
  return (
    <Card style={styles.card} onPress={onPress} accessibilityLabel={`${label}: ${value}`}>
      <Text variant="footnote" tone="secondary" numberOfLines={1}>{label}</Text>
      <Text variant="title2" numberOfLines={1} adjustsFontSizeToFit style={{ fontVariant: ['tabular-nums'] }}>{value}</Text>
      {change !== null ? (
        <View style={styles.row}>
          <Icon name={up ? 'arrow-up' : 'arrow-down'} size={14} color={up ? colors.success : colors.danger} />
          <Text variant="caption" tone={up ? 'success' : 'danger'}>{`${Math.abs(change).toFixed(0)}%`}</Text>
          {comparisonLabel ? <Text variant="caption" tone="tertiary" numberOfLines={1}>{comparisonLabel}</Text> : null}
        </View>
      ) : comparisonLabel ? <Text variant="caption" tone="tertiary">—</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, gap: 6, minWidth: 150 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
