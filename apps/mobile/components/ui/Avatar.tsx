import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { Text } from './Text';

/** Initials avatar (no remote images needed for CRM records). */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const { colors } = useTheme();
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
  return (
    <View accessibilityElementsHidden importantForAccessibility="no"
      style={[styles.box, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accentSoft }]}>
      <Text variant={size >= 56 ? 'title2' : 'subhead'} style={{ color: colors.accent }}>{initials || '•'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ box: { alignItems: 'center', justifyContent: 'center' } });
