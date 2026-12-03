import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import type { AppLocale } from '@nailflow/shared';
import { Button, Icon, Screen, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { setAppLocale } from '@/lib/i18n';
import { usePreferencesStore } from '@/store/preferences';

const OPTIONS: { value: AppLocale | null; label: string }[] = [
  { value: null, label: '' },
  { value: 'pl', label: 'Polski' },
  { value: 'en', label: 'English' },
  { value: 'uk', label: 'Українська' },
  { value: 'ru', label: 'Русский' },
];

export function LanguageScreen() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const locale = usePreferencesStore((s) => s.locale);
  const setLocale = usePreferencesStore((s) => s.setLocale);
  const choose = async (l: AppLocale | null) => {
    setLocale(l);
    await setAppLocale(l);
  };
  return (
    <Screen footer={<Button title={t('common.continue')} onPress={() => router.replace('/(auth)/onboarding')} />}>
      <Text variant="largeTitle" accessibilityRole="header">
        {t('language.title')}
      </Text>
      <Text tone="secondary">{t('language.subtitle')}</Text>
      <View style={[styles.list, { backgroundColor: colors.surface, borderRadius: radius.xl, borderColor: colors.border }]}>
        {OPTIONS.map((o, i) => (
          <Pressable
            key={o.value ?? 'system'}
            accessibilityRole="radio"
            accessibilityState={{ selected: locale === o.value }}
            onPress={() => void choose(o.value)}
            style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
          >
            <Text style={{ flex: 1 }}>{o.value ? o.label : t('language.system')}</Text>
            {locale === o.value ? <Icon name="checkmark" color={colors.accent} /> : null}
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { minHeight: 54, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
});
