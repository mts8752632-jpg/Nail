import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { Icon } from './Icon';

export function SearchField({ value, onChangeText, placeholder }: { value: string; onChangeText: (v: string) => void; placeholder: string }) {
  const { colors, radius, typography } = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: colors.surfaceMuted, borderRadius: radius.md }]}>
      <Icon name="search" size={18} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        returnKeyType="search"
        clearButtonMode="never"
        style={[styles.input, typography.callout, { color: colors.textPrimary }]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => onChangeText('')} hitSlop={10}>
          <Icon name="close-circle" size={18} color={colors.textTertiary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8, minHeight: 44 },
  input: { flex: 1, paddingVertical: 10 },
});
