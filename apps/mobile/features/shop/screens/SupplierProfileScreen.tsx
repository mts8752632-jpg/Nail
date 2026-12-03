import { normalizePhone } from '@nailflow/shared';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, ChipGroup, ErrorState, LoadingState, Screen, SectionHeader, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useSaveSupplier, useSupplierAccount, useUploadSupplierLogo } from '../api';
import { AddressFields, addressComplete } from '../components/AddressFields';
import { ScreenHeader } from '../components/ScreenHeader';
import { SupplierLogo } from '../components/SupplierLogo';
import { EU_COUNTRIES } from '../constants';
import { useSupplierId } from '../hooks';
import type { Address } from '../types';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Store profile: public card, contacts, returns, legal (DSA trader) data. Status is never edited here. */
export function SupplierProfileScreen() {
  const supplierId = useSupplierId();
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const q = useSupplierAccount(supplierId);
  const save = useSaveSupplier();
  const logo = useUploadSupplierLogo();
  const [f, setF] = useState({ display_name: '', description: '', email: '', phone: '', website: '', handling_days: '2', return_policy: '' });
  const [shipTo, setShipTo] = useState<string[]>(['PL']);
  const [showStock, setShowStock] = useState(false);
  const [returnAddress, setReturnAddress] = useState<Address>({ country: 'PL' });
  const [legal, setLegal] = useState({ legal_name: '', legal_form: '', tax_id: '', vat_id: '', registry_id: '', contact_person: '' });
  const [registered, setRegistered] = useState<Address>({ country: 'PL' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!q.data) return;
    const s = q.data.supplier;
    const l = q.data.legal;
    setF({ display_name: s.display_name, description: s.description ?? '', email: s.email ?? '', phone: s.phone ?? '', website: s.website ?? '',
      handling_days: String(s.handling_days), return_policy: s.return_policy ?? '' });
    setShipTo(s.ship_to_countries); setShowStock(s.show_stock);
    setReturnAddress((s.return_address as Address | null) ?? { country: s.ships_from_country });
    if (l) {
      setLegal({ legal_name: l.legal_name ?? '', legal_form: l.legal_form ?? '', tax_id: l.tax_id ?? '', vat_id: l.vat_id ?? '', registry_id: l.registry_id ?? '', contact_person: l.contact_person ?? '' });
      setRegistered((l.registered_address as Address | null) ?? { country: l.country });
    }
  }, [q.data]);

  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const s = q.data.supplier;
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const setL = (k: keyof typeof legal) => (v: string) => setLegal((x) => ({ ...x, [k]: v }));

  const pickLogo = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { toast(t('photos.noPermission'), 'error'); return; }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: true, aspect: [1, 1] });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    logo.mutate({ supplierId, uri: a.uri, mimeType: a.mimeType ?? 'image/jpeg', previous: s.logo_path }, { onError: (e) => toast(errorMessage(e, t), 'error') });
  };

  const submit = () => {
    const e: Record<string, string> = {};
    const phone = f.phone.trim() ? normalizePhone(f.phone, 'PL') : null;
    const days = Number(f.handling_days);
    if (f.display_name.trim().length < 2) e.display_name = t('validation.required');
    if (f.email.trim() && !EMAIL.test(f.email.trim())) e.email = t('validation.email');
    if (f.phone.trim() && !phone) e.phone = t('validation.phone');
    if (!Number.isInteger(days) || days < 0 || days > 30) e.handling_days = t('validation.range', { min: 0, max: 30 });
    if (shipTo.length === 0) e.shipTo = t('validation.required');
    const hasReturn = Object.values(returnAddress).some((v) => v && v !== returnAddress.country);
    if (hasReturn && !addressComplete(returnAddress)) e.returnAddress = t('validation.address');
    const hasRegistered = Object.values(registered).some((v) => v && v !== registered.country);
    if (hasRegistered && !addressComplete(registered)) e.registered = t('validation.address');
    setErrors(e);
    if (Object.keys(e).length) return;
    save.mutate({
      id: supplierId,
      values: {
        display_name: f.display_name.trim(), description: f.description.trim() || null, email: f.email.trim() || null, phone,
        website: f.website.trim() || null, handling_days: days, return_policy: f.return_policy.trim() || null,
        return_address: hasReturn ? returnAddress : null, ship_to_countries: shipTo, show_stock: showStock,
      },
      legal: {
        legal_name: legal.legal_name.trim() || null, legal_form: legal.legal_form.trim() || null, tax_id: legal.tax_id.replace(/\s/g, '') || null,
        vat_id: legal.vat_id.replace(/\s/g, '').toUpperCase() || null, registry_id: legal.registry_id.trim() || null,
        contact_person: legal.contact_person.trim() || null, registered_address: hasRegistered ? registered : null,
        ...(hasRegistered && registered.country ? { country: registered.country } : {}),
      },
    }, { onSuccess: () => { toast(t('common.saved')); router.back(); }, onError: (err) => toast(errorMessage(err, t), 'error') });
  };

  return (
    <Screen footer={<Button title={t('common.save')} onPress={submit} loading={save.isPending} />}>
      <ScreenHeader title={t('supplier.profile')} icon="close" />
      <View style={styles.logoRow}>
        <SupplierLogo name={f.display_name || s.display_name} path={s.logo_path} size={64} />
        <Button title={t('supplier.changeLogo')} variant="secondary" size="md" fullWidth={false} loading={logo.isPending} onPress={() => void pickLogo()} />
      </View>

      <SectionHeader title={t('supplier.publicCard')} />
      <TextField label={t('supplier.storeName')} value={f.display_name} onChangeText={set('display_name')} maxLength={80} error={errors.display_name} />
      <TextField label={`${t('supplier.about')} (${t('common.optional')})`} value={f.description} onChangeText={set('description')} multiline maxLength={3000} />
      <TextField label={`${t('supplier.website')} (${t('common.optional')})`} value={f.website} onChangeText={set('website')} maxLength={200} autoCapitalize="none" keyboardType="url" />

      <SectionHeader title={t('supplier.contacts')} />
      <Text variant="footnote" tone="secondary">{t('supplier.contactsHint')}</Text>
      <TextField label={t('auth.email')} value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" error={errors.email} />
      <TextField label={t('clients.phone')} value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" error={errors.phone} placeholder="+48…" />

      <SectionHeader title={t('supplier.logistics')} />
      <TextField label={t('shop.handlingTime')} value={f.handling_days} onChangeText={(v) => set('handling_days')(v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.handling_days} hint={t('supplier.handlingHint')} />
      <Text variant="subhead" tone="secondary">{t('shop.shipsTo')}</Text>
      <ChipGroup options={EU_COUNTRIES.map((c) => ({ value: c, label: c }))} value={shipTo} onChange={setShipTo} />
      {errors.shipTo ? <Text variant="footnote" tone="danger">{errors.shipTo}</Text> : null}
      <Card>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="body">{t('supplier.showStock')}</Text>
            <Text variant="footnote" tone="secondary">{t('supplier.showStockHint')}</Text>
          </View>
          <Switch value={showStock} onValueChange={setShowStock} accessibilityLabel={t('supplier.showStock')} />
        </View>
      </Card>

      <SectionHeader title={t('shop.returns')} />
      <TextField label={t('supplier.returnPolicy')} value={f.return_policy} onChangeText={set('return_policy')} multiline maxLength={5000} hint={t('supplier.returnPolicyHint')} />
      <Text variant="subhead" tone="secondary">{t('supplier.returnAddress')}</Text>
      <AddressFields value={returnAddress} onChange={setReturnAddress} error={errors.returnAddress} />

      <SectionHeader title={t('supplier.legalData')} />
      <Text variant="footnote" tone="secondary">{t('supplier.legalHint')}</Text>
      <TextField label={t('supplier.legalName')} value={legal.legal_name} onChangeText={setL('legal_name')} maxLength={200} />
      <TextField label={`${t('supplier.legalForm')} (${t('common.optional')})`} value={legal.legal_form} onChangeText={setL('legal_form')} maxLength={60} placeholder="sp. z o.o., JDG…" />
      <TextField label={t('supplier.taxId')} value={legal.tax_id} onChangeText={setL('tax_id')} maxLength={32} autoCapitalize="characters" />
      <TextField label={`${t('supplier.vatId')} (${t('common.optional')})`} value={legal.vat_id} onChangeText={setL('vat_id')} maxLength={32} autoCapitalize="characters" placeholder="PL…" />
      <TextField label={`${t('supplier.registryId')} (${t('common.optional')})`} value={legal.registry_id} onChangeText={setL('registry_id')} maxLength={32} hint={t('supplier.registryHint')} />
      <TextField label={`${t('supplier.contactPerson')} (${t('common.optional')})`} value={legal.contact_person} onChangeText={setL('contact_person')} maxLength={120} />
      <Text variant="subhead" tone="secondary">{t('supplier.registeredAddress')}</Text>
      <AddressFields value={registered} onChange={setRegistered} error={errors.registered} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
});
