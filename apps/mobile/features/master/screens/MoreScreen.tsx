import { LOCALES, type AppLocale } from '@nailflow/shared';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Card, Divider, ListRow, Screen, Select, Text, useToast } from '@/components/ui';
import { useMyContext, useSetActiveRole, useSignOut, useUpdateProfileLocale } from '@/features/auth/api';
import { useAppConfig } from '@/features/config/api';
import { env, isDemoEnabled } from '@/lib/env';
import { deviceLocale, setAppLocale } from '@/lib/i18n';
import { errorMessage } from '@/lib/errors';
import { usePreferencesStore } from '@/store/preferences';
import { useCalendarSyncStore } from '../calendarSync';
import { useBusiness } from '../useBusiness';

/** «Ещё» (spec §4.2): settings hub. Only modules that already work are listed — no dead entries (§29). */
export function MoreScreen() {
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const m = useBusiness();
  const ctx = useMyContext();
  const setRole = useSetActiveRole();
  const signOut = useSignOut();
  const saveLocale = useUpdateProfileLocale();
  const locale = usePreferencesStore((s) => s.locale);
  const setLocale = usePreferencesStore((s) => s.setLocale);
  const setActiveBusinessId = usePreferencesStore((s) => s.setActiveBusinessId);
  const setDemoDeclined = usePreferencesStore((s) => s.setDemoDeclined);
  const syncEnabled = useCalendarSyncStore((s) => s.enabled);
  const memberships = ctx.data?.memberships ?? [];
  const config = useAppConfig();

  const changeLocale = async (v: AppLocale | 'system') => {
    const next = v === 'system' ? null : v;
    setLocale(next);
    await setAppLocale(next);
    saveLocale.mutate(next ?? deviceLocale(), { onError: (e) => toast(errorMessage(e, t), 'error') });
  };

  const confirmSignOut = () => Alert.alert(t('more.signOutTitle'), undefined, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.signOut'), style: 'destructive', onPress: () => { setDemoDeclined(true); signOut.mutate(undefined, { onSettled: () => router.replace('/') }); } },
  ]);

  return (
    <Screen>
      <Text variant="largeTitle" accessibilityRole="header">{t('tabs.more')}</Text>
      <Card padded={false}>
        <ListRow icon="person-circle-outline" title={ctx.data?.profile?.full_name ?? ''} subtitle={`${m.business_name} · ${t(`roles.${m.role}`)}`} />
      </Card>

      {isDemoEnabled && ctx.data?.profile?.email === env.demoEmail ? (
        <Card>
          <Text variant="bodyStrong">{t('demo.bannerTitle')}</Text>
          <Text variant="footnote" tone="secondary">{t('demo.bannerBody')}</Text>
        </Card>
      ) : null}

      {config.data?.billing_mode === 'free' ? (
        <Card>
          <Text variant="bodyStrong">{t('billing.freeModeTitle')}</Text>
          <Text variant="footnote" tone="secondary">{t('billing.freeModeBody')}</Text>
        </Card>
      ) : null}

      <Text variant="subhead" tone="secondary">{t('more.work')}</Text>
      <Card padded={false}>
        <ListRow icon="pricetags-outline" title={t('services.title')} onPress={() => router.push('/(master)/services')} />
        <Divider />
        <ListRow icon="time-outline" title={t('schedule.hoursTitle')} onPress={() => router.push('/(master)/schedule/hours')} />
        <Divider />
        <ListRow icon="airplane-outline" title={t('timeOff.title')} onPress={() => router.push('/(master)/schedule/time-off')} />
        <Divider />
        <ListRow icon="notifications-outline" title={t('notifications.title')} onPress={() => router.push('/(master)/notifications')} />
      </Card>

      <Text variant="subhead" tone="secondary">{t('shop.title')}</Text>
      <Card padded={false}>
        <ListRow icon="bag-handle-outline" title={t('shop.title')} onPress={() => router.push('/(master)/shop')} />
        <Divider />
        <ListRow icon="storefront-outline" title={t('supplier.sellOnNailflow')} onPress={() => router.push('/(master)/shop/sell')} />
        {ctx.data?.is_platform_admin ? (
          <>
            <Divider />
            <ListRow icon="shield-checkmark-outline" title={t('shopAdmin.title')} onPress={() => router.push('/(master)/shop/admin')} />
          </>
        ) : null}
      </Card>

      <Text variant="subhead" tone="secondary">{t('more.settings')}</Text>
      <Card padded={false}>
        <ListRow icon="calendar-outline" title={t('calendarSync.title')} value={syncEnabled ? t('common.on') : t('common.off')} onPress={() => router.push('/(master)/settings/calendar-sync')} />
      </Card>
      <Select<AppLocale | 'system'> label={t('language.title')} value={locale ?? 'system'} onChange={(v) => void changeLocale(v)}
        options={[{ value: 'system', label: t('language.system') }, ...LOCALES.map((l) => ({ value: l, label: t(`language.names.${l}`) }))]} />
      {memberships.length > 1 ? (
        <Select<string> label={t('more.business')} value={m.business_id} onChange={(id) => setActiveBusinessId(id)}
          options={memberships.map((x) => ({ value: x.business_id, label: x.business_name }))} />
      ) : null}

      <Card padded={false}>
        <ListRow icon="swap-horizontal-outline" title={t('home.switchToClient')}
          onPress={() => setRole.mutate('client', { onSuccess: () => router.replace('/(client)'), onError: (e) => toast(errorMessage(e, t), 'error') })} />
        <Divider />
        <ListRow icon="log-out-outline" title={t('common.signOut')} destructive onPress={confirmSignOut} />
      </Card>
      <View style={styles.footer}>
        <Text variant="caption" tone="tertiary" align="center">{`NAILFLOW ${Constants.expoConfig?.version ?? ''}`}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ footer: { paddingVertical: 8 } });
