import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** Settings-style row (iOS grouped list pattern). Without onPress it is a plain info row. */
export function ListRow({
  title, subtitle, value, icon, onPress, destructive, chevron = !!onPress, accessibilityHint,
}: { title: string; subtitle?: string | null; value?: string | null; icon?: IconName; onPress?: () => void; destructive?: boolean; chevron?: boolean; accessibilityHint?: string }) {
  const { colors } = useTheme();
  const content = (
    <View style={styles.row}>
      {icon ? <Icon name={icon} size={20} color={destructive ? colors.danger : colors.secondary} /> : null}
      <View style={styles.texts}>
        <Text variant="body" tone={destructive ? 'danger' : 'primary'}>{title}</Text>
        {subtitle ? <Text variant="footnote" tone="secondary">{subtitle}</Text> : null}
      </View>
      {value ? <Text variant="callout" tone="secondary" numberOfLines={1} style={styles.value}>{value}</Text> : null}
      {chevron ? <Icon name="chevron-forward" size={18} color={colors.textTertiary} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={accessibilityHint} onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      {content}
    </Pressable>
  );
}

export function Divider() {
  const { colors } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8 },
  texts: { flex: 1, gap: 2 },
  value: { maxWidth: '45%' },
});
