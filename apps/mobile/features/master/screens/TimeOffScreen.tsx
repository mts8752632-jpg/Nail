import { addDays, localDateKey, zonedToUtc, type DateKey } from '@nailflow/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import {
  BottomSheet, Button, Card, ChipGroup, EmptyState, ErrorState, IconButton, ListRow, LoadingState, MonthCalendar, Screen,
  SectionHeader, SegmentedControl, Text, TextField, TimePicker, useToast,
} from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import type { Tables } from '@/types/database';
import { useAddBlockedTime, useDeleteBlockedTime, useDeleteDayException, useSetDayException, useTimeOff } from '../api';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';

type Kind = Tables<'blocked_time'>['kind'];
const KINDS: Kind[] = ['vacation', 'break', 'personal', 'sick', 'other'];
const hhmm = (t: string | null) => (t ?? '').slice(0, 5);

/**
 * Builds the [starts_at, ends_at) of a blocked period in the BUSINESS time zone. An all-day period
 * covers the end date fully (ends at the next local midnight). Returns null when the range is empty.
 */
export function blockedRange(v: { from: DateKey; to: DateKey; allDay: boolean; startTime: string; endTime: string }, tz: string) {
  const start = zonedToUtc(v.from, v.allDay ? '00:00' : v.startTime, tz);
  const end = v.allDay ? zonedToUtc(addDays(v.to, 1), '00:00', tz) : zonedToUtc(v.to, v.endTime, tz);
  return end > start ? { starts_at: start.toISOString(), ends_at: end.toISOString() } : null;
}

/** Time off & date exceptions (spec §7.4–7.5): vacations, breaks, days off and special hours for one date. */
export function TimeOffScreen() {
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const toast = useToast((s) => s.show);
  const today = localDateKey(new Date(), m.timezone);
  const q = useTimeOff(m.business_id, m.member_id);
  const addBlocked = useAddBlockedTime();
  const delBlocked = useDeleteBlockedTime();
  const setException = useSetDayException();
  const delException = useDeleteDayException();
  const [sheet, setSheet] = useState<'blocked' | 'exception' | null>(null);

  // Blocked-time form
  const [kind, setKind] = useState<Kind>('vacation');
  const [allDay, setAllDay] = useState(true);
  const [edge, setEdge] = useState<'from' | 'to'>('from');
  const [from, setFrom] = useState<DateKey>(today);
  const [to, setTo] = useState<DateKey>(today);
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('14:00');
  const [reason, setReason] = useState('');
  const [month, setMonth] = useState<DateKey>(today);
  // Exception form
  const [exDate, setExDate] = useState<DateKey>(today);
  const [exClosed, setExClosed] = useState(true);
  const [exStart, setExStart] = useState('10:00');
  const [exEnd, setExEnd] = useState('16:00');
  const [exNote, setExNote] = useState('');

  const openBlocked = () => { setKind('vacation'); setAllDay(true); setEdge('from'); setFrom(today); setTo(today); setReason(''); setMonth(today); setSheet('blocked'); };
  const openException = () => { setExDate(today); setExClosed(true); setExNote(''); setMonth(today); setSheet('exception'); };

  const pickDate = (d: DateKey) => {
    if (edge === 'from') { setFrom(d); if (d > to) setTo(d); setEdge('to'); } else if (d < from) { setFrom(d); } else setTo(d);
  };

  const submitBlocked = () => {
    const range = blockedRange({ from, to, allDay, startTime, endTime }, m.timezone);
    if (!range) return toast(t('timeOff.invalidRange'), 'error');
    addBlocked.mutate({ business_id: m.business_id, staff_member_id: m.member_id, kind, reason: reason.trim() || null, ...range }, {
      onSuccess: () => { setSheet(null); toast(t('common.saved')); },
      onError: (e) => toast(errorMessage(e, t), 'error'),
    });
  };
  const submitException = () => setException.mutate(
    { staffId: m.member_id, date: exDate, closed: exClosed, intervals: exClosed ? [] : [{ start: exStart, end: exEnd }], note: exNote.trim() || undefined },
    { onSuccess: () => { setSheet(null); toast(t('common.saved')); }, onError: (e) => toast(errorMessage(e, t), 'error') },
  );

  const confirmDelete = (onYes: () => void) => Alert.alert(t('timeOff.deleteTitle'), undefined, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.delete'), style: 'destructive', onPress: onYes },
  ]);

  const exceptionsByDate = new Map<string, Tables<'availability'>[]>();
  for (const e of q.data?.exceptions ?? []) exceptionsByDate.set(e.date, [...(exceptionsByDate.get(e.date) ?? []), e]);

  const blockedLabel = (b: Tables<'blocked_time'>) => {
    const sameDay = localDateKey(b.starts_at, m.timezone) === localDateKey(new Date(new Date(b.ends_at).getTime() - 1), m.timezone);
    const fullDays = f.time(b.starts_at) === '00:00' && f.time(b.ends_at) === '00:00';
    if (fullDays) {
      const last = localDateKey(new Date(new Date(b.ends_at).getTime() - 1), m.timezone);
      return sameDay ? f.day(last) : `${f.date(b.starts_at)} – ${f.day(last)}`;
    }
    return sameDay ? `${f.day(localDateKey(b.starts_at, m.timezone))}, ${f.time(b.starts_at)}–${f.time(b.ends_at)}`
      : `${f.date(b.starts_at)} ${f.time(b.starts_at)} – ${f.date(b.ends_at)} ${f.time(b.ends_at)}`;
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title1" accessibilityRole="header">{t('timeOff.title')}</Text>
      </View>
      <View style={styles.actions}>
        <Button title={t('timeOff.block')} icon="ban-outline" onPress={openBlocked} disabled={!m.has_access} style={styles.flex} />
        <Button title={t('timeOff.exception')} icon="calendar-outline" variant="secondary" onPress={openException} disabled={!m.has_access} style={styles.flex} />
      </View>
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : (
        <>
          <SectionHeader title={t('timeOff.blockedSection')} />
          {q.data.blocked.length === 0 ? <EmptyState icon="airplane-outline" title={t('timeOff.emptyBlocked')} /> : (
            <Card padded={false}>
              {q.data.blocked.map((b) => (
                <View key={b.id} style={styles.item}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{t(`timeOff.kind.${b.kind}`)}</Text>
                    <Text variant="footnote" tone="secondary">{blockedLabel(b)}</Text>
                    {b.reason ? <Text variant="footnote" tone="secondary">{b.reason}</Text> : null}
                  </View>
                  <IconButton icon="trash-outline" label={t('common.delete')} onPress={() => confirmDelete(() => delBlocked.mutate(b.id, { onError: (e) => toast(errorMessage(e, t), 'error') }))} />
                </View>
              ))}
            </Card>
          )}
          <SectionHeader title={t('timeOff.exceptionsSection')} />
          {exceptionsByDate.size === 0 ? <EmptyState icon="calendar-clear-outline" title={t('timeOff.emptyExceptions')} body={t('timeOff.exceptionsHint')} /> : (
            <Card padded={false}>
              {[...exceptionsByDate.entries()].map(([date, rows]) => (
                <View key={date} style={styles.item}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{f.day(date)}</Text>
                    <Text variant="footnote" tone="secondary">
                      {rows[0]?.is_closed ? t('schedule.dayOff') : rows.map((r) => `${hhmm(r.start_time)}–${hhmm(r.end_time)}`).join(', ')}
                    </Text>
                    {rows[0]?.note ? <Text variant="footnote" tone="secondary">{rows[0].note}</Text> : null}
                  </View>
                  <IconButton icon="trash-outline" label={t('common.delete')} onPress={() => confirmDelete(() => {
                    for (const r of rows) delException.mutate(r.id, { onError: (e) => toast(errorMessage(e, t), 'error') });
                  })} />
                </View>
              ))}
            </Card>
          )}
        </>
      )}

      <BottomSheet visible={sheet === 'blocked'} onClose={() => setSheet(null)} title={t('timeOff.block')}>
        <ChipGroup multiple={false} value={[kind]} onChange={(v) => v[0] && setKind(v[0])} options={KINDS.map((k) => ({ value: k, label: t(`timeOff.kind.${k}`) }))} />
        <View style={styles.row}>
          <Text variant="body" style={styles.flex}>{t('timeOff.allDay')}</Text>
          <Switch value={allDay} onValueChange={setAllDay} accessibilityLabel={t('timeOff.allDay')} />
        </View>
        <SegmentedControl value={edge} onChange={setEdge} options={[
          { value: 'from', label: `${t('schedule.from')}: ${f.day(from, { day: 'numeric', month: 'short' })}` },
          { value: 'to', label: `${t('schedule.to')}: ${f.day(to, { day: 'numeric', month: 'short' })}` },
        ]} />
        <MonthCalendar month={month} onMonthChange={setMonth} selected={edge === 'from' ? from : to} onSelect={pickDate} today={today} isDisabled={(d) => d < today} />
        {!allDay ? (
          <View style={styles.row}>
            <View style={styles.flex}><TimePicker label={t('schedule.from')} value={startTime} onChange={setStartTime} /></View>
            <View style={styles.flex}><TimePicker label={t('schedule.to')} value={endTime} onChange={setEndTime} /></View>
          </View>
        ) : null}
        <TextField label={`${t('timeOff.reason')} (${t('common.optional')})`} value={reason} onChangeText={setReason} maxLength={200} />
        <Button title={t('common.save')} onPress={submitBlocked} loading={addBlocked.isPending} />
      </BottomSheet>

      <BottomSheet visible={sheet === 'exception'} onClose={() => setSheet(null)} title={t('timeOff.exception')}>
        <Text variant="subhead" tone="secondary">{f.day(exDate)}</Text>
        <MonthCalendar month={month} onMonthChange={setMonth} selected={exDate} onSelect={setExDate} today={today} isDisabled={(d) => d < today} />
        <View style={styles.row}>
          <Text variant="body" style={styles.flex}>{t('timeOff.closedAllDay')}</Text>
          <Switch value={exClosed} onValueChange={setExClosed} accessibilityLabel={t('timeOff.closedAllDay')} />
        </View>
        {!exClosed ? (
          <View style={styles.row}>
            <View style={styles.flex}><TimePicker label={t('schedule.from')} value={exStart} onChange={setExStart} /></View>
            <View style={styles.flex}><TimePicker label={t('schedule.to')} value={exEnd} onChange={setExEnd} /></View>
          </View>
        ) : null}
        <TextField label={`${t('timeOff.note')} (${t('common.optional')})`} value={exNote} onChangeText={setExNote} maxLength={200} />
        <Button title={t('common.save')} onPress={submitException} loading={setException.isPending} />
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actions: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
});
