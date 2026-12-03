import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, ErrorState, LoadingState, Screen, SectionHeader, Select, StatusBadge, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useArchiveProduct, useCategories, useProductEditor, useSaveProduct, useSubmitProduct, useSupplierOverview } from '../api';
import { DocumentsSection, ImagesSection, VariantsSection } from '../components/EditorSections';
import { ScreenHeader } from '../components/ScreenHeader';
import { ATTRIBUTE_FIELDS, PRODUCT_STATUS_TONE } from '../constants';
import { canDo, useSupplierId } from '../hooks';
import type { DocumentKind } from '../types';

type Content = { title: string; brand: string; category_id: string; description: string; usage_instructions: string; composition: string; safety_info: string; return_policy: string };
const EMPTY: Content = { title: '', brand: '', category_id: '', description: '', usage_instructions: '', composition: '', safety_info: '', return_policy: '' };

/** Product editor: content, category attributes, photos, variants (price/stock), documents, submission. */
export function ProductEditorScreen() {
  const supplierId = useSupplierId();
  const { productId: raw } = useLocalSearchParams<{ productId: string }>();
  const productId = raw && raw !== 'new' ? raw : undefined;
  const { t, i18n } = useTranslation();
  const toast = useToast((s) => s.show);
  const overview = useSupplierOverview(supplierId);
  const cats = useCategories();
  const q = useProductEditor(productId);
  const save = useSaveProduct();
  const submit = useSubmitProduct();
  const archive = useArchiveProduct();
  const [c, setC] = useState<Content>(EMPTY);
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');

  useEffect(() => {
    const p = q.data?.product;
    if (!p) return;
    setC({ title: p.title, brand: p.brand ?? '', category_id: p.category_id ?? '', description: p.description ?? '', usage_instructions: p.usage_instructions ?? '',
      composition: p.composition ?? '', safety_info: p.safety_info ?? '', return_policy: p.return_policy ?? '' });
    setAttrs((p.attributes ?? {}) as Record<string, string>);
  }, [q.data?.product]);

  const category = useMemo(() => cats.data?.find((x) => x.id === c.category_id), [cats.data, c.category_id]);
  const catName = (names: unknown) => { const n = names as Record<string, string>; return n[i18n.language] ?? n.en ?? ''; };

  if ((productId && q.isPending) || cats.isPending || overview.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  const err = q.error ?? cats.error ?? overview.error;
  if (err) return <Screen scroll={false}><ErrorState message={errorMessage(err, t)} onRetry={() => { void q.refetch(); void cats.refetch(); void overview.refetch(); }} /></Screen>;

  const p = q.data?.product;
  const status = p?.status ?? 'draft';
  const editable = canDo(overview.data?.supplier.role, 'catalog') && status !== 'blocked' && status !== 'archived';
  const set = (k: keyof Content) => (v: string) => setC((x) => ({ ...x, [k]: v }));
  const fields = category ? ATTRIBUTE_FIELDS[category.slug] ?? [] : [];

  const saveContent = (after?: (id: string) => void) => {
    const e: Record<string, string> = {};
    if (c.title.trim().length < 3) e.title = t('validation.required');
    if (!c.category_id) e.category_id = t('validation.required');
    setErrors(e);
    if (Object.keys(e).length) return;
    const attributes = Object.fromEntries(Object.entries(attrs).filter(([k, v]) => fields.includes(k) && v.trim()).map(([k, v]) => [k, v.trim()]));
    const values = {
      supplier_id: supplierId, title: c.title.trim(), brand: c.brand.trim() || null, category_id: c.category_id, description: c.description.trim() || null,
      usage_instructions: c.usage_instructions.trim() || null, composition: c.composition.trim() || null, safety_info: c.safety_info.trim() || null,
      return_policy: c.return_policy.trim() || null, attributes,
    };
    const doSave = () => save.mutate({ id: productId, values }, {
      onSuccess: (row) => {
        toast(t('common.saved'));
        if (!productId) router.replace({ pathname: '/(master)/shop/sell/[supplierId]/product/[productId]', params: { supplierId, productId: row.id } });
        after?.(row.id);
      },
      onError: onErr,
    });
    if (status === 'approved') {
      Alert.alert(t('supplier.reReviewTitle'), t('supplier.reReviewBody'), [{ text: t('common.cancel'), style: 'cancel' }, { text: t('common.save'), onPress: doSave }]);
    } else doSave();
  };

  const sendToReview = () => saveContent((id) => submit.mutate(id, { onSuccess: () => toast(t('supplier.productSubmitted')), onError: onErr }));

  return (
    <Screen footer={editable ? (
      <View style={styles.footer}>
        <Button title={t('common.save')} variant="secondary" style={styles.flex} onPress={() => saveContent()} loading={save.isPending && !submit.isPending} />
        {productId && (status === 'draft' || status === 'rejected') ? (
          <Button title={t('supplier.submitForReview')} style={styles.flex} onPress={sendToReview} loading={submit.isPending} />
        ) : null}
      </View>
    ) : undefined}>
      <ScreenHeader title={productId ? t('supplier.editProduct') : t('supplier.addProduct')} />
      {p ? (
        <View style={styles.badges}>
          <StatusBadge label={t(`productStatus.${status}`)} tone={PRODUCT_STATUS_TONE[status]} />
        </View>
      ) : null}
      {p?.rejection_reason && (status === 'rejected' || status === 'blocked') ? (
        <Card><Text variant="bodyStrong" tone="danger">{t('supplier.reason')}</Text><Text>{p.rejection_reason}</Text></Card>
      ) : null}
      {status === 'approved' ? <Text variant="footnote" tone="secondary">{t('supplier.approvedEditHint')}</Text> : null}

      <TextField label={t('supplier.productTitle')} value={c.title} onChangeText={set('title')} maxLength={160} error={errors.title} editable={editable} />
      <TextField label={t('shop.brand')} value={c.brand} onChangeText={set('brand')} maxLength={80} editable={editable} />
      <Select<string> label={t('supplier.category')} value={c.category_id || undefined} onChange={set('category_id')} error={errors.category_id}
        options={(cats.data ?? []).map((x) => ({ value: x.id, label: catName(x.names) }))} />
      {fields.map((k) => (
        <TextField key={k} label={`${t(`attribute.${k}`)} (${t('common.optional')})`} value={attrs[k] ?? ''} editable={editable}
          onChangeText={(v) => setAttrs((a) => ({ ...a, [k]: v }))} maxLength={60} />
      ))}
      <TextField label={t('shop.description')} value={c.description} onChangeText={set('description')} multiline maxLength={8000} editable={editable} hint={t('supplier.descriptionHint')} />
      <TextField label={`${t('shop.usage')} (${t('common.optional')})`} value={c.usage_instructions} onChangeText={set('usage_instructions')} multiline maxLength={5000} editable={editable} />
      <TextField label={`${t('shop.composition')} (${t('common.optional')})`} value={c.composition} onChangeText={set('composition')} multiline maxLength={5000} editable={editable} />
      <TextField label={`${t('shop.safety')} (${t('common.optional')})`} value={c.safety_info} onChangeText={set('safety_info')} multiline maxLength={5000} editable={editable} />
      <TextField label={`${t('supplier.productReturnPolicy')} (${t('common.optional')})`} value={c.return_policy} onChangeText={set('return_policy')} multiline maxLength={3000} editable={editable} hint={t('supplier.productReturnHint')} />

      {productId && q.data ? (
        <>
          <ImagesSection supplierId={supplierId} productId={productId} editable={editable} images={q.data.images} />
          <VariantsSection supplierId={supplierId} productId={productId} editable={editable} variants={q.data.variants} currency={p?.currency ?? 'PLN'} />
          <DocumentsSection supplierId={supplierId} productId={productId} editable={editable} documents={q.data.documents}
            required={(category?.required_documents ?? []) as DocumentKind[]} />
          <SectionHeader title={t('supplier.more')} />
          <Button title={t('supplier.preview')} variant="secondary" icon="eye-outline" onPress={() => router.push({ pathname: '/(master)/shop/product/[id]', params: { id: productId } })} />
          {canDo(overview.data?.supplier.role, 'catalog') && status !== 'blocked' ? (
            <Button title={status === 'archived' ? t('supplier.unarchive') : t('supplier.archive')} variant="ghost" loading={archive.isPending}
              onPress={() => archive.mutate({ productId, archived: status !== 'archived' }, { onError: onErr })} />
          ) : null}
        </>
      ) : (
        <Text variant="footnote" tone="secondary">{t('supplier.saveFirstHint')}</Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ footer: { flexDirection: 'row', gap: 12 }, flex: { flex: 1 }, badges: { flexDirection: 'row' } });
