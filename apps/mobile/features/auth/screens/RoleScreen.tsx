import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, type IconName, Screen, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { usePreferencesStore } from '@/store/preferences';

/** «Кто вы?» (spec §3). One account system; the role only selects the sign-up path and UI. */
export function RoleScreen() {
  const { t } = useTranslation();
  const setPendingRole = usePreferencesStore((s) => s.setPendingRole);
  const pick = (role: 'master' | 'client') => {
    setPendingRole(role);
    router.push(role === 'master' ? '/(auth)/sign-up-master' : '/(auth)/sign-up-client');
  };
  return (
    <Screen>
      <Text variant="largeTitle" accessibilityRole="header">
        {t('role.title')}
      </Text>
      <RoleCard icon="color-palette-outline" title={t('role.master')} hint={t('role.masterHint')} onPress={() => pick('master')} />
      <RoleCard icon="person-outline" title={t('role.client')} hint={t('role.clientHint')} onPress={() => pick('client')} />
    </Screen>
  );
}

function RoleCard({ icon, title, hint, onPress }: { icon: IconName; title: string; hint: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Card onPress={onPress} accessibilityLabel={`${title}. ${hint}`}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
          <Icon name={icon} color={colors.accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title3">{title}</Text>
          <Text variant="footnote" tone="secondary">
            {hint}
          </Text>
        </View>
        <Icon name="chevron-forward" size={18} color={colors.textTertiary} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
