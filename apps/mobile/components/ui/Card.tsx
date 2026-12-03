import { Pressable, StyleSheet, View, type ViewProps } from 'react-native';
import { shadow } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';

export function Card({ children, style, onPress, accessibilityLabel, padded = true, ...rest }: ViewProps & { onPress?: () => void; padded?: boolean }) {
  const { colors, radius, scheme } = useTheme();
  const base = [
    styles.card,
    { backgroundColor: colors.surface, borderRadius: radius.xl, padding: padded ? 16 : 0, borderColor: colors.border },
    scheme === 'light' ? shadow.card : null,
    style,
  ];
  if (!onPress) return <View style={base} {...rest}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [base, { opacity: pressed ? 0.9 : 1 }]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({ card: { borderWidth: StyleSheet.hairlineWidth } });
