import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import { Text } from './Text';

export type SelectOption<T extends string> = { value: T; label: string; hint?: string };

/** Dropdown (spec §4.3) implemented as a native-feeling bottom-sheet picker. */
export function Select<T extends string>({ label, value, options, onChange, error }: { label: string; value: T | undefined; options: SelectOption<T>[]; onChange: (v: T) => void; error?: string }) {
  const { colors, radius } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={{ gap: 6 }}>
      <Text variant="subhead" tone="secondary">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? ''}`}
        onPress={() => setOpen(true)}
        style={[styles.field, { borderColor: error ? colors.danger : colors.border, borderRadius: radius.md, backgroundColor: colors.surface }]}
      >
        <Text tone={current ? 'primary' : 'tertiary'} style={{ flex: 1 }}>
          {current?.label ?? '—'}
        </Text>
        <Icon name="chevron-down" size={18} color={colors.textSecondary} />
      </Pressable>
      {error ? (
        <Text variant="footnote" tone="danger">
          {error}
        </Text>
      ) : null}
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={label}>
        <FlatList
          data={options}
          keyExtractor={(o) => o.value}
          style={{ maxHeight: 420 }}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ selected: item.value === value }}
              onPress={() => {
                onChange(item.value);
                setOpen(false);
              }}
              style={[styles.option, { borderBottomColor: colors.border }]}
            >
              <View style={{ flex: 1 }}>
                <Text>{item.label}</Text>
                {item.hint ? (
                  <Text variant="footnote" tone="secondary">
                    {item.hint}
                  </Text>
                ) : null}
              </View>
              {item.value === value ? <Icon name="checkmark" size={20} color={colors.accent} /> : null}
            </Pressable>
          )}
        />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { borderWidth: 1, minHeight: 50, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  option: { minHeight: 52, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
});
