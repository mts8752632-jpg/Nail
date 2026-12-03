import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useFavorites } from '../api';
import { ProductGrid } from '../components/ProductGrid';
import { ScreenHeader } from '../components/ScreenHeader';

/** Saved products (only those still published are returned by the server). */
export function FavoritesScreen() {
  const { t } = useTranslation();
  const q = useFavorites();
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={t('shop.favorites')} />
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        : q.data.length === 0 ? <EmptyState icon="heart-outline" title={t('shop.favoritesEmptyTitle')} body={t('shop.favoritesEmptyBody')} />
        : <ProductGrid items={q.data} />}
    </Screen>
  );
}
