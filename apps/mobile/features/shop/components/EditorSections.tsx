import { formatMoney } from '@nailflow/shared';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, Icon, IconButton, ListRow, SectionHeader, Select, Text, useToast } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import type { Tables } from '@/types/database';
import {
  shopMediaUrl, useDeleteProductDocument, useDeleteProductImage, useDeleteVariant, useSaveVariant, useUploadProductDocument, useUploadProductImage,
} from '../api';
import { DOCUMENT_KINDS, type DocumentKind } from '../types';
import { VariantSheet } from './VariantSheet';

type Common = { supplierId: string; productId: string; editable: boolean };

export function VariantsSection({ productId, editable, variants, currency }: Common & { variants: Tables<'shop_product_variants'>[]; currency: string }) {
  const { t, i18n } = useTranslation();
  const toast = useToast((s) => s.show);
  const save = useSaveVariant();
  const del = useDeleteVariant();
  const [editing, setEditing] = useState<Tables<'shop_product_variants'> | null>(null);
  const [open, setOpen] = useState(false);
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');
  return (
    <>
      <SectionHeader title={t('supplier.variants')} action={editable ? t('supplier.addVariant') : undefined} onAction={() => { setEditing(null); setOpen(true); }} />
      {variants.length === 0 ? <Text variant="footnote" tone="secondary">{t('supplier.noVariants')}</Text> : (
        <Card padded={false}>
          {variants.map((v, i) => (
            <View key={v.id}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.line}>
                <View style={styles.flex}>
                  <ListRow title={v.name || v.sku} subtitle={`SKU ${v.sku} · ${t('supplier.stockCount', { count: v.stock - v.reserved })}${v.is_active ? '' : ` · ${t('supplier.inactive')}`}`}
                    value={formatMoney(Number(v.price_minor), v.currency, i18n.language)} onPress={editable ? () => { setEditing(v); setOpen(true); } : undefined} />
                </View>
                {editable ? (
                  <IconButton icon="trash-outline" label={t('common.delete')} onPress={() => Alert.alert(t('supplier.deleteVariant'), v.sku, [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('common.delete'), style: 'destructive', onPress: () => del.mutate(v.id, { onError: onErr }) },
                  ])} />
                ) : null}
              </View>
            </View>
          ))}
        </Card>
      )}
      <VariantSheet productId={productId} variant={editing} visible={open} onClose={() => setOpen(false)} currency={currency} saving={save.isPending}
        onSave={(values) => save.mutate({ id: editing?.id, values }, { onSuccess: () => setOpen(false), onError: onErr })} />
    </>
  );
}

export function ImagesSection({ supplierId, productId, editable, images }: Common & { images: Tables<'shop_product_images'>[] }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const toast = useToast((s) => s.show);
  const upload = useUploadProductImage();
  const del = useDeleteProductImage();
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');
  const pick = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { toast(t('photos.noPermission'), 'error'); return; }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsMultipleSelection: true, selectionLimit: 8 });
    if (res.canceled) return;
    let order = images.length;
    for (const a of res.assets) {
      await upload.mutateAsync({ supplierId, productId, uri: a.uri, mimeType: a.mimeType ?? 'image/jpeg', sortOrder: order++ }).catch(onErr);
    }
  };
  return (
    <>
      <SectionHeader title={t('supplier.photos')} action={editable ? t('supplier.addPhotos') : undefined} onAction={() => void pick()} />
      {images.length === 0 ? <Text variant="footnote" tone="secondary">{t('supplier.noPhotos')}</Text> : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
          {images.map((img) => (
            <View key={img.id}>
              <Image source={{ uri: shopMediaUrl(img.storage_path) ?? undefined }} style={[styles.photo, { borderRadius: radius.md }]} />
              {editable ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('common.delete')} hitSlop={8}
                  style={[styles.remove, { backgroundColor: colors.overlay }]}
                  onPress={() => del.mutate({ id: img.id, path: img.storage_path }, { onError: onErr })}>
                  <Icon name="close" size={14} color="#FFFFFF" />
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}
      {upload.isPending ? <Text variant="footnote" tone="secondary">{t('common.loading')}</Text> : null}
    </>
  );
}

export function DocumentsSection({ supplierId, productId, editable, documents, required }: Common & { documents: Tables<'shop_product_documents'>[]; required: DocumentKind[] }) {
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const upload = useUploadProductDocument();
  const del = useDeleteProductDocument();
  const [kind, setKind] = useState<DocumentKind>(required[0] ?? 'sds');
  const [isPublic, setIsPublic] = useState(true);
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');
  const missing = required.filter((k) => !documents.some((d) => d.kind === k));
  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    if (a.size && a.size > 20 * 1024 * 1024) { toast(t('supplier.fileTooLarge'), 'error'); return; }
    upload.mutate({ supplierId, productId, kind, uri: a.uri, mimeType: a.mimeType ?? 'application/pdf', fileName: a.name, isPublic }, { onError: onErr });
  };
  return (
    <>
      <SectionHeader title={t('shop.documents')} />
      {missing.length > 0 ? <Text variant="footnote" tone="warning">{t('supplier.requiredDocuments', { list: missing.map((k) => t(`documentKind.${k}`)).join(', ') })}</Text> : null}
      {documents.length > 0 ? (
        <Card padded={false}>
          {documents.map((d, i) => (
            <View key={d.id}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.line}>
                <View style={styles.flex}>
                  <ListRow icon="document-text-outline" title={t(`documentKind.${d.kind}`)} subtitle={`${d.file_name ?? ''}${d.is_public ? ` · ${t('supplier.publicDoc')}` : ''}`} />
                </View>
                {editable ? <IconButton icon="trash-outline" label={t('common.delete')} onPress={() => del.mutate({ id: d.id, path: d.storage_path }, { onError: onErr })} /> : null}
              </View>
            </View>
          ))}
        </Card>
      ) : null}
      {editable ? (
        <Card>
          <Select<DocumentKind> label={t('supplier.documentType')} value={kind} onChange={setKind}
            options={DOCUMENT_KINDS.filter((k) => k !== 'registration' && k !== 'vat').map((k) => ({ value: k, label: t(`documentKind.${k}`) }))} />
          <View style={styles.switchRow}>
            <Text variant="body" style={styles.flex}>{t('supplier.showToBuyers')}</Text>
            <Switch value={isPublic} onValueChange={setIsPublic} accessibilityLabel={t('supplier.showToBuyers')} />
          </View>
          <Button title={t('supplier.uploadDocument')} icon="cloud-upload-outline" variant="secondary" size="md" loading={upload.isPending} onPress={() => void pick()} />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  flex: { flex: 1 },
  photos: { gap: 10 },
  photo: { width: 96, height: 96 },
  remove: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 8 },
});
