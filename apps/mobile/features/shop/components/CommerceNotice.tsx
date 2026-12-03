import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';

/** Shown while billing_mode = 'free': the catalog works, ordering is not available yet (no fake checkout). */
export function CommerceNotice() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Card>
      <View style={styles.row}>
        <Icon name="information-circle-outline" size={22} color={colors.accent} />
        <View style={styles.flex}>
          <Text variant="bodyStrong">{t('shop.catalogOnlyTitle')}</Text>
          <Text variant="footnote" tone="secondary">{t('shop.catalogOnlyBody')}</Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: 12 }, flex: { flex: 1 } });
