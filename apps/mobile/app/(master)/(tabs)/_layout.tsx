import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';

const TABS: { name: string; key: string; icon: IconName; iconActive: IconName }[] = [
  { name: 'index', key: 'home', icon: 'home-outline', iconActive: 'home' },
  { name: 'calendar', key: 'calendar', icon: 'calendar-outline', iconActive: 'calendar' },
  { name: 'clients', key: 'clients', icon: 'people-outline', iconActive: 'people' },
  { name: 'finance', key: 'finance', icon: 'wallet-outline', iconActive: 'wallet' },
  { name: 'more', key: 'more', icon: 'ellipsis-horizontal-circle-outline', iconActive: 'ellipsis-horizontal-circle' },
];

/** Master bottom navigation (spec §5): Главная, Календарь, Клиентки, Финансы, Ещё. */
export default function MasterTabs() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: colors.primary,
      tabBarInactiveTintColor: colors.textTertiary,
      tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
      sceneStyle: { backgroundColor: colors.background },
    }}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{
          title: t(`tabs.${tab.key}`),
          tabBarIcon: ({ focused, color }) => <Icon name={focused ? tab.iconActive : tab.icon} color={String(color)} size={24} />,
        }} />
      ))}
    </Tabs>
  );
}
