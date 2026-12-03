import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, ErrorState, FilterChip, IconButton, LoadingState, Screen, SearchField, Text } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useShopSearch } from '../api';
import { FilterSheet } from '../components/FilterSheet';
import { useDebounced } from '../hooks';
import { ProductGrid } from '../components/ProductGrid';
import type { SearchFilters, SearchSort } from '../types';

const SORTS: SearchSort[] = ['popular', 'relevance', 'price_asc', 'price_desc', 'new', 'rating'];

/** Catalog search & category listing: everything is filtered, sorted and paginated on the server. */
export function ShopSearchScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ categoryId?: string; title?: string; supplierId?: string; sort?: SearchSort; q?: string }>();
  const [text, setText] = useState(params.q ?? '');
  const query = useDebounced(text);
  const [sort, setSort] = useState<SearchSort | undefined>(params.sort);
  const [extra, setExtra] = useState<Omit<SearchFilters, 'query' | 'categoryId' | 'supplierId' | 'sort'>>({});
  const [sheet, setSheet] = useState(false);
  const filters = useMemo<SearchFilters>(
    () => ({ query, categoryId: params.categoryId ?? null, supplierId: params.supplierId ?? null, sort, ...extra }),
    [query, params.categoryId, params.supplierId, sort, extra],
  );
  const q = useShopSearch(filters);
  const pages = q.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const first = pages[0];
  const activeFilters = (extra.brands?.length ?? 0) + (extra.priceMin != null ? 1 : 0) + (extra.priceMax != null ? 1 : 0)
    + (extra.minRating ? 1 : 0) + (extra.maxDays ? 1 : 0) + (extra.inStock ? 1 : 0);
  const sorts = SORTS.filter((s) => s !== 'relevance' || query.trim());

  return (
    <Screen refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title2" accessibilityRole="header" numberOfLines={1} style={styles.flex}>{params.title ?? t('shop.search')}</Text>
        <IconButton icon="options-outline" label={t('shop.filters')} badge={activeFilters} onPress={() => setSheet(true)} />
      </View>
      <SearchField value={text} onChangeText={setText} placeholder={t('shop.searchPlaceholder')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.chips}>
        {sorts.map((s) => (
          <FilterChip key={s} label={t(`shop.sort.${s}`)} selected={(sort ?? (query.trim() ? 'relevance' : 'popular')) === s} onPress={() => setSort(s)} />
        ))}
      </ScrollView>
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        : items.length === 0 ? <EmptyState icon="search-outline" title={t('shop.noResultsTitle')} body={t('shop.noResultsBody')} />
        : (
          <>
            <Text variant="footnote" tone="secondary">{t('shop.resultsCount', { count: first?.total ?? 0 })}</Text>
            <ProductGrid items={items} />
            {q.hasNextPage ? <Button title={t('shop.loadMore')} variant="secondary" loading={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} /> : null}
          </>
        )}
      <FilterSheet visible={sheet} onClose={() => setSheet(false)} value={extra} onApply={setExtra} facets={first?.facets} currency={items[0]?.currency ?? 'PLN'} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  bleed: { marginHorizontal: -20 },
  chips: { gap: 8, paddingHorizontal: 20 },
});
