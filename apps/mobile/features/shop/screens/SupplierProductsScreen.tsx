import { formatMoney } from '@nailflow/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Card, EmptyState, ErrorState, FilterChip, Icon, IconButton, LoadingState, Screen, SearchField, StatusBadge, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { shopMediaUrl, useSupplierOverview, useSupplierProducts } from '../api';
import { ScreenHeader } from '../components/ScreenHeader';
import { PRODUCT_STATUS_TONE } from '../constants';
import { canDo, useDebounced, useSupplierId } from '../hooks';
import type { ProductStatus } from '../types';

const STATUSES: ProductStatus[] = ['approved', 'pending_review', 'draft', 'rejected', 'blocked', 'archived'];

/** Supplier catalog: all own products with status, price, stock; search by title or SKU. */
export function SupplierProductsScreen() {
  const supplierId = useSupplierId();
  const { t, i18n } = useTranslation();
  const { colors, radius } = useTheme();
  const [status, setStatus] = useState<ProductStatus | null>(null);
  const [text, setText] = useState('');
  const query = useDebounced(text);
  const overview = useSupplierOverview(supplierId);
  const q = useSupplierProducts(supplierId, status, query);
  const canEdit = canDo(overview.data?.supplier.role, 'catalog');
  const open = (productId: string) => router.push({ pathname: '/(master)/shop/sell/[supplierId]/product/[productId]', params: { supplierId, productId } });

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={t('supplier.products')} actions={canEdit ? <IconButton icon="add-circle" label={t('supplier.addProduct')} onPress={() => open('new')} /> : null} />
      <SearchField value={text} onChangeText={setText} placeholder={t('supplier.searchProducts')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.chips}>
        <FilterChip label={t('common.all')} selected={status === null} onPress={() => setStatus(null)} />
        {STATUSES.map((s) => <FilterChip key={s} label={t(`productStatus.${s}`)} selected={status === s} onPress={() => setStatus(s)} />)}
      </ScrollView>
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        : q.data.length === 0 ? (
          <EmptyState icon="cube-outline" title={t('supplier.noProductsTitle')} body={t('supplier.noProductsBody')}
            actionLabel={canEdit ? t('supplier.addProduct') : undefined} onAction={() => open('new')} />
        ) : q.data.map((p) => {
          const url = shopMediaUrl(p.image);
          return (
            <Card key={p.id} onPress={() => open(p.id)} accessibilityLabel={p.title}>
              <View style={styles.row}>
                <View style={[styles.thumb, { backgroundColor: colors.surfaceMuted, borderRadius: radius.md }]}>
                  {url ? <Image source={{ uri: url }} style={styles.thumbImg} /> : <Icon name="image-outline" size={20} color={colors.textTertiary} />}
                </View>
                <View style={styles.flex}>
                  <Text variant="bodyStrong" numberOfLines={2}>{p.title}</Text>
                  <Text variant="footnote" tone="secondary">
                    {[p.price_minor != null ? formatMoney(Number(p.price_minor), p.currency, i18n.language) : null, t('supplier.variantsCount', { count: p.variants }), t('supplier.stockCount', { count: Number(p.stock) })].filter(Boolean).join(' · ')}
                  </Text>
                  <View style={styles.badges}><StatusBadge label={t(`productStatus.${p.status}`)} tone={PRODUCT_STATUS_TONE[p.status]} /></View>
                  {p.rejection_reason && (p.status === 'rejected' || p.status === 'blocked') ? <Text variant="footnote" tone="danger">{p.rejection_reason}</Text> : null}
                </View>
              </View>
            </Card>
          );
        })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -20 },
  chips: { gap: 8, paddingHorizontal: 20 },
  row: { flexDirection: 'row', gap: 12 },
  thumb: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbImg: { width: 64, height: 64 },
  flex: { flex: 1, gap: 2 },
  badges: { flexDirection: 'row', marginTop: 4 },
});
