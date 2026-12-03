import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, EmptyState, ErrorState, IconButton, ListRow, LoadingState, Screen, SegmentedControl, StatusBadge, Text, useToast } from '@/components/ui';
import { useMyContext } from '@/features/auth/api';
import { errorMessage } from '@/lib/errors';
import { useAdminQueue, useModerateProduct, useReviewDocument, useReviewSupplier, useSignedDocumentUrl } from '../api';
import { ReasonSheet } from '../components/ReasonSheet';
import { ScreenHeader } from '../components/ScreenHeader';
import type { Address } from '../types';

type Pending = { kind: 'supplier'; id: string; action: 'reject' } | { kind: 'product'; id: string; action: 'reject' | 'block' } | { kind: 'document'; id: string; action: 'rejected' };
const fmtAddress = (a: Address | null) => (a ? [a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ') : '—');

/** Marketplace moderation for platform admins (until the web admin panel, stage 10). */
export function ShopAdminScreen() {
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const ctx = useMyContext();
  const isAdmin = !!ctx.data?.is_platform_admin;
  const q = useAdminQueue(isAdmin);
  const reviewSupplier = useReviewSupplier();
  const moderate = useModerateProduct();
  const reviewDoc = useReviewDocument();
  const openDoc = useSignedDocumentUrl();
  const [tab, setTab] = useState<'suppliers' | 'products'>('suppliers');
  const [pending, setPending] = useState<Pending | null>(null);
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');
  const done = () => { setPending(null); toast(t('common.saved')); };

  if (!isAdmin) return <Screen><ScreenHeader title={t('shopAdmin.title')} /><EmptyState icon="lock-closed-outline" title={t('errors.NF_FORBIDDEN')} /></Screen>;

  const submitReason = (reason: string) => {
    if (!pending) return;
    if (pending.kind === 'supplier') reviewSupplier.mutate({ supplierId: pending.id, action: 'reject', reason }, { onSuccess: done, onError: onErr });
    else if (pending.kind === 'product') moderate.mutate({ productId: pending.id, action: pending.action, reason }, { onSuccess: done, onError: onErr });
    else reviewDoc.mutate({ documentId: pending.id, status: 'rejected', note: reason }, { onSuccess: done, onError: onErr });
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={t('shopAdmin.title')} />
      <SegmentedControl value={tab} onChange={setTab} options={[
        { value: 'suppliers', label: `${t('shopAdmin.suppliers')}${q.data ? ` · ${q.data.suppliers.length}` : ''}` },
        { value: 'products', label: `${t('shopAdmin.products')}${q.data ? ` · ${q.data.products.length}` : ''}` },
      ]} />
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        : tab === 'suppliers' ? (
          q.data.suppliers.length === 0 ? <EmptyState icon="checkmark-done-outline" title={t('shopAdmin.queueEmpty')} /> : q.data.suppliers.map((s) => (
            <Card key={s.id}>
              <Text variant="title3">{s.name}</Text>
              <Text variant="footnote" tone="secondary">{[s.legal_name, `NIP ${s.tax_id ?? '—'}`, s.vat_id, s.registry_id].filter(Boolean).join(' · ')}</Text>
              <Text variant="footnote" tone="secondary">{fmtAddress(s.address)}</Text>
              <Text variant="footnote" tone="secondary">{[s.email, s.phone].filter(Boolean).join(' · ')}</Text>
              {s.documents.map((d) => (
                <View key={d.id}>
                  <Divider />
                  <View style={styles.docRow}>
                    <View style={styles.flex}>
                      <ListRow icon="document-text-outline" title={t(`documentKind.${d.kind}`)} subtitle={d.file_name}
                        onPress={() => openDoc.mutate(d.path, { onSuccess: (url) => void WebBrowser.openBrowserAsync(url), onError: onErr })} />
                    </View>
                    {d.status === 'pending' ? (
                      <>
                        <IconButton icon="checkmark-circle-outline" label={t('shopAdmin.accept')} onPress={() => reviewDoc.mutate({ documentId: d.id, status: 'accepted' }, { onError: onErr })} />
                        <IconButton icon="close-circle-outline" label={t('shopAdmin.reject')} onPress={() => setPending({ kind: 'document', id: d.id, action: 'rejected' })} />
                      </>
                    ) : <StatusBadge label={t(`documentStatus.${d.status}`)} tone={d.status === 'accepted' ? 'success' : 'danger'} />}
                  </View>
                </View>
              ))}
              <View style={styles.actions}>
                <Button title={t('shopAdmin.reject')} variant="secondary" size="md" style={styles.flex} onPress={() => setPending({ kind: 'supplier', id: s.id, action: 'reject' })} />
                <Button title={t('shopAdmin.approve')} size="md" style={styles.flex} loading={reviewSupplier.isPending}
                  onPress={() => reviewSupplier.mutate({ supplierId: s.id, action: 'approve' }, { onSuccess: done, onError: onErr })} />
              </View>
            </Card>
          ))
        ) : (
          q.data.products.length === 0 ? <EmptyState icon="checkmark-done-outline" title={t('shopAdmin.queueEmpty')} /> : q.data.products.map((p) => (
            <Card key={p.id}>
              <ListRow title={p.title} subtitle={`${p.supplier.name}${p.brand ? ` · ${p.brand}` : ''}`}
                onPress={() => router.push({ pathname: '/(master)/shop/product/[id]', params: { id: p.id } })} />
              {p.supplier_status !== 'approved' ? <Text variant="footnote" tone="warning">{t('shopAdmin.supplierNotApproved')}</Text> : null}
              <View style={styles.actions}>
                <Button title={t('shopAdmin.reject')} variant="secondary" size="md" style={styles.flex} onPress={() => setPending({ kind: 'product', id: p.id, action: 'reject' })} />
                <Button title={t('shopAdmin.approve')} size="md" style={styles.flex} disabled={p.supplier_status !== 'approved'} loading={moderate.isPending}
                  onPress={() => moderate.mutate({ productId: p.id, action: 'approve' }, { onSuccess: done, onError: onErr })} />
              </View>
              <Button title={t('shopAdmin.block')} variant="ghost" size="md" onPress={() => setPending({ kind: 'product', id: p.id, action: 'block' })} />
            </Card>
          ))
        )}
      <ReasonSheet visible={!!pending} onClose={() => setPending(null)} onSubmit={submitReason}
        title={pending?.kind === 'product' && pending.action === 'block' ? t('shopAdmin.block') : t('shopAdmin.reject')}
        loading={reviewSupplier.isPending || moderate.isPending || reviewDoc.isPending} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 12 },
  docRow: { flexDirection: 'row', alignItems: 'center' },
});
