import { formatMoney, minorDigits, parseMoneyInput } from '@nailflow/shared';
import type { TFunction } from 'i18next';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BottomSheet, Button, ChipGroup, Select, Text, TextField } from '@/components/ui';
import type { Tables, TablesInsert } from '@/types/database';
import { EU_COUNTRIES } from '../constants';
import { CARRIERS, type Carrier } from '../types';

const toInput = (minor: number | null, cur: string) => (minor == null ? '' : (minor / 10 ** minorDigits(cur)).toFixed(minorDigits(cur)).replace('.', ','));

export function shippingSummary(o: Tables<'shop_shipping_options'>, t: TFunction, lang: string) {
  const price = Number(o.price_minor) === 0 ? t('shop.free') : formatMoney(Number(o.price_minor), o.currency, lang);
  return `${price} · ${t('shop.deliveryDays', { min: o.min_days, max: o.max_days })}`;
}

/** Create / edit one shipping method of a supplier. */
export function ShippingForm({ supplierId, option, visible, onClose, onSave, saving }: {
  supplierId: string; option: Tables<'shop_shipping_options'> | null; visible: boolean; onClose: () => void;
  onSave: (v: TablesInsert<'shop_shipping_options'>) => void; saving: boolean;
}) {
  const { t } = useTranslation();
  const currency = option?.currency ?? 'PLN';
  const [name, setName] = useState('');
  const [carrier, setCarrier] = useState<Carrier>('inpost_locker');
  const [price, setPrice] = useState('');
  const [freeFrom, setFreeFrom] = useState('');
  const [minDays, setMinDays] = useState('1');
  const [maxDays, setMaxDays] = useState('3');
  const [countries, setCountries] = useState<string[]>(['PL']);
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!visible) return;
    setName(option?.name ?? ''); setCarrier((option?.carrier as Carrier | null) ?? 'inpost_locker');
    setPrice(toInput(option ? Number(option.price_minor) : null, currency)); setFreeFrom(toInput(option?.free_from_minor != null ? Number(option.free_from_minor) : null, currency));
    setMinDays(String(option?.min_days ?? 1)); setMaxDays(String(option?.max_days ?? 3)); setCountries(option?.countries ?? ['PL']);
    setActive(option?.is_active ?? true); setErrors({});
  }, [visible, option, currency]);

  const submit = () => {
    const e: Record<string, string> = {};
    const p = parseMoneyInput(price, currency);
    const ff = freeFrom.trim() ? parseMoneyInput(freeFrom, currency) : null;
    const lo = Number(minDays); const hi = Number(maxDays);
    if (name.trim().length < 2) e.name = t('validation.required');
    if (p === null) e.price = t('validation.amount');
    if (freeFrom.trim() && (ff === null || ff <= 0)) e.freeFrom = t('validation.amount');
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > 60 || hi < lo) e.days = t('validation.range', { min: 0, max: 60 });
    if (countries.length === 0) e.countries = t('validation.required');
    setErrors(e);
    if (Object.keys(e).length || p === null) return;
    onSave({ supplier_id: supplierId, name: name.trim(), carrier, price_minor: p, currency, free_from_minor: ff, min_days: lo, max_days: hi, countries, is_active: active });
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={option ? t('supplier.editShipping') : t('supplier.addShipping')}>
      <View style={styles.body}>
        <Select<Carrier> label={t('supplier.carrier')} value={carrier} onChange={setCarrier} options={CARRIERS.map((c) => ({ value: c, label: t(`carrier.${c}`) }))} />
        <TextField label={t('supplier.shippingName')} value={name} onChangeText={setName} maxLength={80} error={errors.name} placeholder={t('supplier.shippingNamePlaceholder')} />
        <View style={styles.row}>
          <TextField label={`${t('shop.price')}, ${currency}`} value={price} onChangeText={setPrice} keyboardType="decimal-pad" error={errors.price} style={styles.flex} />
          <TextField label={`${t('supplier.freeFrom')} (${t('common.optional')})`} value={freeFrom} onChangeText={setFreeFrom} keyboardType="decimal-pad" error={errors.freeFrom} style={styles.flex} />
        </View>
        <View style={styles.row}>
          <TextField label={t('supplier.minDays')} value={minDays} onChangeText={(v) => setMinDays(v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.days} style={styles.flex} />
          <TextField label={t('supplier.maxDays')} value={maxDays} onChangeText={(v) => setMaxDays(v.replace(/\D/g, ''))} keyboardType="number-pad" style={styles.flex} />
        </View>
        <Text variant="subhead" tone="secondary">{t('shop.shipsTo')}</Text>
        <ChipGroup options={EU_COUNTRIES.map((c) => ({ value: c, label: c }))} value={countries} onChange={setCountries} />
        {errors.countries ? <Text variant="footnote" tone="danger">{errors.countries}</Text> : null}
        <View style={styles.row}>
          <Text variant="body" style={styles.flex}>{t('supplier.active')}</Text>
          <Switch value={active} onValueChange={setActive} accessibilityLabel={t('supplier.active')} />
        </View>
        <Button title={t('common.save')} onPress={submit} loading={saving} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ body: { gap: 12 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, flex: { flex: 1 } });
