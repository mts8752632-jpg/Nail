import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/useTheme';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';

const toDate = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d;
};
const toHHMM = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * Time Picker (spec §4.3). Works with local wall-clock 'HH:mm' strings; the caller converts to an
 * instant in the BUSINESS time zone, so the device time zone never leaks into appointments.
 */
export function TimePicker({ label, value, onChange, minuteInterval = 5 }: { label: string; value: string; onChange: (v: string) => void; minuteInterval?: 1 | 5 | 10 | 15 | 30 }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const show = () => { setDraft(value); setOpen(true); };
  return (
    <View style={styles.wrap}>
      <Text variant="subhead" tone="secondary">{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={show}
        style={[styles.field, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}>
        <Text variant="body" style={{ flex: 1, fontVariant: ['tabular-nums'] }}>{value}</Text>
        <Icon name="time-outline" size={20} color={colors.secondary} />
      </Pressable>
      {Platform.OS === 'android' ? (
        open ? (
          <DateTimePicker mode="time" is24Hour value={toDate(value)} minuteInterval={minuteInterval}
            onChange={(e, d) => { setOpen(false); if (e.type === 'set' && d) onChange(toHHMM(d)); }} />
        ) : null
      ) : (
        <BottomSheet visible={open} onClose={() => setOpen(false)} title={label}>
          <DateTimePicker mode="time" display="spinner" is24Hour value={toDate(draft)} minuteInterval={minuteInterval}
            onChange={(_e, d) => d && setDraft(toHHMM(d))} />
          <Button title={t('common.done')} onPress={() => { onChange(draft); setOpen(false); }} />
        </BottomSheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, flex: 1 },
  field: { borderWidth: 1, minHeight: 50, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
});
