import { StyleSheet, View } from 'react-native';
import { addMonths, monthGrid, type DateKey } from '@nailflow/shared';
import { useTranslation } from 'react-i18next';
import { intlLocale } from '@nailflow/shared';
import { CalendarCell } from './CalendarCell';
import { IconButton } from './IconButton';
import { Text } from './Text';

const weekdayLabels = (locale: string) =>
  Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(Date.UTC(2027, 0, 4 + i))));

/** Month grid used as the Date Picker and the Calendar Month view. */
export function MonthCalendar({ month, onMonthChange, selected, onSelect, today, counts, isDisabled }: {
  month: DateKey; onMonthChange: (m: DateKey) => void; selected?: DateKey | null; onSelect: (d: DateKey) => void;
  today: DateKey; counts?: Record<DateKey, number>; isDisabled?: (d: DateKey) => boolean;
}) {
  const { t, i18n } = useTranslation();
  const grid = monthGrid(month);
  const title = new Intl.DateTimeFormat(intlLocale(i18n.language), { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month.slice(0, 7)}-15T12:00:00Z`));
  const fmtDay = (d: DateKey) => new Intl.DateTimeFormat(intlLocale(i18n.language), { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('calendar.prevMonth')} onPress={() => onMonthChange(addMonths(month, -1))} />
        <Text variant="title3" style={styles.title}>{title}</Text>
        <IconButton icon="chevron-forward" label={t('calendar.nextMonth')} onPress={() => onMonthChange(addMonths(month, 1))} />
      </View>
      <View style={styles.row}>
        {weekdayLabels(i18n.language).map((w, i) => <Text key={i} variant="caption" tone="tertiary" align="center" style={styles.wd}>{w}</Text>)}
      </View>
      {Array.from({ length: 6 }, (_, r) => (
        <View key={r} style={styles.row}>
          {grid.slice(r * 7, r * 7 + 7).map((c) => (
            <CalendarCell key={c.date} label={String(Number(c.date.slice(8)))} selected={c.date === selected} today={c.date === today}
              muted={!c.inMonth} disabled={isDisabled?.(c.date)} dots={counts?.[c.date] ?? 0} onPress={() => onSelect(c.date)}
              accessibilityLabel={`${fmtDay(c.date)}${counts?.[c.date] ? `, ${t('calendar.appointmentsCount', { count: counts[c.date] })}` : ''}`} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4 },
  header: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center', textTransform: 'capitalize' },
  row: { flexDirection: 'row' },
  wd: { flex: 1 },
});
