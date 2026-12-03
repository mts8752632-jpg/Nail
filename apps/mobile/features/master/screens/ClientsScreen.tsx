import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState, ErrorState, FilterChip, IconButton, LoadingState, SearchField, Select, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { useClients } from '../api';
import { ClientRow } from '../components/ClientRow';
import { SEGMENTS, useFormat } from '../format';
import type { Segment } from '../types';
import { useBusiness } from '../useBusiness';

type Sort = 'name' | 'last_visit' | 'visits' | 'spent' | 'created';

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}

/** Client List (spec §8.1): search by name/phone/Instagram, sort, segments, quick add. */
export function ClientsScreen() {
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState<Segment | null>(null);
  const [sort, setSort] = useState<Sort>('name');
  const debounced = useDebounced(query.trim());
  const q = useClients(m.business_id, debounced, segment, sort);
  const counts = q.data?.segment_counts;

  return (
    <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: colors.background }]}>
      <View style={styles.top}>
        <View style={styles.header}>
          <Text variant="title1" accessibilityRole="header" style={styles.flex}>{t('tabs.clients')}</Text>
          <IconButton icon="person-add" label={t('clients.newClient')} disabled={!m.has_access} onPress={() => router.push('/(master)/client/new')} />
        </View>
        <SearchField value={query} onChangeText={setQuery} placeholder={t('clients.searchPlaceholder')} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <FilterChip label={t('segments.all')} count={counts?.all} selected={segment === null} onPress={() => setSegment(null)} />
          {SEGMENTS.map((s) => (
            <FilterChip key={s} label={t(`segments.${s}`)} count={counts?.[s]} selected={segment === s} onPress={() => setSegment(segment === s ? null : s)} />
          ))}
        </ScrollView>
        <Select<Sort> label={t('clients.sort')} value={sort} onChange={setSort} options={(['name', 'last_visit', 'visits', 'spent', 'created'] as Sort[]).map((s) => ({ value: s, label: t(`clients.sortBy.${s}`) }))} />
        {segment ? <Text variant="footnote" tone="secondary">{t(`segments.hint.${segment}`)}</Text> : null}
      </View>
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : (
        <FlatList
          data={q.data.items}
          keyExtractor={(c) => c.id}
          contentContainerStyle={styles.list}
          refreshing={q.isRefetching}
          onRefresh={() => void q.refetch()}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <ClientRow c={item} timezone={m.timezone} currency={m.currency} onPress={() => router.push(`/(master)/client/${item.id}`)} />}
          ListEmptyComponent={debounced || segment
            ? <EmptyState icon="search-outline" title={t('clients.nothingFound')} />
            : <EmptyState icon="people-outline" title={t('clients.emptyTitle')} body={t('clients.emptyBody')} actionLabel={m.has_access ? t('clients.newClient') : undefined} onAction={() => router.push('/(master)/client/new')} />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { paddingHorizontal: 20, paddingTop: 12, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center' },
  chips: { gap: 8, paddingRight: 20 },
  list: { padding: 20, gap: 10, flexGrow: 1 },
});
