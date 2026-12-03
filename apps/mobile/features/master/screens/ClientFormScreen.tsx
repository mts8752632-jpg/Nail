import { clientFormSchema, formatPhone, LOCALES, type AppLocale } from '@nailflow/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Button, ErrorState, IconButton, LoadingState, Screen, Select, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useClientCard, useDeleteClient, useSaveClient } from '../api';
import { useBusiness } from '../useBusiness';
import { useFormat } from '../format';

type Form = { firstName: string; lastName: string; phone: string; email: string; instagram: string; locale: AppLocale | ''; birthDate: string; importantNote: string };
const EMPTY: Form = { firstName: '', lastName: '', phone: '', email: '', instagram: '', locale: '', birthDate: '', importantNote: '' };

const toDisplayDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');

/** Add / Edit Client (spec §8.2 «Контактная информация»). */
export function ClientFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const m = useBusiness();
  const { t } = useFormat(m.timezone, m.currency);
  const toast = useToast((s) => s.show);
  const card = useClientCard(id ?? '');
  const save = useSaveClient();
  const del = useDeleteClient();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});

  useEffect(() => {
    const c = card.data?.client;
    if (!c) return;
    setForm({
      firstName: c.first_name, lastName: c.last_name ?? '', phone: c.phone ? formatPhone(c.phone) : '', email: c.email ?? '',
      instagram: c.instagram ?? '', locale: (c.communication_locale ?? '') as AppLocale | '', birthDate: toDisplayDate(c.birth_date), importantNote: c.important_note ?? '',
    });
  }, [card.data]);

  const set = (k: keyof Form) => (v: string) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };

  const submit = () => {
    const r = clientFormSchema(m.country).safeParse({ ...form, locale: form.locale || null });
    if (!r.success) {
      const e: Partial<Record<keyof Form, string>> = {};
      for (const i of r.error.issues) e[i.path[0] as keyof Form] = t(i.message);
      return setErrors(e);
    }
    const v = r.data;
    save.mutate({
      id,
      values: {
        business_id: m.business_id, first_name: v.firstName, last_name: v.lastName, phone: v.phone, email: v.email,
        instagram: v.instagram, communication_locale: v.locale, birth_date: v.birthDate, important_note: v.importantNote,
      },
    }, {
      onSuccess: (c) => { toast(t('common.saved')); if (id) router.back(); else router.replace(`/(master)/client/${c.id}`); },
      onError: (e) => {
        const msg = errorMessage(e, t);
        if (msg === t('errors.NF_CLIENT_PHONE_EXISTS')) setErrors({ phone: msg }); else toast(msg, 'error');
      },
    });
  };

  const remove = () => Alert.alert(t('clients.deleteTitle'), t('clients.deleteBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('clients.delete'), style: 'destructive', onPress: () => del.mutate(id!, {
      onSuccess: () => { toast(t('clients.deleted')); router.dismissTo('/(master)/(tabs)/clients'); },
      onError: (e) => toast(errorMessage(e, t), 'error'),
    }) },
  ]);

  if (id && card.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (id && card.error) return <Screen scroll={false}><ErrorState message={errorMessage(card.error, t)} onRetry={() => void card.refetch()} /></Screen>;

  return (
    <Screen footer={<Button title={t('common.save')} onPress={submit} loading={save.isPending} disabled={!m.has_access} />}>
      <View style={styles.header}>
        <IconButton icon="close" label={t('common.close')} onPress={() => router.back()} />
        <Text variant="title2" accessibilityRole="header">{id ? t('clients.editTitle') : t('clients.newClient')}</Text>
      </View>
      <TextField label={t('clients.firstName')} value={form.firstName} onChangeText={set('firstName')} error={errors.firstName} autoCapitalize="words" textContentType="givenName" />
      <TextField label={`${t('clients.lastName')} (${t('common.optional')})`} value={form.lastName} onChangeText={set('lastName')} error={errors.lastName} autoCapitalize="words" textContentType="familyName" />
      <TextField label={t('clients.phone')} value={form.phone} onChangeText={set('phone')} error={errors.phone} keyboardType="phone-pad" textContentType="telephoneNumber" hint={t('clients.phoneHint')} />
      <TextField label={`Email (${t('common.optional')})`} value={form.email} onChangeText={set('email')} error={errors.email} keyboardType="email-address" autoCapitalize="none" textContentType="emailAddress" />
      <TextField label={`Instagram (${t('common.optional')})`} value={form.instagram} onChangeText={set('instagram')} error={errors.instagram} autoCapitalize="none" placeholder="@username" />
      <Select<AppLocale | ''> label={t('clients.language')} value={form.locale} onChange={(v) => set('locale')(v)}
        options={[{ value: '', label: t('clients.languageAuto') }, ...LOCALES.map((l) => ({ value: l, label: t(`language.names.${l}`) }))]} />
      <TextField label={`${t('clients.birthDate')} (${t('common.optional')})`} value={form.birthDate} onChangeText={set('birthDate')} error={errors.birthDate}
        placeholder="DD.MM.YYYY" keyboardType="numbers-and-punctuation" />
      <TextField label={`${t('clients.importantNote')} (${t('common.optional')})`} value={form.importantNote} onChangeText={set('importantNote')} multiline maxLength={500} hint={t('clients.importantNoteHint')} />
      {id ? <Button title={t('clients.delete')} variant="ghost" onPress={remove} loading={del.isPending} disabled={!m.has_access} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ header: { flexDirection: 'row', alignItems: 'center', gap: 4 } });
