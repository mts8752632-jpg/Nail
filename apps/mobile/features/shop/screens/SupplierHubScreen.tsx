import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, ErrorState, ListRow, LoadingState, Screen, Select, StatusBadge, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useMySuppliers, useRegisterSupplier } from '../api';
import { ScreenHeader } from '../components/ScreenHeader';
import { EU_COUNTRIES, SUPPLIER_STATUS_TONE } from '../constants';

const openDashboard = (id: string) => router.push({ pathname: '/(master)/shop/sell/[supplierId]', params: { supplierId: id } });

/** «Продавать в NAILFLOW»: stores of the current user and registration of a new supplier company. */
export function SupplierHubScreen() {
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const q = useMySuppliers();
  const register = useRegisterSupplier();
  const [form, setForm] = useState(false);
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [taxId, setTaxId] = useState('');
  const [country, setCountry] = useState('PL');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = t('validation.required');
    if (!legalName.trim()) e.legalName = t('validation.required');
    if (!taxId.trim()) e.taxId = t('validation.required');
    setErrors(e);
    if (Object.keys(e).length) return;
    register.mutate({ displayName: name.trim(), legalName: legalName.trim(), taxId: taxId.replace(/\s/g, ''), country }, {
      onSuccess: (s) => { setForm(false); openDashboard(s.id); },
      onError: (err) => toast(errorMessage(err, t), 'error'),
    });
  };

  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const showForm = form || q.data.length === 0;

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={t('supplier.sellOnNailflow')} />
      {q.data.length > 0 ? (
        <Card padded={false}>
          {q.data.map((s, i) => (
            <View key={s.id}>
              {i > 0 ? <Divider /> : null}
              <ListRow icon="storefront-outline" title={s.name} subtitle={t(`supplierRole.${s.role}`)} onPress={() => openDashboard(s.id)} />
              <View style={styles.badge}><StatusBadge label={t(`supplierStatus.${s.status}`)} tone={SUPPLIER_STATUS_TONE[s.status]} /></View>
            </View>
          ))}
        </Card>
      ) : null}

      {showForm ? (
        <>
          <Card>
            <Text variant="bodyStrong">{t('supplier.howItWorksTitle')}</Text>
            <Text variant="footnote" tone="secondary">{t('supplier.howItWorksBody')}</Text>
          </Card>
          <TextField label={t('supplier.storeName')} value={name} onChangeText={setName} maxLength={80} error={errors.name} />
          <TextField label={t('supplier.legalName')} value={legalName} onChangeText={setLegalName} maxLength={200} error={errors.legalName} />
          <TextField label={t('supplier.taxId')} value={taxId} onChangeText={setTaxId} maxLength={32} autoCapitalize="characters" error={errors.taxId} />
          <Select<string> label={t('supplier.country')} value={country} onChange={setCountry}
            options={EU_COUNTRIES.map((c) => ({ value: c, label: t(`countries.${c}`) }))} />
          <Text variant="footnote" tone="secondary">{t('supplier.euOnly')}</Text>
          <Button title={t('supplier.createStore')} onPress={submit} loading={register.isPending} />
        </>
      ) : (
        <Button title={t('supplier.addStore')} variant="secondary" icon="add" onPress={() => setForm(true)} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ badge: { paddingHorizontal: 16, paddingBottom: 10, flexDirection: 'row' } });
