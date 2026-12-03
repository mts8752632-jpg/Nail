import { minorDigits, parseMoneyInput } from '@nailflow/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { Button, Card, Divider, IconButton, LoadingState, Screen, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useDeleteService, useSaveService, useServices } from '../api';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';

/** Service editor (spec §16): name, description, price, duration, category, online availability, activity. */
export function ServiceFormScreen() {
  const { id: rawId } = useLocalSearchParams<{ id?: string }>();
  const id = rawId && rawId !== 'new' ? rawId : undefined;
  const m = useBusiness();
  const { t } = useFormat(m.timezone, m.currency);
  const toast = useToast((s) => s.show);
  const list = useServices(m.business_id);
  const save = useSaveService();
  const del = useDeleteService();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState('');
  const [priceFrom, setPriceFrom] = useState(false);
  const [duration, setDuration] = useState('60');
  const [online, setOnline] = useState(true);
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const existing = list.data?.find((s) => s.id === id);
  useEffect(() => {
    if (!existing) return;
    const d = minorDigits(existing.currency);
    setName(existing.name); setDescription(existing.description ?? ''); setCategory(existing.category ?? '');
    setPrice((Number(existing.price_minor) / 10 ** d).toFixed(d).replace('.', ',')); setPriceFrom(existing.price_is_from);
    setDuration(String(existing.duration_minutes)); setOnline(existing.is_online_bookable); setActive(existing.is_active);
  }, [existing]);

  if (id && list.isPending) return <Screen scroll={false}><LoadingState /></Screen>;

  const submit = () => {
    const priceMinor = parseMoneyInput(price, m.currency);
    const minutes = Number(duration);
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = t('validation.required');
    if (priceMinor === null) e.price = t('validation.amount');
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 720) e.duration = t('validation.duration');
    setErrors(e);
    if (Object.keys(e).length || priceMinor === null) return;
    save.mutate({ id, values: {
      business_id: m.business_id, name: name.trim(), description: description.trim() || null, category: category.trim() || null,
      price_minor: priceMinor, price_is_from: priceFrom, currency: m.currency, duration_minutes: minutes, is_online_bookable: online, is_active: active,
    } }, { onSuccess: () => { toast(t('common.saved')); router.back(); }, onError: (err) => toast(errorMessage(err, t), 'error') });
  };

  const remove = () => Alert.alert(t('services.deleteTitle'), t('services.deleteBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('services.delete'), style: 'destructive', onPress: () => del.mutate(id!, { onSuccess: () => router.back(), onError: (err) => toast(errorMessage(err, t), 'error') }) },
  ]);

  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void, hint?: string) => (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text variant="body">{label}</Text>
        {hint ? <Text variant="footnote" tone="secondary">{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );

  return (
    <Screen footer={<Button title={t('common.save')} onPress={submit} loading={save.isPending} />}>
      <View style={styles.header}>
        <IconButton icon="close" label={t('common.close')} onPress={() => router.back()} />
        <Text variant="title2" accessibilityRole="header">{id ? t('services.editTitle') : t('services.add')}</Text>
      </View>
      <TextField label={t('services.name')} value={name} onChangeText={setName} error={errors.name} maxLength={120} />
      <View style={styles.row2}>
        <TextField label={`${t('appointment.price')}, ${m.currency}`} value={price} onChangeText={setPrice} keyboardType="decimal-pad" error={errors.price} style={styles.flex} />
        <TextField label={t('appointment.durationMin')} value={duration} onChangeText={(v) => setDuration(v.replace(/\D/g, ''))} keyboardType="number-pad" error={errors.duration} />
      </View>
      <TextField label={`${t('services.category')} (${t('common.optional')})`} value={category} onChangeText={setCategory} maxLength={60} placeholder={t('services.categoryPlaceholder')} />
      <TextField label={`${t('services.description')} (${t('common.optional')})`} value={description} onChangeText={setDescription} multiline maxLength={1000} />
      <Card>
        {toggle(t('services.priceFrom'), priceFrom, setPriceFrom, t('services.priceFromHint'))}
        <Divider />
        {toggle(t('services.online'), online, setOnline, t('services.onlineHint'))}
        <Divider />
        {toggle(t('services.active'), active, setActive)}
      </Card>
      {id ? <Button title={t('services.delete')} variant="ghost" onPress={remove} loading={del.isPending} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 },
  row2: { flexDirection: 'row', gap: 12 },
});
