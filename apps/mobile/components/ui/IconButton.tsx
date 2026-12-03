import { Pressable, StyleSheet, View } from 'react-native';
import { HIT_SLOP_MIN } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function IconButton({
  icon, label, onPress, variant = 'plain', badge, disabled,
}: { icon: IconName; label: string; onPress: () => void; variant?: 'plain' | 'filled'; badge?: number; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: variant === 'filled' ? colors.surface : 'transparent', opacity: pressed || disabled ? 0.6 : 1 },
      ]}
    >
      <Icon name={icon} />
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.danger }]}>
          <Text variant="caption" style={{ color: '#fff', fontSize: 10 }}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { width: HIT_SLOP_MIN, height: HIT_SLOP_MIN, borderRadius: HIT_SLOP_MIN / 2, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
});
