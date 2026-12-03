import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { IconButton, Text } from '@/components/ui';

/** Back button + title + optional trailing actions; shared by all SHOP screens. */
export function ScreenHeader({ title, actions, icon = 'chevron-back' }: { title: string; actions?: ReactNode; icon?: 'chevron-back' | 'close' }) {
  const { t } = useTranslation();
  return (
    <View style={styles.header}>
      <IconButton icon={icon} label={icon === 'close' ? t('common.close') : t('common.back')} onPress={() => router.back()} />
      <Text variant="title2" accessibilityRole="header" numberOfLines={1} style={styles.flex}>{title}</Text>
      {actions}
    </View>
  );
}

const styles = StyleSheet.create({ header: { flexDirection: 'row', alignItems: 'center', gap: 4 }, flex: { flex: 1 } });
