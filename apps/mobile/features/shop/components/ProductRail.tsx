import { ScrollView, StyleSheet } from 'react-native';
import { SectionHeader } from '@/components/ui';
import type { ProductCard } from '../types';
import { ProductTile } from './ProductTile';

/** Horizontal block of the shop home. Hidden when the server returned no products (no empty shelves). */
export function ProductRail({ title, items, action, onAction }: { title: string; items: ProductCard[]; action?: string; onAction?: () => void }) {
  if (items.length === 0) return null;
  return (
    <>
      <SectionHeader title={title} action={action} onAction={onAction} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} style={styles.bleed}>
        {items.map((p) => <ProductTile key={p.id} p={p} width={156} />)}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  row: { gap: 12, paddingHorizontal: 20 },
  bleed: { marginHorizontal: -20 },
});
