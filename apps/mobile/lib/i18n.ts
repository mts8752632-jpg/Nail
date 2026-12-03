/**
 * i18n (spec §23): bundled JSON resources for ru/pl/en/uk, device language by default,
 * manual override persisted in preferences, optional remote overrides from `translations` (decision A7).
 */
import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { LOCALES, type AppLocale } from '@nailflow/shared';
import en from '@/locales/en.json';
import pl from '@/locales/pl.json';
import ru from '@/locales/ru.json';
import uk from '@/locales/uk.json';

export const resources = { en: { translation: en }, pl: { translation: pl }, ru: { translation: ru }, uk: { translation: uk } } as const;

export function deviceLocale(): AppLocale {
  for (const l of getLocales()) {
    const code = l.languageCode?.toLowerCase();
    if (code && (LOCALES as readonly string[]).includes(code)) return code as AppLocale;
    if (code === 'be') return 'ru';
  }
  return 'en';
}

export function initI18n(locale: AppLocale | null) {
  if (i18n.isInitialized) return i18n;
  void i18n.use(initReactI18next).init({
    resources,
    lng: locale ?? deviceLocale(),
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return i18n;
}

export async function setAppLocale(locale: AppLocale | null) {
  await i18n.changeLanguage(locale ?? deviceLocale());
}

/** Merge remote string overrides (admin-managed) over bundled resources. */
export function applyRemoteOverrides(rows: { locale: string; key: string; value: string }[]) {
  for (const r of rows) {
    const [ns, ...rest] = r.key.split(':');
    const key = rest.length ? rest.join(':') : ns!;
    i18n.addResource(r.locale, rest.length ? ns! : 'translation', key, r.value);
  }
}

export default i18n;
