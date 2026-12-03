import { addDays, freeWindows, localDateKey, monthGrid, startOfMonth, weekDays, type DateKey } from '@nailflow/shared';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  CalendarCell, Card, EmptyState, ErrorState, Icon, IconButton, LoadingState, MonthCalendar, Screen, SegmentedControl, Text,
} from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { useCalendar } from '../api';
import { AppointmentCard } from '../components/AppointmentCard';
import { useFormat } from '../format';
import type { CalendarData } from '../types';
import { useBusiness } from '../useBusiness';

type View3 = 'day' | 'week' | 'month';
const BLOCKING = new Set(['active', 'confirmed', 'reschedule_requested']);

type DayItem =
  | { kind: 'appointment'; start: number; a: CalendarData['appointments'][number] }
  | { kind: 'blocked'; start: number; end: number; label: string }
  | { kind: 'free'; start: number; end: number };

/** Builds the day agenda: appointments, breaks/vacations and free windows inside working hours (spec §7.1). */
function dayAgenda(data: CalendarData, day: DateKey, staffId: string, blockedLabel: (k: string) => string): { items: DayItem[]; closed: boolean; note: string | null; working: boolean } {
  const tz = data.timezone;
  const appts = data.appointments.filter((a) => a.staff_member_id === staffId && localDateKey(a.starts_at, tz) === day);
  const work = data.work.filter((w) => w.staff_member_id === staffId && w.day === day).map((w) => ({ start: Date.parse(w.starts_at), end: Date.parse(w.ends_at) }));
  // Blocked periods (vacations can span days) touching this local date.
  const blocked = data.blocked.filter((b) => b.staff_member_id === staffId && localDateKey(b.starts_at, tz) <= day && localDateKey(new Date(Date.parse(b.ends_at) - 1), tz) >= day);
  const busy = [
    ...appts.filter((a) => BLOCKING.has(a.status)).map((a) => ({ start: Date.parse(a.starts_at), end: Date.parse(a.ends_at) })),
    ...blocked.map((b) => ({ start: Date.parse(b.starts_at), end: Date.parse(b.ends_at) })),
  ];
  const exception = data.exceptions.find((x) => x.staff_member_id === staffId && x.date === day);
  const items: DayItem[] = [
    ...appts.map((a) => ({ kind: 'appointment' as const, start: Date.parse(a.starts_at), a })),
    ...blocked.map((b) => ({ kind: 'blocked' as const, start: Date.parse(b.starts_at), end: Date.parse(b.ends_at), label: b.reason || blockedLabel(b.kind) })),
    // Free windows ≥ 30 min, only from the next quarter hour onwards.
    ...freeWindows(work, busy, 30)
      .map((w) => ({ kind: 'free' as const, start: Math.max(w.start, Math.ceil(Date.now() / 900_000) * 900_000), end: w.end }))
      .filter((w) => w.end - w.start >= 30 * 60_000),
  ].sort((x, y) => x.start - y.start);
  return { items, closed: !!exception?.is_closed, note: exception?.note ?? null, working: work.length > 0 };
}

export function CalendarScreen() {
  const m = useBusiness();
  const f = useFormat(m.timezone, m.currency);
  const { t } = f;
  const { colors } = useTheme();
  const today = localDateKey(new Date(), m.timezone);
  const [view, setView] = useState<View3>('day');
  const [selected, setSelected] = useState<DateKey>(today);
  const [month, setMonth] = useState<DateKey>(startOfMonth(today));
  const week = weekDays(selected);
  const grid = monthGrid(month);
  const [from, to] = view === 'month' ? [grid[0]!.date, grid[41]!.date] : [week[0]!, week[6]!];
  const q = useCalendar(m.business_id, from, to, m.role === 'master' ? m.member_id : null);
  const staffId = m.member_id;

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const a of q.data?.appointments ?? []) {
      if (a.status === 'cancelled') continue;
      const k = localDateKey(a.starts_at, m.timezone);
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [q.data, m.timezone]);

  const newAt = (startMs?: number) => {
    const params = startMs ? { date: localDateKey(new Date(startMs), m.timezone), time: f.time(new Date(startMs).toISOString()) } : { date: selected };
    router.push({ pathname: '/(master)/appointment/new', params });
  };

  const header = (
    <View style={styles.header}>
      <Text variant="title1" accessibilityRole="header" style={styles.flex}>{t('tabs.calendar')}</Text>
      {selected !== today || (view === 'month' && month !== startOfMonth(today)) ? (
        <Pressable accessibilityRole="button" onPress={() => { setSelected(today); setMonth(startOfMonth(today)); }} style={styles.todayBtn}>
          <Text variant="subhead" tone="accent">{t('common.today')}</Text>
        </Pressable>
      ) : null}
      <IconButton icon="add-circle" label={t('dashboard.newAppointment')} disabled={!m.has_access} onPress={() => newAt()} />
    </View>
  );

  const weekStrip = (
    <View style={styles.weekRow}>
      <IconButton icon="chevron-back" label={t('calendar.prevWeek')} onPress={() => setSelected(addDays(selected, -7))} />
      {week.map((d) => (
        <View key={d} style={styles.flex}>
          <Text variant="caption" tone="tertiary" align="center" style={styles.cap}>{f.day(d, { weekday: 'short' })}</Text>
          <CalendarCell label={String(Number(d.slice(8)))} selected={d === selected} today={d === today} dots={counts[d] ?? 0}
            onPress={() => { setSelected(d); }} accessibilityLabel={f.day(d)} />
        </View>
      ))}
      <IconButton icon="chevron-forward" label={t('calendar.nextWeek')} onPress={() => setSelected(addDays(selected, 7))} />
    </View>
  );

  const renderDay = (day: DateKey, compact: boolean) => {
    if (!q.data) return null;
    const ag = dayAgenda(q.data, day, staffId, (k) => t(`timeOff.kind.${k}`));
    if (ag.closed || (!ag.working && ag.items.length === 0)) {
      return (
        <Card key={`off-${day}`}>
          <View style={styles.inline}>
            <Icon name="moon-outline" size={18} color={colors.secondary} />
            <Text variant="callout" tone="secondary">{ag.note ?? t('calendar.dayOff')}</Text>
          </View>
        </Card>
      );
    }
    if (ag.items.length === 0) return <Text key={`empty-${day}`} variant="footnote" tone="tertiary">{t('calendar.fullyBooked')}</Text>;
    return ag.items.map((it) => {
      if (it.kind === 'appointment') {
        return <AppointmentCard key={it.a.id} a={it.a} timezone={m.timezone} showPreferences={!compact} onPress={() => router.push(`/(master)/appointment/${it.a.id}`)} />;
      }
      const range = `${f.time(new Date(it.start).toISOString())}–${f.time(new Date(it.end).toISOString())}`;
      if (it.kind === 'blocked') {
        return (
          <View key={`b-${it.start}`} style={[styles.band, { backgroundColor: colors.surfaceMuted }]}>
            <Icon name="cafe-outline" size={16} color={colors.secondary} />
            <Text variant="footnote" tone="secondary">{`${range} · ${it.label}`}</Text>
          </View>
        );
      }
      return (
        <Pressable key={`f-${it.start}`} accessibilityRole="button" accessibilityLabel={t('calendar.freeWindowA11y', { range })}
          disabled={!m.has_access} onPress={() => newAt(it.start)}
          style={({ pressed }) => [styles.band, styles.free, { borderColor: colors.accent, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="add" size={16} color={colors.accent} />
          <Text variant="footnote" tone="accent">{`${range} · ${t('calendar.free', { duration: f.duration(Math.round((it.end - it.start) / 60000)) })}`}</Text>
        </Pressable>
      );
    });
  };

  return (
    <Screen edges={['top']} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {header}
      <SegmentedControl<View3> value={view} onChange={setView}
        options={[{ value: 'day', label: t('calendar.day') }, { value: 'week', label: t('calendar.week') }, { value: 'month', label: t('calendar.month') }]} />
      {view !== 'month' ? weekStrip : (
        <MonthCalendar month={month} onMonthChange={setMonth} selected={selected} today={today} counts={counts}
          onSelect={(d) => { setSelected(d); setView('day'); }} />
      )}
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : null}
      {q.data && view === 'day' ? (
        <>
          <Text variant="title3" style={styles.cap}>{f.day(selected)}</Text>
          {renderDay(selected, false)}
        </>
      ) : null}
      {q.data && view === 'week' ? week.map((d) => (
        <View key={d} style={styles.section}>
          <Text variant="subhead" tone={d === today ? 'accent' : 'secondary'} style={styles.cap}>{f.day(d)}</Text>
          {renderDay(d, true)}
        </View>
      )) : null}
      {q.data && view === 'month' && Object.keys(counts).length === 0 ? (
        <EmptyState icon="calendar-clear-outline" title={t('calendar.emptyMonth')} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  cap: { textTransform: 'capitalize' },
  todayBtn: { paddingHorizontal: 8, minHeight: 44, justifyContent: 'center' },
  weekRow: { flexDirection: 'row', alignItems: 'flex-end' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  band: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44, borderRadius: 12 },
  free: { borderWidth: 1, borderStyle: 'dashed' },
  section: { gap: 8 },
});
