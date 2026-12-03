import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Button, Card, Divider, ErrorState, Icon, IconButton, LoadingState, Screen, Text, useToast } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { defaultCalendarId, requestCalendarAccess, useCalendarSyncStore, writableCalendars } from '../calendarSync';
import { useFormat } from '../format';
import { useBusiness } from '../useBusiness';

/**
 * iPhone calendar sync settings (spec §7.6). One-way export of NAILFLOW appointments to a chosen
 * device calendar; nothing is read back from the device calendar.
 */
export function CalendarSyncScreen() {
  const m = useBusiness();
  const { t } = useFormat(m.timezone, m.currency);
  const { colors } = useTheme();
  const toast = useToast((s) => s.show);
  const { enabled, calendarId, setEnabled, setCalendarId } = useCalendarSyncStore();
  const [denied, setDenied] = useState(false);
  const calendars = useQuery({ queryKey: ['device-calendars'], queryFn: writableCalendars, enabled });

  const toggle = async (v: boolean) => {
    if (!v) { setEnabled(false); return; }
    try {
      if (!(await requestCalendarAccess())) { setDenied(true); return; }
      setDenied(false);
      if (!calendarId) setCalendarId(await defaultCalendarId());
      setEnabled(true);
      toast(t('calendarSync.enabled'));
    } catch (e) {
      toast(errorMessage(e, t), 'error');
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <IconButton icon="chevron-back" label={t('common.back')} onPress={() => router.back()} />
        <Text variant="title1" accessibilityRole="header">{t('calendarSync.title')}</Text>
      </View>
      <Card>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="bodyStrong">{t('calendarSync.toggle')}</Text>
            <Text variant="footnote" tone="secondary">{t('calendarSync.hint')}</Text>
          </View>
          <Switch value={enabled} onValueChange={(v) => void toggle(v)} accessibilityLabel={t('calendarSync.toggle')} />
        </View>
      </Card>
      {denied ? (
        <Card>
          <Text variant="body">{t('calendarSync.denied')}</Text>
          <Button title={t('calendarSync.openSettings')} variant="secondary" onPress={() => void Linking.openSettings()} />
        </Card>
      ) : null}
      {enabled ? (
        calendars.isPending ? <LoadingState /> : calendars.error ? <ErrorState message={errorMessage(calendars.error, t)} onRetry={() => void calendars.refetch()} /> : (
          <>
            <Text variant="subhead" tone="secondary">{t('calendarSync.chooseCalendar')}</Text>
            <Card padded={false}>
              {calendars.data.map((c, i) => (
                <View key={c.id}>
                  {i > 0 ? <Divider /> : null}
                  <Pressable style={styles.calendar} accessibilityRole="radio" accessibilityState={{ checked: c.id === calendarId }}
                    accessibilityLabel={c.title} onPress={() => setCalendarId(c.id)}>
                    <View style={[styles.dot, { backgroundColor: c.color ?? colors.primary }]} />
                    <View style={styles.flex}>
                      <Text variant="body">{c.title}</Text>
                      {c.source ? <Text variant="footnote" tone="secondary">{c.source}</Text> : null}
                    </View>
                    {c.id === calendarId ? <Icon name="checkmark" color={colors.primary} /> : null}
                  </Pressable>
                </View>
              ))}
            </Card>
          </>
        )
      ) : null}
      <Text variant="footnote" tone="secondary">{t('calendarSync.oneWay')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  calendar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 52 },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
