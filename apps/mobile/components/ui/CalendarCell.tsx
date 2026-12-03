import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { Text } from './Text';

/** One day in a month grid / week strip (spec §4.3 Calendar Cell). */
export function CalendarCell({ label, selected, today, muted, disabled, dots = 0, onPress, accessibilityLabel }: {
  label: string; selected?: boolean; today?: boolean; muted?: boolean; disabled?: boolean; dots?: number; onPress?: () => void; accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  const fg = selected ? colors.onPrimary : disabled || muted ? colors.textTertiary : colors.textPrimary;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      onPress={onPress} disabled={disabled || !onPress} style={styles.cell}>
      <View style={[styles.circle, selected && { backgroundColor: colors.primary }, !selected && today && { borderWidth: 1.5, borderColor: colors.accent }]}>
        <Text variant="callout" style={{ color: fg, fontVariant: ['tabular-nums'] }}>{label}</Text>
      </View>
      <View style={styles.dots}>
        {Array.from({ length: Math.min(dots, 3) }, (_, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: selected ? colors.accent : colors.accent }]} />
        ))}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cell: { flex: 1, alignItems: 'center', minHeight: 48, paddingVertical: 2 },
  circle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 2, height: 6, marginTop: 2 },
  dot: { width: 4, height: 4, borderRadius: 2 },
});
