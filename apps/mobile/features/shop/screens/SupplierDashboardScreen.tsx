import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Checkbox, Divider, ErrorState, Icon, ListRow, LoadingState, Screen, SectionHeader, StatCard, StatusBadge, Text, useToast } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { env } from '@/lib/env';
import { errorMessage } from '@/lib/errors';
import { useSubmitSupplier, useSupplierOverview } from '../api';
import { CommerceNotice } from '../components/CommerceNotice';
import { ScreenHeader } from '../components/ScreenHeader';
import { SUPPLIER_STATUS_TONE, SUPPLIER_TERMS_VERSION } from '../constants';
import { canDo, useSupplierId } from '../hooks';

type Section = 'profile' | 'shipping' | 'documents' | 'products' | 'members';
const go = (supplierId: string, section: Section) => router.push({ pathname: `/(master)/shop/sell/[supplierId]/${section}`, params: { supplierId } });

/** Supplier dashboard (SHOP spec §11): status, onboarding checklist, catalog counters, low stock, sections. */
export function SupplierDashboardScreen() {
  const supplierId = useSupplierId();
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const toast = useToast((s) => s.show);
  const q = useSupplierOverview(supplierId);
  const submit = useSubmitSupplier();
  const [accepted, setAccepted] = useState(false);
  const [termsError, setTermsError] = useState<string>();
  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const o = q.data;
  const s = o.supplier;
  const settings = canDo(s.role, 'settings');
  const checklist: { key: keyof typeof o.checklist; section: Section }[] = [
    { key: 'legal', section: 'profile' }, { key: 'contacts', section: 'profile' }, { key: 'returns', section: 'profile' },
    { key: 'shipping', section: 'shipping' }, { key: 'documents', section: 'documents' },
  ];
  const ready = Object.values(o.checklist).every(Boolean);
  const canSubmit = settings && (s.status === 'draft' || s.status === 'rejected');

  const send = () => {
    if (!accepted) { setTermsError(t('supplier.acceptTermsRequired')); return; }
    submit.mutate({ supplierId, termsVersion: SUPPLIER_TERMS_VERSION }, {
      onSuccess: () => toast(t('supplier.submitted')),
      onError: (e) => toast(errorMessage(e, t), 'error'),
    });
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={s.name} />
      <View style={styles.badges}>
        <StatusBadge label={t(`supplierStatus.${s.status}`)} tone={SUPPLIER_STATUS_TONE[s.status]} />
        <StatusBadge label={t(`supplierRole.${s.role}`)} tone="neutral" />
      </View>
      {s.rejection_reason && (s.status === 'rejected' || s.status === 'suspended') ? (
        <Card><Text variant="bodyStrong" tone="danger">{t('supplier.reason')}</Text><Text variant="body">{s.rejection_reason}</Text></Card>
      ) : null}
      {s.status === 'pending_review' ? <Card><Text variant="footnote" tone="secondary">{t('supplier.pendingBody')}</Text></Card> : null}

      {s.status === 'draft' || s.status === 'rejected' ? (
        <>
          <SectionHeader title={t('supplier.checklist')} />
          <Card padded={false}>
            {checklist.map((c, i) => (
              <View key={c.key}>
                {i > 0 ? <Divider /> : null}
                <View style={styles.checkRow}>
                  <Icon name={o.checklist[c.key] ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={o.checklist[c.key] ? colors.success : colors.textTertiary} />
                  <View style={styles.flex}><ListRow title={t(`supplier.check.${c.key}`)} onPress={() => go(supplierId, c.section)} /></View>
                </View>
              </View>
            ))}
          </Card>
          {canSubmit ? (
            <>
              <Checkbox checked={accepted} onChange={(v) => { setAccepted(v); setTermsError(undefined); }} label={t('supplier.acceptTerms')} error={termsError} />
              <Text variant="footnote" tone="accent" accessibilityRole="link" onPress={() => void Linking.openURL(`${env.appUrl}/${i18n.language}/supplier-terms`)}>
                {t('supplier.termsLink')}
              </Text>
              <Button title={t('supplier.submitForReview')} onPress={send} disabled={!ready} loading={submit.isPending} />
              {!ready ? <Text variant="footnote" tone="secondary">{t('supplier.completeChecklist')}</Text> : null}
            </>
          ) : null}
        </>
      ) : null}

      {!o.commerce_enabled ? <CommerceNotice /> : null}

      <View style={styles.grid}>
        <StatCard label={t('supplier.published')} value={String(o.products.approved)} />
        <StatCard label={t('supplier.inReview')} value={String(o.products.pending_review)} />
      </View>
      <View style={styles.grid}>
        <StatCard label={t('supplier.drafts')} value={String(o.products.draft)} />
        <StatCard label={t('supplier.needsFix')} value={String(o.products.rejected)} />
      </View>
      <Text variant="footnote" tone="secondary">{t('supplier.commission', { percent: (o.commission_bps / 100).toLocaleString(i18n.language) })}</Text>

      {o.low_stock.length > 0 ? (
        <>
          <SectionHeader title={t('supplier.lowStock')} />
          <Card padded={false}>
            {o.low_stock.slice(0, 10).map((l, i) => (
              <View key={l.variant_id}>
                {i > 0 ? <Divider /> : null}
                <ListRow title={l.title} subtitle={[l.variant, l.sku].filter(Boolean).join(' · ')} value={String(l.available)}
                  onPress={() => router.push({ pathname: '/(master)/shop/sell/[supplierId]/product/[productId]', params: { supplierId, productId: l.product_id } })} />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionHeader title={t('supplier.manage')} />
      <Card padded={false}>
        <ListRow icon="cube-outline" title={t('supplier.products')} value={String(o.products.total)} onPress={() => go(supplierId, 'products')} />
        {settings ? (
          <>
            <Divider />
            <ListRow icon="business-outline" title={t('supplier.profile')} onPress={() => go(supplierId, 'profile')} />
            <Divider />
            <ListRow icon="car-outline" title={t('supplier.shipping')} onPress={() => go(supplierId, 'shipping')} />
            <Divider />
            <ListRow icon="document-attach-outline" title={t('supplier.documents')} onPress={() => go(supplierId, 'documents')} />
          </>
        ) : null}
        <Divider />
        <ListRow icon="people-outline" title={t('supplier.members')} onPress={() => go(supplierId, 'members')} />
        {s.status === 'approved' ? (
          <>
            <Divider />
            <ListRow icon="eye-outline" title={t('supplier.viewAsBuyer')} onPress={() => router.push({ pathname: '/(master)/shop/supplier/[id]', params: { id: supplierId } })} />
          </>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', gap: 6 },
  grid: { flexDirection: 'row', gap: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16 },
  flex: { flex: 1 },
});
