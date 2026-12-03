import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Card, Divider, EmptyState, ErrorState, IconButton, ListRow, LoadingState, Screen, useToast } from '@/components/ui';
import type { Tables } from '@/types/database';
import { errorMessage } from '@/lib/errors';
import { useDeleteShipping, useSaveShipping, useSupplierAccount } from '../api';
import { ScreenHeader } from '../components/ScreenHeader';
import { ShippingForm, shippingSummary } from '../components/ShippingForm';
import { useSupplierId } from '../hooks';

/** Shipping methods shown on product pages (price, free-from threshold, delivery days, countries). */
export function SupplierShippingScreen() {
  const supplierId = useSupplierId();
  const { t, i18n } = useTranslation();
  const toast = useToast((s) => s.show);
  const q = useSupplierAccount(supplierId);
  const save = useSaveShipping();
  const del = useDeleteShipping();
  const [editing, setEditing] = useState<Tables<'shop_shipping_options'> | null>(null);
  const [open, setOpen] = useState(false);
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');

  const remove = (o: Tables<'shop_shipping_options'>) => Alert.alert(t('supplier.deleteShipping'), o.name, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.delete'), style: 'destructive', onPress: () => del.mutate(o.id, { onError: onErr }) },
  ]);

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={t('supplier.shipping')}
        actions={<IconButton icon="add-circle" label={t('supplier.addShipping')} onPress={() => { setEditing(null); setOpen(true); }} />} />
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} />
        : q.data.shipping.length === 0 ? (
          <EmptyState icon="car-outline" title={t('supplier.noShippingTitle')} body={t('supplier.noShippingBody')} actionLabel={t('supplier.addShipping')}
            onAction={() => { setEditing(null); setOpen(true); }} />
        ) : (
          <Card padded={false}>
            {q.data.shipping.map((o, i) => (
              <View key={o.id}>
                {i > 0 ? <Divider /> : null}
                <ListRow icon={o.is_active ? 'cube-outline' : 'pause-circle-outline'} title={o.name}
                  subtitle={`${t(`carrier.${o.carrier ?? 'other'}`)} · ${shippingSummary(o, t, i18n.language)}${o.is_active ? '' : ` · ${t('supplier.inactive')}`}`}
                  onPress={() => { setEditing(o); setOpen(true); }} />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingRight: 8 }}>
                  <IconButton icon="trash-outline" label={t('common.delete')} onPress={() => remove(o)} />
                </View>
              </View>
            ))}
          </Card>
        )}
      <ShippingForm supplierId={supplierId} option={editing} visible={open} onClose={() => setOpen(false)} saving={save.isPending}
        onSave={(values) => save.mutate({ id: editing?.id, values }, { onSuccess: () => { setOpen(false); toast(t('common.saved')); }, onError: onErr })} />
    </Screen>
  );
}
