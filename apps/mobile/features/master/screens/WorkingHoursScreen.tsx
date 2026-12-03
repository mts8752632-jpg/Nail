import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, ErrorState, IconButton, LoadingState, Screen, Text, TimePicker, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useSetWorkingHours, useWorkingHours } from '../api';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';

type Range = { start: string; end: string };
type Week = Record<number, Range[]>;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const DEFAULT_RANGE: Range = { start: '10:00', end: '18:00' };
const hhmm = (t: string) => t.slice(0, 5);
const toMin = (t: string) => { const [h = 0, m = 0] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
/** A new interval starting where the last one ends (2 h long, clamped to the end of the day). */
export function nextRange(ranges: Range[]): Range {
  const last = ranges[ranges.length - 1];
  const start = last ? Math.min(toMin(last.end), 23 * 60) : toMin(DEFAULT_RANGE.start);
  return { start: fromMin(start), end: fromMin(Math.min(start + 120, 23 * 60 + 55)) };
}

/** Validates one day: every range ends after it starts and ranges do not overlap (mirrors NF_HOURS_OVERLAP). */
export function dayIsValid(ranges: Range[]): boolean {
  const sorted = [...ranges].sort((a, b) => toMin(a.start) - toMin(b.start));
  return sorted.every((r, i) => toMin(r.end) > toMin(r.start) && (i === 0 || toMin(r.start) >= toMin(sorted[i - 1]!.end)));
}

/** Working Hours (spec §7.4): weekly template with several intervals per day (e.g. a lunch break between them). */
export function WorkingHoursScreen() {
  const m = useBusiness();
  const { t } = useFormat(m.timezone, m.currency);
  const { i18n } = useTranslation();
  const toast = useToast((s) => s.show);
  const q = useWorkingHours(m.member_id);
  const save = useSetWorkingHours();
  const [week, setWeek] = useState<Week>({});

  useEffect(() => {
    if (!q.data) return;
    const w: Week = {};
    for (const r of q.data) (w[r.weekday] ??= []).push({ start: hhmm(r.start_time), end: hhmm(r.end_time) });
    setWeek(w);
  }, [q.data]);

  const invalid = useMemo(() => WEEKDAYS.filter((d) => !dayIsValid(week[d] ?? [])), [week]);
  const dayName = (d: number) => new Intl.DateTimeFormat(i18n.language, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, d)));

  const setDay = (d: number, ranges: Range[]) => setWeek((w) => ({ ...w, [d]: ranges }));
  const submit = () => {
    if (invalid.length) return toast(t('errors.NF_HOURS_OVERLAP'), 'error');
    const hours = WEEKDAYS.flatMap((d) => (week[d] ?? []).map((r) => ({ weekday: d, start: r.start, end: r.end })));
    save.mutate({ staffId: m.member_id, hours }, { onSuccess: () => { toast(t('common.saved')); router.back(); }, onError: (e) => toast(errorMessage(e, t), 'error') });
  };

  if (q.isPending) return <Screen scroll={false}><LoadingState /></Screen>;
  if (q.error) return <Screen scroll={false}><ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /></Screen>;

  return (
    <Screen footer={<Button title={t('common.save')} onPress={submit} loading={save.isPending} disabled={!m.has_access} />}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title1" accessibilityRole="header">{t('schedule.hoursTitle')}</Text>
      </View>
      <Text variant="footnote" tone="secondary">{t('schedule.hoursHint', { tz: m.timezone })}</Text>
      {WEEKDAYS.map((d) => {
        const ranges = week[d] ?? [];
        const on = ranges.length > 0;
        return (
          <Card key={d}>
            <View style={styles.row}>
              <Text variant="bodyStrong" style={styles.flex}>{dayName(d)}</Text>
              <Text variant="footnote" tone="secondary">{on ? t('schedule.working') : t('schedule.dayOff')}</Text>
              <Switch value={on} onValueChange={(v) => setDay(d, v ? [DEFAULT_RANGE] : [])} accessibilityLabel={dayName(d)} />
            </View>
            {ranges.map((r, i) => (
              <View key={i} style={styles.range}>
                <View style={styles.flex}><TimePicker label={t('schedule.from')} value={r.start} onChange={(v) => setDay(d, ranges.map((x, j) => (j === i ? { ...x, start: v } : x)))} /></View>
                <View style={styles.flex}><TimePicker label={t('schedule.to')} value={r.end} onChange={(v) => setDay(d, ranges.map((x, j) => (j === i ? { ...x, end: v } : x)))} /></View>
                <IconButton icon="remove-circle-outline" label={t('schedule.removeInterval')} onPress={() => setDay(d, ranges.filter((_, j) => j !== i))} />
              </View>
            ))}
            {on ? (
              <Button title={t('schedule.addInterval')} variant="ghost" size="md"
                onPress={() => setDay(d, [...ranges, nextRange(ranges)])} />
            ) : null}
            {invalid.includes(d) ? <Text variant="footnote" tone="danger">{t('errors.NF_HOURS_OVERLAP')}</Text> : null}
          </Card>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  range: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8 },
});
