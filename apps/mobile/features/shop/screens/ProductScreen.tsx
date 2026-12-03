import { formatMoney } from '@nailflow/shared';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, ChipGroup, Divider, ErrorState, IconButton, ListRow, LoadingState, Screen, StatusBadge, Text, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useAuthStore } from '@/store/auth';
import { useProduct, useSignedDocumentUrl, useToggleFavorite, useToggleStockAlert } from '../api';
import { CommerceNotice } from '../components/CommerceNotice';
import { ImageGallery } from '../components/ImageGallery';

function Section({ title, body }: { title: string; body: string | null }) {
  if (!body?.trim()) return null;
  return (
    <View style={styles.section}>
      <Text variant="title3" accessibilityRole="header">{title}</Text>
      <Text variant="body">{body}</Text>
    </View>
  );
}

/** Product page (SHOP spec §5): gallery, variants, price, availability, shipping, documents, seller. */
export function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const toast = useToast((s) => s.show);
  const userId = useAuthStore((s) => s.session?.user.id) ?? '';
  const q = useProduct(id);
  const fav = useToggleFavorite();
  const alert = useToggleStockAlert();
  const docUrl = useSignedDocumentUrl();
  const [variantId, setVariantId] = useState<string>();
  useEffect(() => {
    if (q.data && !q.data.variants.some((v) => v.id === variantId)) setVariantId((q.data.variants.find((v) => v.available) ?? q.data.variants[0])?.id);
  }, [q.data, variantId]);

  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const p = q.data;
  const v = p.variants.find((x) => x.id === variantId);
  const money = (minor: number, cur = p.currency) => formatMoney(minor, cur, i18n.language);
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');
  const attrs = Object.entries(p.attributes ?? {}).filter(([, val]) => String(val).trim());

  const openDocument = (path: string) => docUrl.mutate(path, { onSuccess: (url) => void WebBrowser.openBrowserAsync(url), onError: onErr });

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <View style={styles.flex} />
        {p.status === 'approved' ? (
          <IconButton icon={p.is_favorite ? 'heart' : 'heart-outline'} label={p.is_favorite ? t('shop.removeFavorite') : t('shop.addFavorite')}
            onPress={() => fav.mutate({ productId: p.id, userId, favorite: !p.is_favorite }, { onError: onErr })} />
        ) : null}
      </View>
      {p.status !== 'approved' ? <StatusBadge label={t(`productStatus.${p.status}`)} tone="warning" /> : null}
      <ImageGallery images={p.images} title={p.title} />
      <View style={styles.titleBox}>
        {p.brand ? <Text variant="subhead" tone="secondary">{p.brand}</Text> : null}
        <Text variant="title2" accessibilityRole="header">{p.title}</Text>
        {p.rating_count > 0 && p.rating_avg != null ? <Text variant="footnote" tone="secondary">{`★ ${Number(p.rating_avg).toFixed(1)} · ${t('shop.reviewsCount', { count: p.rating_count })}`}</Text> : null}
      </View>

      {v ? (
        <View style={styles.priceRow}>
          <Text variant="money">{money(v.price_minor, v.currency)}</Text>
          {v.compare_at_price_minor ? <Text variant="body" tone="tertiary" style={styles.strike}>{money(v.compare_at_price_minor, v.currency)}</Text> : null}
        </View>
      ) : null}

      {p.variants.length > 1 ? (
        <ChipGroup multiple={false} value={variantId ? [variantId] : []} onChange={(x) => x[0] && setVariantId(x[0])}
          options={p.variants.map((x) => ({ value: x.id, label: x.name ?? x.sku }))} />
      ) : null}

      {v ? (
        <Card>
          <View style={styles.row}>
            <StatusBadge label={v.available ? t('shop.inStock') : t('shop.outOfStock')} tone={v.available ? 'success' : 'neutral'} />
            {v.stock != null && v.available ? <Text variant="footnote" tone="secondary">{t('shop.unitsLeft', { count: v.stock })}</Text> : null}
            <Text variant="caption" tone="tertiary" style={styles.sku}>{`SKU ${v.sku}`}</Text>
          </View>
          {!v.available && p.status === 'approved' ? (
            <Button title={v.alert_subscribed ? t('shop.alertSubscribed') : t('shop.notifyWhenAvailable')} variant="secondary" size="md"
              icon={v.alert_subscribed ? 'notifications' : 'notifications-outline'} loading={alert.isPending}
              onPress={() => alert.mutate({ variantId: v.id, userId, subscribe: !v.alert_subscribed }, {
                onSuccess: () => toast(v.alert_subscribed ? t('shop.alertRemoved') : t('shop.alertAdded')), onError: onErr })} />
          ) : null}
        </Card>
      ) : null}

      {!p.commerce_enabled ? <CommerceNotice /> : null}

      <Card padded={false}>
        <ListRow icon="storefront-outline" title={p.supplier.name}
          subtitle={`${t('shop.seller')}${p.supplier.verified ? ` · ${t('shop.verifiedSupplier')}` : ''}`}
          value={p.supplier.rating_avg != null ? `★ ${Number(p.supplier.rating_avg).toFixed(1)}` : null}
          onPress={() => router.push({ pathname: '/(master)/shop/supplier/[id]', params: { id: p.supplier.id } })} />
      </Card>
      <Text variant="caption" tone="tertiary">{t('shop.intermediaryNotice', { supplier: p.supplier.name })}</Text>

      {p.shipping.length > 0 ? (
        <View style={styles.section}>
          <Text variant="title3" accessibilityRole="header">{t('shop.delivery')}</Text>
          <Card padded={false}>
            {p.shipping.map((s, i) => (
              <View key={s.id}>
                {i > 0 ? <Divider /> : null}
                <ListRow icon="cube-outline" title={s.name}
                  subtitle={[t('shop.deliveryDays', { min: s.min_days, max: s.max_days }), s.free_from_minor ? t('shop.freeFrom', { amount: money(s.free_from_minor, s.currency) }) : null].filter(Boolean).join(' · ')}
                  value={s.price_minor === 0 ? t('shop.free') : money(s.price_minor, s.currency)} />
              </View>
            ))}
          </Card>
          <Text variant="footnote" tone="secondary">{t('shop.shipsFrom', { country: p.supplier.ships_from_country })}</Text>
        </View>
      ) : null}

      <Section title={t('shop.description')} body={p.description} />
      {attrs.length > 0 ? (
        <View style={styles.section}>
          <Text variant="title3" accessibilityRole="header">{t('shop.specifications')}</Text>
          <Card padded={false}>
            {attrs.map(([k, val], i) => (
              <View key={k}>{i > 0 ? <Divider /> : null}<ListRow title={k.replace(/_/g, ' ')} value={String(val)} /></View>
            ))}
          </Card>
        </View>
      ) : null}
      <Section title={t('shop.usage')} body={p.usage_instructions} />
      <Section title={t('shop.composition')} body={p.composition} />
      <Section title={t('shop.safety')} body={p.safety_info} />
      {p.documents.length > 0 ? (
        <View style={styles.section}>
          <Text variant="title3" accessibilityRole="header">{t('shop.documents')}</Text>
          <Card padded={false}>
            {p.documents.map((d, i) => (
              <View key={d.id}>
                {i > 0 ? <Divider /> : null}
                <ListRow icon="document-text-outline" title={t(`documentKind.${d.kind}`)} subtitle={d.file_name} onPress={() => openDocument(d.path)} />
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      <Section title={t('shop.returns')} body={p.return_policy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  titleBox: { gap: 4 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  strike: { textDecorationLine: 'line-through' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  sku: { marginLeft: 'auto' },
  section: { gap: 8 },
});
