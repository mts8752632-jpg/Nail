import { StyleSheet, View } from 'react-native';
import type { ProductCard } from '../types';
import { ProductTile } from './ProductTile';

/** Two-column grid used by search results, favorites and supplier pages. */
export function ProductGrid({ items }: { items: ProductCard[] }) {
  const rows: ProductCard[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <View style={styles.grid}>
      {rows.map((r) => (
        <View key={r[0]!.id} style={styles.row}>
          {r.map((p) => <View key={p.id} style={styles.cell}><ProductTile p={p} /></View>)}
          {r.length === 1 ? <View style={styles.cell} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1 },
});
