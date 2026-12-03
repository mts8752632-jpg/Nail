import { durationMinutes, formatPhone, parseMoneyInput, minorDigits } from '@nailflow/shared';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import {
  Avatar, BottomSheet, Button, Card, Divider, ErrorState, FilterChip, IconButton, ListRow, LoadingState, Screen, SectionHeader, StatusBadge, Text,
  TextField, useToast,
} from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { useAppointment, useChangeStatus, useCompleteVisit } from '../api';
import { STATUS_TONE, useFormat } from '../format';
import type { PaymentMethod } from '../types';
import { useBusiness } from '../useBusiness';
import { useDeviceSync } from '../useDeviceSync';

const METHODS: PaymentMethod[] = ['cash', 'card', 'transfer', 'online', 'other'];
const toInput = (minor: number, currency: string) => (minor / 10 ** minorDigits(currency)).toFixed(minorDigits(currency)).replace('.', ',');

/** Appointment Details (spec §7.3): status actions, «Сегодняшняя клиентка» card, history, repeat, iPhone calendar. */
export function AppointmentDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const { colors } = useTheme();
  const toast = useToast((s) => s.show);
  const deviceSync = useDeviceSync();
  const q = useAppointment(id);
  const status = useChangeStatus();
  const complete = useCompleteVisit();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [completeOpen, setCompleteOpen] = useState(false);
  const [paidAmount, setPaidAmount] = useState('');
  const [tip, setTip] = useState('');
  const [method, setMethod] = useState<PaymentMethod | null>('card');
  const [visitNote, setVisitNote] = useState('');

  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const a = q.data;
  const name = [a.client.first_name, a.client.last_name].filter(Boolean).join(' ');
  const open = ['active', 'confirmed', 'reschedule_requested'].includes(a.status);
  const started = Date.parse(a.starts_at) <= Date.now() + 3600_000;
  const past = Date.parse(a.starts_at) <= Date.now();
  const canEdit = m.has_access;

  const change = (s: 'confirmed' | 'cancelled' | 'no_show' | 'active', r?: string) =>
    status.mutate({ id: a.id, status: s, reason: r }, {
      onSuccess: () => { toast(t('appointment.statusChanged', { status: f.status(s) })); void deviceSync(a.id, m.timezone); setCancelOpen(false); },
      onError: (e) => toast(errorMessage(e, t), 'error'),
    });

  const finish = () => {
    const price = paidAmount.trim() ? parseMoneyInput(paidAmount, a.currency) : a.price_minor;
    const tipMinor = tip.trim() ? parseMoneyInput(tip, a.currency) : 0;
    if (price === null || tipMinor === null) return toast(t('validation.amount'), 'error');
    complete.mutate({ id: a.id, priceMinor: price, paymentMethod: method, tipMinor, note: visitNote.trim() || null }, {
      onSuccess: () => { setCompleteOpen(false); toast(t('appointment.completed')); },
      onError: (e) => toast(errorMessage(e, t), 'error'),
    });
  };

  const p = a.preferences;
  return (
    <Screen>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title2" accessibilityRole="header" style={styles.flex}>{t('appointment.detailsTitle')}</Text>
        {open && canEdit ? <IconButton icon="create-outline" label={t('appointment.edit')} onPress={() => router.push({ pathname: '/(master)/appointment/[id]/edit', params: { id: a.id } })} /> : null}
      </View>

      <Card>
        <Text variant="title3" style={styles.cap}>{f.date(a.starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
        <Text variant="title1" style={styles.tabular}>{`${f.time(a.starts_at)} – ${f.time(a.ends_at)}`}</Text>
        <Text variant="footnote" tone="secondary">{`${f.duration(durationMinutes(a.starts_at, a.ends_at))} · ${f.money(a.price_minor)}${a.payment_status === 'paid' ? ` · ${t('appointment.paid')}` : ''}`}</Text>
        <View style={{ marginTop: 8 }}><StatusBadge label={f.status(a.status)} tone={STATUS_TONE[a.status]} /></View>
        {a.reschedule_note ? <Text variant="callout" tone="warning" style={{ marginTop: 8 }}>{t('appointment.rescheduleNote', { note: a.reschedule_note })}</Text> : null}
        {a.cancellation_reason ? <Text variant="callout" tone="secondary" style={{ marginTop: 8 }}>{t('appointment.cancelReason', { reason: a.cancellation_reason })}</Text> : null}
        {a.allow_overlap ? <Text variant="footnote" tone="warning" style={{ marginTop: 4 }}>{t('appointment.overlapAllowed')}</Text> : null}
      </Card>

      {/* «Сегодняшняя клиентка» (spec §8.2) */}
      <Card onPress={() => router.push(`/(master)/client/${a.client.id}`)} accessibilityLabel={name}>
        <View style={styles.row}>
          <Avatar name={name} />
          <View style={styles.flex}>
            <Text variant="bodyStrong">{name}</Text>
            {a.client.phone ? <Text variant="footnote" tone="secondary">{formatPhone(a.client.phone)}</Text> : null}
          </View>
        </View>
        {p || a.client.important_note ? (
          <View style={[styles.prefs, { backgroundColor: colors.accentSoft }]}>
            <Text variant="caption" tone="secondary">{t('appointment.todaysClient')}</Text>
            {p?.drink ? <Text variant="callout">{`☕ ${[p.drink, p.drink_preparation].filter(Boolean).join(', ')}`}</Text> : null}
            {p?.colors?.length ? <Text variant="callout">{`🎨 ${p.colors.map((c) => t(`prefs.color.${c}`, { defaultValue: c })).join(', ')}`}</Text> : null}
            {p?.nail_shapes?.length ? <Text variant="callout">{`💅 ${p.nail_shapes.map((c) => t(`prefs.shape.${c}`, { defaultValue: c })).join(', ')}`}</Text> : null}
            {p?.no_movies ? <Text variant="callout">{`🎬 ${t('prefs.noMovies')}`}</Text> : p?.movie_preference ? <Text variant="callout">{`🎬 ${p.movie_preference}`}</Text> : null}
            {p?.conversation && p.conversation !== 'no_preference' ? <Text variant="callout">{`💬 ${t(`prefs.conversation.${p.conversation}`)}`}</Text> : null}
            {a.client.important_note ? <Text variant="callout" tone="warning">{`⚠︎ ${a.client.important_note}`}</Text> : null}
          </View>
        ) : null}
      </Card>

      <SectionHeader title={t('appointment.services')} />
      <Card>
        {a.services.length === 0 ? <Text tone="secondary">{t('appointment.noService')}</Text> : a.services.map((s, i) => (
          <View key={`${s.service_id}-${i}`}>
            {i > 0 ? <Divider /> : null}
            <ListRow title={s.name} subtitle={f.duration(s.duration_minutes)} value={f.money(s.price_minor)} />
          </View>
        ))}
        {a.note ? <><Divider /><Text variant="callout" style={{ paddingVertical: 8 }}>{a.note}</Text></> : null}
        {a.client_comment ? <><Divider /><Text variant="callout" tone="secondary" style={{ paddingVertical: 8 }}>{t('appointment.clientComment', { comment: a.client_comment })}</Text></> : null}
      </Card>

      {canEdit ? (
        <View style={styles.actions}>
          {open && a.status !== 'confirmed' ? <Button title={t('appointment.confirm')} icon="checkmark" onPress={() => change('confirmed')} loading={status.isPending} /> : null}
          {open && started ? (
            <Button title={t('appointment.complete')} icon="sparkles-outline" variant={a.status === 'confirmed' ? 'primary' : 'secondary'}
              onPress={() => { setPaidAmount(toInput(a.price_minor, a.currency)); setCompleteOpen(true); }} />
          ) : null}
          {open ? <Button title={t('appointment.reschedule')} icon="swap-horizontal-outline" variant="secondary"
            onPress={() => router.push({ pathname: '/(master)/appointment/[id]/edit', params: { id: a.id } })} /> : null}
          {(a.status === 'completed' || a.status === 'no_show' || a.status === 'cancelled') ? (
            <Button title={t('appointment.repeatBooking')} icon="repeat-outline" onPress={() => router.push({ pathname: '/(master)/appointment/new', params: { fromId: a.id } })} />
          ) : null}
          {open && past ? (
            <Button title={t('appointment.markNoShow')} variant="ghost" onPress={() => Alert.alert(t('appointment.markNoShow'), t('appointment.noShowConfirm'), [
              { text: t('common.cancel'), style: 'cancel' }, { text: t('appointment.markNoShow'), style: 'destructive', onPress: () => change('no_show') },
            ])} />
          ) : null}
          {a.status === 'completed' && Date.parse(a.ends_at) > Date.now() - 48 * 3600_000 && (m.role === 'owner' || m.role === 'admin') ? (
            <Button title={t('appointment.correctToNoShow')} variant="ghost" onPress={() => change('no_show')} />
          ) : null}
          {open ? <Button title={t('appointment.cancel')} variant="danger" onPress={() => { setReason(''); setCancelOpen(true); }} /> : null}
        </View>
      ) : null}

      <Card>
        {a.client.phone ? <ListRow icon="call-outline" title={t('appointment.call')} onPress={() => void Linking.openURL(`tel:${a.client.phone}`)} /> : null}
        {a.client.phone ? <><Divider /><ListRow icon="chatbubble-outline" title={t('appointment.sms')} onPress={() => void Linking.openURL(`sms:${a.client.phone}`)} /></> : null}
        {open ? <><Divider /><ListRow icon="calendar-number-outline" title={t('calendarSync.addThis')}
          onPress={async () => { if (await deviceSync(a.id, m.timezone, true)) toast(t('calendarSync.added')); }} /></> : null}
      </Card>

      <SectionHeader title={t('appointment.history')} />
      <Card>
        {a.history.map((h, i) => (
          <View key={i}>
            {i > 0 ? <Divider /> : null}
            <ListRow title={f.status(h.to)} subtitle={[t(`actor.${h.actor}`, { defaultValue: h.actor }), h.reason].filter(Boolean).join(' · ')}
              value={f.date(h.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} />
          </View>
        ))}
      </Card>

      <BottomSheet visible={cancelOpen} onClose={() => setCancelOpen(false)} title={t('appointment.cancelTitle')}>
        <View style={styles.sheet}>
          <TextField label={`${t('appointment.cancelReasonLabel')} (${t('common.optional')})`} value={reason} onChangeText={setReason} maxLength={500} />
          <Button title={t('appointment.cancel')} variant="danger" loading={status.isPending} onPress={() => change('cancelled', reason.trim() || undefined)} />
        </View>
      </BottomSheet>

      <BottomSheet visible={completeOpen} onClose={() => setCompleteOpen(false)} title={t('appointment.completeTitle')}>
        <View style={styles.sheet}>
          <TextField label={`${t('appointment.paidAmount')}, ${a.currency}`} value={paidAmount} onChangeText={setPaidAmount} keyboardType="decimal-pad" />
          <Text variant="subhead" tone="secondary">{t('appointment.paymentMethod')}</Text>
          <View style={styles.chips}>
            {METHODS.map((x) => <FilterChip key={x} label={t(`payment.${x}`)} selected={method === x} onPress={() => setMethod(x)} />)}
            <FilterChip label={t('payment.notPaid')} selected={method === null} onPress={() => setMethod(null)} />
          </View>
          {method ? <TextField label={`${t('appointment.tip')} (${t('common.optional')})`} value={tip} onChangeText={setTip} keyboardType="decimal-pad" /> : null}
          <TextField label={`${t('appointment.visitNote')} (${t('common.optional')})`} value={visitNote} onChangeText={setVisitNote} multiline maxLength={2000} />
          <Button title={t('appointment.completeConfirm')} loading={complete.isPending} onPress={finish} />
        </View>
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  cap: { textTransform: 'capitalize' },
  tabular: { fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  prefs: { marginTop: 12, padding: 12, borderRadius: 12, gap: 4 },
  actions: { gap: 10 },
  sheet: { gap: 12, paddingBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
