import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { HIT_SLOP_MIN } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type ButtonProps = Omit<PressableProps, 'children'> & {
  title: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'lg';
  loading?: boolean;
  icon?: IconName;
  fullWidth?: boolean;
};

/** Primary / Secondary buttons of the design system (spec §4.3). */
export function Button({ title, variant = 'primary', size = 'lg', loading, disabled, icon, fullWidth = true, onPress, style, ...rest }: ButtonProps) {
  const { colors, radius } = useTheme();
  const isDisabled = disabled || loading;
  const bg = { primary: colors.primary, secondary: colors.surface, ghost: 'transparent', danger: colors.danger }[variant];
  const fg = { primary: colors.onPrimary, secondary: colors.textPrimary, ghost: colors.textPrimary, danger: '#FFFFFF' }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      accessibilityLabel={title}
      disabled={isDisabled}
      onPress={(e) => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress?.(e);
      }}
      style={(state) => [
        styles.base,
        {
          backgroundColor: bg,
          borderRadius: radius.lg,
          minHeight: size === 'lg' ? 54 : HIT_SLOP_MIN,
          borderWidth: variant === 'secondary' ? StyleSheet.hairlineWidth * 2 : 0,
          borderColor: colors.border,
          opacity: isDisabled ? 0.5 : state.pressed ? 0.85 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          transform: [{ scale: state.pressed ? 0.98 : 1 }],
        },
        typeof style === 'function' ? style(state) : style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          <Text variant="bodyStrong" style={{ color: fg }}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
