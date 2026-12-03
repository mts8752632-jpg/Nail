import { formatMoney } from '@nailflow/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Icon, StatusBadge, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { shopMediaUrl } from '../api';
import type { ProductCard } from '../types';

/** Catalog card: image, title, supplier, price (and old price), rating, availability. */
export function ProductTile({ p, width }: { p: ProductCard; width?: number }) {
  const { t, i18n } = useTranslation();
  const { colors, radius } = useTheme();
  const url = shopMediaUrl(p.image);
  const discounted = p.compare_at_price_minor != null && p.price_minor != null && p.compare_at_price_minor > p.price_minor;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.title}
      onPress={() => router.push({ pathname: '/(master)/shop/product/[id]', params: { id: p.id } })}
      style={({ pressed }) => [styles.card, { width, backgroundColor: colors.surface, borderRadius: radius.lg, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={[styles.imageBox, { backgroundColor: colors.surfaceMuted, borderRadius: radius.md }]}>
        {url ? <Image source={{ uri: url }} style={styles.image} contentFit="cover" accessibilityIgnoresInvertColors /> : <Icon name="image-outline" size={28} color={colors.textTertiary} />}
        {p.is_favorite ? <View style={styles.fav}><Icon name="heart" size={16} color={colors.danger} /></View> : null}
      </View>
      <Text variant="footnote" tone="secondary" numberOfLines={1}>{p.brand ?? p.supplier.name}</Text>
      <Text variant="subhead" numberOfLines={2} style={styles.title}>{p.title}</Text>
      <View style={styles.priceRow}>
        {p.price_minor != null ? (
          <Text variant="bodyStrong" tone={discounted ? 'danger' : 'primary'}>
            {formatMoney(p.price_minor, p.currency, i18n.language)}
          </Text>
        ) : null}
        {discounted ? <Text variant="caption" tone="tertiary" style={styles.strike}>{formatMoney(p.compare_at_price_minor!, p.currency, i18n.language)}</Text> : null}
      </View>
      <View style={styles.meta}>
        {p.rating_count > 0 && p.rating_avg != null ? (
          <View style={styles.rating}>
            <Icon name="star" size={12} color={colors.warning} />
            <Text variant="caption" tone="secondary">{`${Number(p.rating_avg).toFixed(1)} (${p.rating_count})`}</Text>
          </View>
        ) : null}
        {!p.in_stock ? <StatusBadge label={t('shop.outOfStock')} tone="neutral" /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: 8, gap: 4, borderWidth: StyleSheet.hairlineWidth },
  imageBox: { aspectRatio: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 4 },
  image: { width: '100%', height: '100%' },
  fav: { position: 'absolute', top: 6, right: 6 },
  title: { minHeight: 38 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
  strike: { textDecorationLine: 'line-through' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', minHeight: 16 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});
