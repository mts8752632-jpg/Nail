import { addDays, durationMinutes, formatMoney, localDateKey, localTime, minorDigits, parseMoneyInput, startOfMonth, toAppError, zonedToUtc, type DateKey } from '@nailflow/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import {
  BottomSheet, Button, Card, ChipGroup, ErrorState, FilterChip, Icon, IconButton, LoadingState, MonthCalendar, Screen, SectionHeader, Text,
  TextField, TimePicker, useToast,
} from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import {
  useAppointment, useAppointmentDefaults, useClientCard, useCreateAppointment, useCreateSeries, useServices, useSlots, useUpdateAppointment,
} from '../api';
import { ClientPicker, type PickedClient } from '../components/ClientPicker';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';
import { useDeviceSync } from '../useDeviceSync';

const toInput = (minor: number, currency: string) => (minor / 10 ** minorDigits(currency)).toFixed(minorDigits(currency)).replace('.', ',');
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0;
  return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});

/**
 * New / Edit Appointment (spec §7.2): client, date, time, duration, services, price, note in one
 * screen. Autofills last services, price and usual duration; conflicts need explicit confirmation (§7.4);
 * optional weekly repeat (§7.5). Params: clientId, date, time (new), id (edit), fromId (repeat).
 */
export function AppointmentFormScreen() {
  const params = useLocalSearchParams<{ id?: string; clientId?: string; date?: string; time?: string; fromId?: string }>();
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const { colors } = useTheme();
  const toast = useToast((s) => s.show);
  const deviceSync = useDeviceSync();
  const editing = useAppointment(params.id ?? '');
  const source = useAppointment(params.fromId ?? '');
  const isEdit = !!params.id;
  const base = isEdit ? editing : params.fromId ? source : null;
  const services = useServices(m.business_id);
  const today = localDateKey(new Date(), m.timezone);

  const [client, setClient] = useState<PickedClient | null>(null);
  const [date, setDate] = useState<DateKey>(params.date ?? today);
  const [time, setTime] = useState<string | null>(params.time ?? null);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [duration, setDuration] = useState('');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
  const [repeat, setRepeat] = useState(false);
  const [everyWeeks, setEveryWeeks] = useState(3);
  const [count, setCount] = useState(4);
  const [pickClient, setPickClient] = useState(false);
  const [pickDate, setPickDate] = useState(false);
  const [month, setMonth] = useState(startOfMonth(date));
  const touched = useRef({ duration: false, price: false, services: false, loaded: false });
  const requestId = useRef(uuid()); // idempotency key: a retried tap never creates two appointments

  // Prefill from the edited appointment or the one being repeated.
  useEffect(() => {
    const a = base?.data;
    if (!a || touched.current.loaded) return;
    touched.current.loaded = true;
    setClient({ id: a.client.id, name: [a.client.first_name, a.client.last_name].filter(Boolean).join(' ') });
    setServiceIds(a.services.map((s) => s.service_id).filter((x): x is string => !!x));
    setDuration(String(durationMinutes(a.starts_at, a.ends_at)));
    setPrice(toInput(a.price_minor, a.currency));
    touched.current = { duration: true, price: true, services: true, loaded: true };
    if (isEdit) {
      setDate(localDateKey(a.starts_at, m.timezone));
      setTime(localTime(a.starts_at, m.timezone));
      setNote(a.note ?? '');
    } else {
      setTime(localTime(a.starts_at, m.timezone));
    }
  }, [base?.data, isEdit, m.timezone]);

  // Repeat: next date = previous visit + the client's usual interval (or 3 weeks).
  const sourceCard = useClientCard(params.fromId && source.data ? source.data.client.id : '');
  useEffect(() => {
    if (!params.fromId || !source.data) return;
    const interval = Math.round(sourceCard.data?.metrics?.avg_interval_days ?? 21);
    const next = addDays(localDateKey(source.data.starts_at, m.timezone), Math.max(7, interval));
    setDate(next < today ? today : next);
  }, [params.fromId, source.data, sourceCard.data, m.timezone, today]);

  // Client from params (e.g. «Записать» on the client card).
  const paramClient = useClientCard(params.clientId ?? '');
  useEffect(() => {
    const c = paramClient.data?.client;
    if (c && !client) setClient({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') });
  }, [paramClient.data, client]);

  // Autofill for a newly chosen client (spec §7.2): last services, price, usual duration.
  const defaults = useAppointmentDefaults(!isEdit && !params.fromId ? client?.id ?? null : null);
  useEffect(() => {
    const d = defaults.data;
    if (!d) return;
    if (!touched.current.services && d.service_ids.length) setServiceIds(d.service_ids);
    if (!touched.current.duration && d.duration_minutes) setDuration(String(d.duration_minutes));
    if (!touched.current.price && d.price_minor !== null) setPrice(toInput(d.price_minor, m.currency));
  }, [defaults.data, m.currency]);

  const selected = useMemo(() => (services.data ?? []).filter((s) => serviceIds.includes(s.id)), [services.data, serviceIds]);
  const sumMinutes = selected.reduce((x, s) => x + s.duration_minutes, 0);
  const sumPrice = selected.reduce((x, s) => x + Number(s.price_minor), 0);
  const minutes = Number(duration) || sumMinutes;
  const priceMinor = price.trim() ? parseMoneyInput(price, m.currency) : sumPrice;

  const onServices = (ids: string[]) => {
    touched.current.services = true;
    setServiceIds(ids);
    const chosen = (services.data ?? []).filter((s) => ids.includes(s.id));
    if (!touched.current.duration) setDuration(chosen.length ? String(chosen.reduce((x, s) => x + s.duration_minutes, 0)) : '');
    if (!touched.current.price) setPrice(chosen.length ? toInput(chosen.reduce((x, s) => x + Number(s.price_minor), 0), m.currency) : '');
  };

  const staffId = (isEdit ? editing.data?.staff_member_id : null) ?? m.member_id;
  const slots = useSlots({ businessId: m.business_id, staffId, from: date, to: date, minutes: minutes || 0, excludeId: params.id });

  const create = useCreateAppointment();
  const update = useUpdateAppointment();
  const series = useCreateSeries();
  const busy = create.isPending || update.isPending || series.isPending;

  const minutesValid = minutes >= 5 && minutes <= 960;
  const canSave = !!client && !!time && minutesValid && priceMinor !== null && m.has_access;

  const startsAt = time ? zonedToUtc(date, time, m.timezone).toISOString() : '';

  const done = (id: string) => {
    void deviceSync(id, m.timezone);
    toast(t('common.saved'));
    router.back();
  };

  const submit = (allowOverlap = false) => {
    if (!canSave || !client || priceMinor === null) return;
    const onError = (e: unknown) => {
      const code = toAppError(e).code;
      if ((code === 'NF_APPOINTMENT_CONFLICT' || code === 'NF_TIME_BLOCKED') && !allowOverlap) {
        Alert.alert(t('appointment.conflictTitle'), t(code === 'NF_TIME_BLOCKED' ? 'appointment.blockedBody' : 'appointment.conflictBody'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('appointment.createAnyway'), style: 'destructive', onPress: () => submit(true) },
        ]);
        return;
      }
      toast(errorMessage(e, t), 'error');
    };
    const common = { serviceIds, durationMinutes: minutes, priceMinor, note: note.trim() || null };
    if (isEdit && params.id) {
      update.mutate({ id: params.id, startsAt, ...common, allowOverlap: allowOverlap || undefined }, { onSuccess: () => done(params.id!), onError });
    } else if (repeat && !allowOverlap) {
      series.mutate({ businessId: m.business_id, clientId: client.id, firstStartsAt: startsAt, everyWeeks, count, staffId, ...common }, {
        onSuccess: (r) => {
          for (const c of r.created) void deviceSync(c.id, m.timezone);
          if (r.conflicts.length) {
            Alert.alert(t('appointment.seriesPartialTitle', { created: r.created.length }),
              t('appointment.seriesPartialBody', { dates: r.conflicts.map((c) => f.date(c.starts_at, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })).join(', ') }));
          } else toast(t('appointment.seriesCreated', { count: r.created.length }));
          router.back();
        },
        onError,
      });
    } else {
      create.mutate({ businessId: m.business_id, clientId: client.id, startsAt, staffId, allowOverlap, requestId: requestId.current, ...common }, {
        onSuccess: (a) => done(a.id),
        onError: (e) => { requestId.current = uuid(); onError(e); },
      });
    }
  };

  if (base?.isPending || services.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (base?.error) return <Screen scroll={false}><ErrorState message={errorMessage(base.error, t)} onRetry={() => void base.refetch()} /></Screen>;
  if (services.error) return <Screen scroll={false}><ErrorState message={errorMessage(services.error, t)} onRetry={() => void services.refetch()} /></Screen>;

  const activeServices = services.data.filter((s) => s.is_active || serviceIds.includes(s.id));
  const prefs = defaults.data?.preferences;
  const slotList = (slots.data ?? []).map((s) => localTime(s.starts_at, m.timezone));
  const timeIsSlot = time ? slotList.includes(time) : false;

  return (
    <Screen footer={<Button title={isEdit ? t('common.save') : repeat ? t('appointment.createSeries', { count }) : t('appointment.create')} onPress={() => submit()} loading={busy} disabled={!canSave} />}>
      <View style={styles.header}>
        <IconButton icon="close" label={t('common.close')} onPress={() => router.back()} />
        <Text variant="title2" accessibilityRole="header" style={styles.flex}>{isEdit ? t('appointment.editTitle') : t('appointment.newTitle')}</Text>
      </View>

      {/* 1. Client */}
      <Pressable accessibilityRole="button" accessibilityLabel={t('appointment.client')} disabled={isEdit} onPress={() => setPickClient(true)}>
        <Card>
          <View style={styles.row}>
            <Icon name="person-outline" size={20} color={colors.secondary} />
            <View style={styles.flex}>
              <Text variant="footnote" tone="secondary">{t('appointment.client')}</Text>
              <Text variant="bodyStrong" tone={client ? 'primary' : 'accent'}>{client?.name ?? t('appointment.chooseClient')}</Text>
            </View>
            {!isEdit ? <Icon name="chevron-forward" size={18} color={colors.textTertiary} /> : null}
          </View>
        </Card>
      </Pressable>
      {prefs || defaults.data?.important_note ? (
        <Card style={{ backgroundColor: colors.accentSoft }}>
          <Text variant="footnote" tone="secondary">{t('appointment.clientPrefs')}</Text>
          {defaults.data?.important_note ? <Text variant="callout">{`⚠︎ ${defaults.data.important_note}`}</Text> : null}
          {prefs?.drink ? <Text variant="callout">{`☕ ${[prefs.drink, prefs.drink_preparation].filter(Boolean).join(', ')}`}</Text> : null}
          {prefs?.nail_shapes?.length ? <Text variant="callout">{prefs.nail_shapes.map((s) => t(`prefs.shape.${s}`, { defaultValue: s })).join(', ')}</Text> : null}
          {prefs?.colors?.length ? <Text variant="callout">{prefs.colors.map((s) => t(`prefs.color.${s}`, { defaultValue: s })).join(', ')}</Text> : null}
        </Card>
      ) : null}

      {/* 2. Services */}
      <SectionHeader title={t('appointment.services')} action={activeServices.length ? undefined : t('services.add')} onAction={() => router.push('/(master)/services/new')} />
      {activeServices.length === 0 ? (
        <Text variant="footnote" tone="secondary">{t('appointment.noServicesHint')}</Text>
      ) : (
        <ChipGroup options={activeServices.map((s) => ({ value: s.id, label: `${s.name} · ${formatMoney(Number(s.price_minor), s.currency, f.locale)}` }))}
          value={serviceIds} onChange={onServices} />
      )}

      {/* 3. Duration & price */}
      <View style={styles.row2}>
        <TextField label={t('appointment.durationMin')} value={duration} keyboardType="number-pad" style={styles.flex}
          onChangeText={(v) => { touched.current.duration = true; setDuration(v.replace(/\D/g, '')); }}
          error={duration && !minutesValid ? t('validation.duration') : undefined} hint={sumMinutes ? f.duration(sumMinutes) : undefined} />
        <TextField label={`${t('appointment.price')}, ${m.currency}`} value={price} keyboardType="decimal-pad"
          onChangeText={(v) => { touched.current.price = true; setPrice(v); }}
          error={price.trim() && priceMinor === null ? t('validation.amount') : undefined} />
      </View>

      {/* 4. Date & time */}
      <SectionHeader title={t('appointment.dateTime')} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('appointment.date')} onPress={() => { setMonth(startOfMonth(date)); setPickDate(true); }}>
        <Card>
          <View style={styles.row}>
            <Icon name="calendar-outline" size={20} color={colors.secondary} />
            <Text variant="bodyStrong" style={[styles.flex, styles.cap]}>{f.day(date)}</Text>
            <Icon name="chevron-forward" size={18} color={colors.textTertiary} />
          </View>
        </Card>
      </Pressable>
      {minutesValid ? (
        slots.isPending ? <LoadingState /> : slots.error ? <Text tone="danger">{errorMessage(slots.error, t)}</Text> : slotList.length ? (
          <View style={styles.chips}>
            {slotList.map((s) => <FilterChip key={s} label={s} selected={time === s} onPress={() => setTime(s)} />)}
          </View>
        ) : <Text variant="footnote" tone="secondary">{t('appointment.noSlots')}</Text>
      ) : <Text variant="footnote" tone="secondary">{t('appointment.pickServiceFirst')}</Text>}
      <TimePicker label={t('appointment.otherTime')} value={time ?? '10:00'} onChange={setTime} />
      {time && !timeIsSlot && slots.data ? <Text variant="footnote" tone="warning">{t('appointment.outsideFreeTime')}</Text> : null}

      {/* 5. Note */}
      <TextField label={t('appointment.note')} value={note} onChangeText={setNote} multiline maxLength={2000} />

      {/* Repeat (§7.5) */}
      {!isEdit ? (
        <Card>
          <View style={styles.row}>
            <Text variant="body" style={styles.flex}>{t('appointment.repeat')}</Text>
            <Switch value={repeat} onValueChange={setRepeat} accessibilityLabel={t('appointment.repeat')} />
          </View>
          {repeat ? (
            <View style={{ gap: 8, marginTop: 8 }}>
              <Text variant="footnote" tone="secondary">{t('appointment.everyWeeks')}</Text>
              <View style={styles.chips}>{[1, 2, 3, 4, 5, 6].map((w) => <FilterChip key={w} label={t('appointment.weeksN', { count: w })} selected={everyWeeks === w} onPress={() => setEveryWeeks(w)} />)}</View>
              <Text variant="footnote" tone="secondary">{t('appointment.occurrences')}</Text>
              <View style={styles.chips}>{[2, 3, 4, 6, 8, 12].map((n) => <FilterChip key={n} label={String(n)} selected={count === n} onPress={() => setCount(n)} />)}</View>
            </View>
          ) : null}
        </Card>
      ) : null}

      <ClientPicker visible={pickClient} onClose={() => setPickClient(false)} businessId={m.business_id} country={m.country}
        onPick={(c) => { setClient(c); setPickClient(false); touched.current.services = false; touched.current.duration = false; touched.current.price = false; }} />
      <BottomSheet visible={pickDate} onClose={() => setPickDate(false)} title={t('appointment.date')}>
        <MonthCalendar month={month} onMonthChange={setMonth} selected={date} today={today} isDisabled={(d) => !isEdit && d < today}
          onSelect={(d) => { setDate(d); setTime(null); setPickDate(false); }} />
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  cap: { textTransform: 'capitalize' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  row2: { flexDirection: 'row', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
