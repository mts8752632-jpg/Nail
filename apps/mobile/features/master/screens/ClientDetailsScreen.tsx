import { formatPhone } from '@nailflow/shared';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  Avatar, BottomSheet, Button, Card, Divider, ErrorState, FilterChip, IconButton, ListRow, LoadingState, Screen, SectionHeader, StatusBadge, Text,
  TextField, useToast,
} from '@/components/ui';
import { useMyContext } from '@/features/auth/api';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import {
  useAddHealthNote, useAddNote, useClientCard, useDeleteHealthNote, useDeleteNote, useDeleteVisitPhoto, useRecordClientConsent, useSignedPhotoUrls,
  useUploadVisitPhoto,
} from '../api';
import { AppointmentCard } from '../components/AppointmentCard';
import { useFormat } from '../format';
import type { VisitView } from '../types';
import { useBusiness } from '../useBusiness';

const NOTE_KINDS = ['general', 'nails', 'wish', 'important'] as const;
const HEALTH_KINDS = ['allergy', 'sensitivity', 'condition', 'other'] as const;

/** Client Details (spec §8.2): contacts, metrics, preferences, notes, health (consent-gated), visits & photos. */
export function ClientDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const { colors } = useTheme();
  const toast = useToast((s) => s.show);
  const me = useMyContext();
  const q = useClientCard(id);
  const addNote = useAddNote();
  const delNote = useDeleteNote();
  const consent = useRecordClientConsent();
  const addHealth = useAddHealthNote();
  const delHealth = useDeleteHealthNote();
  const upload = useUploadVisitPhoto();
  const delPhoto = useDeleteVisitPhoto();
  const [noteOpen, setNoteOpen] = useState<null | 'note' | 'health'>(null);
  const [noteKind, setNoteKind] = useState<string>('general');
  const [noteBody, setNoteBody] = useState('');
  const photoPaths = (q.data?.visits ?? []).flatMap((v) => v.photos.map((p) => p.storage_path));
  const urls = useSignedPhotoUrls(photoPaths);

  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;
  const { client: c, metrics: mt, preferences: p, health } = q.data;
  const name = [c.first_name, c.last_name].filter(Boolean).join(' ');
  const userId = me.data?.profile?.id ?? '';
  const canWrite = m.has_access;
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');

  const saveNote = () => {
    const body = noteBody.trim();
    if (!body) return;
    const done = { onSuccess: () => { setNoteOpen(null); setNoteBody(''); }, onError: onErr };
    if (noteOpen === 'health') addHealth.mutate({ business_id: m.business_id, client_id: c.id, kind: noteKind as (typeof HEALTH_KINDS)[number], body, author_id: userId }, done);
    else addNote.mutate({ business_id: m.business_id, client_id: c.id, kind: noteKind as (typeof NOTE_KINDS)[number], body, author_id: userId }, done);
  };

  const setHealthConsent = (granted: boolean) => Alert.alert(
    granted ? t('health.consentGrantTitle') : t('health.consentWithdrawTitle'),
    granted ? t('health.consentGrantBody') : t('health.consentWithdrawBody'),
    [{ text: t('common.cancel'), style: 'cancel' }, {
      text: granted ? t('health.consentGrant') : t('health.consentWithdraw'), style: granted ? 'default' : 'destructive',
      onPress: () => consent.mutate({ businessId: m.business_id, clientId: c.id, type: 'health_data', granted, userId }, { onError: onErr }),
    }],
  );

  const addPhoto = async (v: VisitView) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return toast(t('photos.noPermission'), 'error');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsMultipleSelection: true, selectionLimit: 6 });
    if (res.canceled) return;
    for (const asset of res.assets) {
      await upload.mutateAsync({ businessId: m.business_id, clientId: c.id, visitId: v.id, uri: asset.uri, mimeType: asset.mimeType ?? 'image/jpeg', userId })
        .catch(onErr);
    }
  };

  const metric = (label: string, value: string) => (
    <View style={[styles.metric, { backgroundColor: colors.surfaceMuted }]}>
      <Text variant="caption" tone="secondary" numberOfLines={1}>{label}</Text>
      <Text variant="bodyStrong" numberOfLines={1}>{value}</Text>
    </View>
  );

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <View style={styles.flex} />
        {canWrite ? <IconButton icon="create-outline" label={t('clients.editTitle')} onPress={() => router.push({ pathname: '/(master)/client/[id]/edit', params: { id: c.id } })} /> : null}
      </View>

      <View style={styles.center}>
        <Avatar name={name} size={72} />
        <Text variant="title1" align="center">{name}</Text>
        <View style={styles.chips}>
          {(mt?.segments ?? []).map((s) => <StatusBadge key={s} label={t(`segments.${s}`)} tone={s === 'lapsed' || s === 'no_show' ? 'warning' : 'accent'} />)}
          {q.data.has_app ? <StatusBadge label={t('clients.hasApp')} tone="success" /> : null}
        </View>
      </View>

      <View style={styles.row}>
        {canWrite ? <Button title={t('clients.book')} icon="add" size="md" style={styles.flex} onPress={() => router.push({ pathname: '/(master)/appointment/new', params: { clientId: c.id } })} /> : null}
        {c.phone ? <IconButton icon="call" variant="filled" label={t('appointment.call')} onPress={() => void Linking.openURL(`tel:${c.phone}`)} /> : null}
        {c.phone ? <IconButton icon="chatbubble" variant="filled" label={t('appointment.sms')} onPress={() => void Linking.openURL(`sms:${c.phone}`)} /> : null}
        {c.instagram ? <IconButton icon="logo-instagram" variant="filled" label="Instagram" onPress={() => void Linking.openURL(`https://instagram.com/${c.instagram}`)} /> : null}
      </View>

      {c.important_note ? (
        <Card style={{ backgroundColor: colors.warningSoft }}><Text variant="callout">{`⚠︎ ${c.important_note}`}</Text></Card>
      ) : null}

      {/* Metrics (spec §8.2 «Метрики клиентки») */}
      <SectionHeader title={t('clients.metrics')} />
      <View style={styles.metrics}>
        {metric(t('clients.m.visits'), String(mt?.visits_count ?? 0))}
        {metric(t('clients.m.avgCheck'), mt?.avg_check_minor != null ? f.money(mt.avg_check_minor) : '—')}
        {metric(t('clients.m.ltv'), f.money(mt?.total_paid_minor ?? 0))}
        {metric(t('clients.m.avgInterval'), mt?.avg_interval_days != null ? t('clients.m.days', { count: Math.round(mt.avg_interval_days) }) : '—')}
        {metric(t('clients.m.lastVisit'), mt?.last_visit_at ? f.date(mt.last_visit_at, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')}
        {metric(t('clients.m.cancellations'), String(mt?.cancellations ?? 0))}
        {metric(t('clients.m.noShows'), String(mt?.no_shows ?? 0))}
      </View>

      {/* Contacts */}
      <Card>
        {c.phone ? <ListRow icon="call-outline" title={formatPhone(c.phone)} /> : null}
        {c.email ? <><Divider /><ListRow icon="mail-outline" title={c.email} onPress={() => void Linking.openURL(`mailto:${c.email}`)} /></> : null}
        {c.instagram ? <><Divider /><ListRow icon="logo-instagram" title={`@${c.instagram}`} /></> : null}
        {c.birth_date ? <><Divider /><ListRow icon="gift-outline" title={t('clients.birthDate')} value={f.day(c.birth_date, { day: 'numeric', month: 'long', year: 'numeric' })} /></> : null}
        {c.communication_locale ? <><Divider /><ListRow icon="language-outline" title={t('clients.language')} value={t(`language.names.${c.communication_locale}`)} /></> : null}
        <Divider />
        <ListRow icon="time-outline" title={t('clients.addedOn')} value={f.date(c.created_at, { day: 'numeric', month: 'long', year: 'numeric' })} />
      </Card>

      {/* Preferences */}
      <SectionHeader title={t('prefs.title')} action={canWrite ? t('common.edit') : undefined} onAction={() => router.push({ pathname: '/(master)/client/[id]/preferences', params: { id: c.id } })} />
      <Card>
        {!p ? <Text tone="secondary">{t('prefs.empty')}</Text> : (
          <View style={{ gap: 6 }}>
            {p.services.length ? <Text variant="callout">{`${t('prefs.services')}: ${p.services.map((s) => t(`prefs.service.${s}`, { defaultValue: s })).join(', ')}`}</Text> : null}
            {p.nail_shapes.length ? <Text variant="callout">{`${t('prefs.shapes')}: ${p.nail_shapes.map((s) => t(`prefs.shape.${s}`, { defaultValue: s })).join(', ')}`}</Text> : null}
            {p.nail_length ? <Text variant="callout">{`${t('prefs.length')}: ${t(`prefs.len.${p.nail_length}`)}`}</Text> : null}
            {p.colors.length ? <Text variant="callout">{`${t('prefs.colors')}: ${p.colors.map((s) => t(`prefs.color.${s}`, { defaultValue: s })).join(', ')}`}</Text> : null}
            {p.favorite_polishes ? <Text variant="callout">{`${t('prefs.polishes')}: ${p.favorite_polishes}`}</Text> : null}
            {p.favorite_designs ? <Text variant="callout">{`${t('prefs.designs')}: ${p.favorite_designs}`}</Text> : null}
            {p.drink ? <Text variant="callout">{`☕ ${[p.drink, p.drink_preparation].filter(Boolean).join(', ')}`}</Text> : null}
            {p.no_movies ? <Text variant="callout">{`🎬 ${t('prefs.noMovies')}`}</Text> : p.movie_preference ? <Text variant="callout">{`🎬 ${p.movie_preference}`}</Text> : null}
            {p.conversation ? <Text variant="callout">{`💬 ${t(`prefs.conversation.${p.conversation}`)}`}</Text> : null}
            {p.extra ? <Text variant="callout">{p.extra}</Text> : null}
          </View>
        )}
      </Card>

      {/* Notes */}
      <SectionHeader title={t('notes.title')} action={canWrite ? t('notes.add') : undefined} onAction={() => { setNoteKind('general'); setNoteBody(''); setNoteOpen('note'); }} />
      {q.data.notes.length === 0 ? <Text variant="footnote" tone="secondary">{t('notes.empty')}</Text> : q.data.notes.map((n) => (
        <Card key={n.id}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text variant="caption" tone="secondary">{`${t(`notes.kind.${n.kind}`)} · ${f.date(n.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}`}</Text>
              <Text variant="callout">{n.body}</Text>
            </View>
            {canWrite ? <IconButton icon="trash-outline" label={t('notes.delete')} onPress={() => delNote.mutate(n.id, { onError: onErr })} /> : null}
          </View>
        </Card>
      ))}

      {/* Health — GDPR art. 9: separate consent, restricted access, erasable */}
      {health.can_access ? (
        <>
          <SectionHeader title={t('health.title')} action={canWrite && health.consent ? t('notes.add') : undefined}
            onAction={() => { setNoteKind('allergy'); setNoteBody(''); setNoteOpen('health'); }} />
          <Card>
            <Text variant="footnote" tone="secondary">{t('health.explainer')}</Text>
            {health.consent ? (
              <>
                {health.notes.length === 0 ? <Text variant="callout" tone="secondary" style={{ marginTop: 8 }}>{t('health.empty')}</Text> : health.notes.map((h) => (
                  <View key={h.id} style={[styles.row, { marginTop: 8 }]}>
                    <View style={styles.flex}>
                      <Text variant="caption" tone="danger">{t(`health.kind.${h.kind}`)}</Text>
                      <Text variant="callout">{h.body}</Text>
                    </View>
                    {canWrite ? <IconButton icon="trash-outline" label={t('notes.delete')} onPress={() => delHealth.mutate(h.id, { onError: onErr })} /> : null}
                  </View>
                ))}
                {canWrite ? <Button title={t('health.consentWithdraw')} variant="ghost" size="md" onPress={() => setHealthConsent(false)} /> : null}
              </>
            ) : canWrite ? (
              <Button title={t('health.consentGrant')} variant="secondary" size="md" style={{ marginTop: 8 }} onPress={() => setHealthConsent(true)} loading={consent.isPending} />
            ) : null}
          </Card>
        </>
      ) : null}

      {/* Upcoming */}
      {q.data.upcoming.length ? <SectionHeader title={t('clients.upcoming')} /> : null}
      {q.data.upcoming.map((a) => <AppointmentCard key={a.id} a={a} timezone={m.timezone} showPreferences={false} onPress={() => router.push(`/(master)/appointment/${a.id}`)} />)}

      {/* Visit history (spec §8.2 «История посещений») */}
      <SectionHeader title={t('visits.title')} />
      {q.data.visits.length === 0 ? <Text variant="footnote" tone="secondary">{t('visits.empty')}</Text> : q.data.visits.map((v) => (
        <Card key={v.id} onPress={v.appointment_id ? () => router.push(`/(master)/appointment/${v.appointment_id}`) : undefined} accessibilityLabel={v.service_summary}>
          <View style={styles.row}>
            <Text variant="bodyStrong" style={[styles.flex, styles.cap]}>{f.date(v.visited_at, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</Text>
            <Text variant="subhead">{f.money(v.price_minor)}</Text>
          </View>
          <Text variant="footnote" tone="secondary">{`${v.service_summary} · ${f.duration(v.duration_minutes)}`}</Text>
          {v.status ? <View style={{ marginTop: 6 }}><StatusBadge label={f.status(v.status)} tone="accent" /></View> : null}
          {v.master_note ? <Text variant="callout" style={{ marginTop: 6 }}>{v.master_note}</Text> : null}
          {v.next_appointment_at ? <Text variant="caption" tone="secondary" style={{ marginTop: 6 }}>{t('visits.next', { date: f.date(v.next_appointment_at, { day: 'numeric', month: 'short' }) })}</Text> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
            {v.photos.map((ph) => (
              <Pressable key={ph.id} accessibilityRole="imagebutton" accessibilityLabel={t('photos.photo')}
                onLongPress={canWrite ? () => Alert.alert(t('photos.deleteTitle'), undefined, [
                  { text: t('common.cancel'), style: 'cancel' },
                  { text: t('photos.delete'), style: 'destructive', onPress: () => delPhoto.mutate({ id: ph.id, path: ph.storage_path }, { onError: onErr }) },
                ]) : undefined}>
                <Image source={urls.data?.[ph.storage_path] ? { uri: urls.data[ph.storage_path] ?? undefined } : undefined} style={[styles.photo, { backgroundColor: colors.surfaceMuted }]} contentFit="cover" />
              </Pressable>
            ))}
            {canWrite ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('photos.add')} onPress={() => void addPhoto(v)}
                style={[styles.photo, styles.addPhoto, { borderColor: colors.border }]}>
                {upload.isPending ? <LoadingState /> : <Text variant="title2" tone="secondary">+</Text>}
              </Pressable>
            ) : null}
          </ScrollView>
        </Card>
      ))}

      <BottomSheet visible={noteOpen !== null} onClose={() => setNoteOpen(null)} title={noteOpen === 'health' ? t('health.addTitle') : t('notes.addTitle')}>
        <View style={{ gap: 12, paddingBottom: 8 }}>
          <View style={styles.chips}>
            {(noteOpen === 'health' ? HEALTH_KINDS : NOTE_KINDS).map((k) => (
              <FilterChip key={k} label={t(noteOpen === 'health' ? `health.kind.${k}` : `notes.kind.${k}`)} selected={noteKind === k} onPress={() => setNoteKind(k)} />
            ))}
          </View>
          <TextField label={t('notes.text')} value={noteBody} onChangeText={setNoteBody} multiline maxLength={noteOpen === 'health' ? 2000 : 4000} autoFocus />
          <Button title={t('common.save')} onPress={saveNote} loading={addNote.isPending || addHealth.isPending} disabled={!noteBody.trim()} />
        </View>
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  cap: { textTransform: 'capitalize' },
  center: { alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexBasis: '31%', flexGrow: 1, padding: 10, borderRadius: 12, gap: 2 },
  photos: { gap: 8, marginTop: 10 },
  photo: { width: 84, height: 84, borderRadius: 12 },
  addPhoto: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
});
