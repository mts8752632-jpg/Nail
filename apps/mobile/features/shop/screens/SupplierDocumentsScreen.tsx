import * as DocumentPicker from 'expo-document-picker';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, EmptyState, ErrorState, IconButton, ListRow, LoadingState, Screen, Select, StatusBadge, Text, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useDeleteSupplierDocument, useSignedDocumentUrl, useSupplierAccount, useUploadSupplierDocument } from '../api';
import { ScreenHeader } from '../components/ScreenHeader';
import { useSupplierId } from '../hooks';
import type { DocumentKind, DocumentStatus } from '../types';

const SUPPLIER_DOC_KINDS: DocumentKind[] = ['registration', 'vat', 'other'];
const TONE: Record<DocumentStatus, 'warning' | 'success' | 'danger'> = { pending: 'warning', accepted: 'success', rejected: 'danger' };

/** Company documents for verification (private bucket; visible to the store team and platform admins only). */
export function SupplierDocumentsScreen() {
  const supplierId = useSupplierId();
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const q = useSupplierAccount(supplierId);
  const upload = useUploadSupplierDocument();
  const del = useDeleteSupplierDocument();
  const open = useSignedDocumentUrl();
  const [kind, setKind] = useState<DocumentKind>('registration');
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    if (a.size && a.size > 20 * 1024 * 1024) { toast(t('supplier.fileTooLarge'), 'error'); return; }
    upload.mutate({ supplierId, kind, uri: a.uri, mimeType: a.mimeType ?? 'application/pdf', fileName: a.name }, { onSuccess: () => toast(t('supplier.documentUploaded')), onError: onErr });
  };

  const remove = (id: string, path: string) => Alert.alert(t('supplier.deleteDocument'), undefined, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.delete'), style: 'destructive', onPress: () => del.mutate({ id, path }, { onError: onErr }) },
  ]);

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={t('supplier.documents')} />
      <Text variant="footnote" tone="secondary">{t('supplier.documentsHint')}</Text>
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        : q.data.documents.length === 0 ? <EmptyState icon="document-attach-outline" title={t('supplier.noDocumentsTitle')} body={t('supplier.noDocumentsBody')} />
        : (
          <Card padded={false}>
            {q.data.documents.map((d, i) => (
              <View key={d.id}>
                {i > 0 ? <Divider /> : null}
                <ListRow icon="document-text-outline" title={t(`documentKind.${d.kind}`)} subtitle={d.review_note ?? d.file_name}
                  onPress={() => open.mutate(d.storage_path, { onSuccess: (url) => void WebBrowser.openBrowserAsync(url), onError: onErr })} />
                <View style={styles.actions}>
                  <StatusBadge label={t(`documentStatus.${d.status}`)} tone={TONE[d.status]} />
                  {d.status !== 'accepted' ? <IconButton icon="trash-outline" label={t('common.delete')} onPress={() => remove(d.id, d.storage_path)} /> : null}
                </View>
              </View>
            ))}
          </Card>
        )}
      <Select<DocumentKind> label={t('supplier.documentType')} value={kind} onChange={setKind} options={SUPPLIER_DOC_KINDS.map((k) => ({ value: k, label: t(`documentKind.${k}`) }))} />
      <Button title={t('supplier.uploadDocument')} icon="cloud-upload-outline" variant="secondary" loading={upload.isPending} onPress={() => void pick()} />
    </Screen>
  );
}

const styles = StyleSheet.create({ actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 6 } });
