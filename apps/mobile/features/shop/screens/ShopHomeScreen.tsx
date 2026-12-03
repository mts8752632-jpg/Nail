import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Card, Divider, ErrorState, Icon, IconButton, ListRow, LoadingState, Screen, SectionHeader, Text } from '@/components/ui';
import { useMyContext } from '@/features/auth/api';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { shopMediaUrl, useShopHome } from '../api';
import { CommerceNotice } from '../components/CommerceNotice';
import { ProductRail } from '../components/ProductRail';
import type { SearchSort } from '../types';

const openSearch = (params: { sort?: SearchSort; categoryId?: string; title?: string; supplierId?: string } = {}) =>
  router.push({ pathname: '/(master)/shop/search', params });

/** NAILFLOW SHOP home (SHOP spec §4): search, categories, best sellers, new, offers, recommendations, trusted suppliers. */
export function ShopHomeScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const q = useShopHome();
  const ctx = useMyContext();
  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const h = q.data;
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title1" accessibilityRole="header" style={styles.flex}>{t('shop.title')}</Text>
        <IconButton icon="heart-outline" label={t('shop.favorites')} onPress={() => router.push('/(master)/shop/favorites')} />
      </View>

      <Pressable accessibilityRole="search" accessibilityLabel={t('shop.searchPlaceholder')} onPress={() => openSearch()}
        style={[styles.search, { backgroundColor: colors.surfaceMuted, borderRadius: radius.md }]}>
        <Icon name="search" size={18} color={colors.textSecondary} />
        <Text tone="tertiary">{t('shop.searchPlaceholder')}</Text>
      </Pressable>

      {!h.commerce_enabled ? <CommerceNotice /> : null}

      <SectionHeader title={t('shop.categories')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.catRow}>
        {h.categories.map((c) => {
          const url = shopMediaUrl(c.image);
          return (
            <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={c.name} onPress={() => openSearch({ categoryId: c.id, title: c.name })}
              style={[styles.cat, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg }]}>
              <View style={[styles.catIcon, { backgroundColor: colors.accentSoft }]}>
                {url ? <Image source={{ uri: url }} style={styles.catImage} /> : <Icon name="sparkles-outline" size={20} color={colors.accent} />}
              </View>
              <Text variant="footnote" numberOfLines={2} align="center">{c.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ProductRail title={t('shop.recommended')} items={h.recommended} />
      <ProductRail title={t('shop.bestSellers')} items={h.best_sellers} action={t('shop.seeAll')} onAction={() => openSearch({ sort: 'popular', title: t('shop.bestSellers') })} />
      <ProductRail title={t('shop.newArrivals')} items={h.new_arrivals} action={t('shop.seeAll')} onAction={() => openSearch({ sort: 'new', title: t('shop.newArrivals') })} />
      <ProductRail title={t('shop.specialOffers')} items={h.special_offers} />

      {h.trusted_suppliers.length > 0 ? (
        <>
          <SectionHeader title={t('shop.trustedSuppliers')} />
          <Card padded={false}>
            {h.trusted_suppliers.map((s, i) => (
              <View key={s.id}>
                {i > 0 ? <Divider /> : null}
                <ListRow icon="storefront-outline" title={s.name} subtitle={t('shop.productsCount', { count: s.products })}
                  value={s.rating_avg != null ? `★ ${Number(s.rating_avg).toFixed(1)}` : null}
                  onPress={() => router.push({ pathname: '/(master)/shop/supplier/[id]', params: { id: s.id } })} />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {h.new_arrivals.length === 0 ? (
        <Card>
          <Text variant="bodyStrong">{t('shop.emptyCatalogTitle')}</Text>
          <Text variant="footnote" tone="secondary">{t('shop.emptyCatalogBody')}</Text>
        </Card>
      ) : null}

      <Card padded={false}>
        <ListRow icon="storefront-outline" title={t('supplier.sellOnNailflow')} subtitle={t('supplier.sellHint')} onPress={() => router.push('/(master)/shop/sell')} />
        {ctx.data?.is_platform_admin ? (
          <>
            <Divider />
            <ListRow icon="shield-checkmark-outline" title={t('shopAdmin.title')} onPress={() => router.push('/(master)/shop/admin')} />
          </>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44 },
  bleed: { marginHorizontal: -20 },
  catRow: { gap: 10, paddingHorizontal: 20 },
  cat: { width: 96, padding: 10, gap: 6, alignItems: 'center', borderWidth: StyleSheet.hairlineWidth },
  catIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  catImage: { width: 44, height: 44 },
});
