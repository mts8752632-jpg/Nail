import { StyleSheet, View } from 'react-native';
import { FilterChip } from './FilterChip';

/** Multi- or single-select chip group (spec §8.2 «интерактивные чипы»). */
export function ChipGroup<T extends string>({ options, value, onChange, multiple = true }: {
  options: { value: T; label: string }[]; value: T[]; onChange: (v: T[]) => void; multiple?: boolean;
}) {
  const toggle = (v: T) => {
    if (!multiple) return onChange(value.includes(v) ? [] : [v]);
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  };
  return (
    <View style={styles.wrap}>
      {options.map((o) => <FilterChip key={o.value} label={o.label} selected={value.includes(o.value)} onPress={() => toggle(o.value)} />)}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });
