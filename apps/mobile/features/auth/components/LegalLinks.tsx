import * as Linking from 'expo-linking';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Text } from '@/components/ui';
import { env } from '@/lib/env';

export function LegalLinks() {
  const { t, i18n } = useTranslation();
  const open = (doc: 'terms' | 'privacy') => void Linking.openURL(`${env.appUrl}/${i18n.language}/${doc}`);
  return (
    <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
      <Text variant="footnote" tone="accent" accessibilityRole="link" onPress={() => open('terms')}>{t('auth.terms')}</Text>
      <Text variant="footnote" tone="accent" accessibilityRole="link" onPress={() => open('privacy')}>{t('auth.privacy')}</Text>
    </View>
  );
}
