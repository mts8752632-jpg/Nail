import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Button, Icon, type IconName, Screen, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { usePreferencesStore } from '@/store/preferences';

const SLIDES: { icon: IconName; title: string; body: string }[] = [
  { icon: 'calendar-outline', title: 'onboarding.s1Title', body: 'onboarding.s1Body' },
  { icon: 'heart-outline', title: 'onboarding.s2Title', body: 'onboarding.s2Body' },
  { icon: 'wallet-outline', title: 'onboarding.s3Title', body: 'onboarding.s3Body' },
];

export function OnboardingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [index, setIndex] = useState(0);
  const setSeen = usePreferencesStore((s) => s.setOnboardingSeen);
  const slide = SLIDES[index]!;
  const last = index === SLIDES.length - 1;
  const finish = (to: '/(auth)/role' | '/(auth)/sign-in') => {
    setSeen();
    router.replace(to);
  };
  return (
    <Screen
      scroll={false}
      footer={
        <>
          <Button title={last ? t('onboarding.start') : t('common.continue')} onPress={() => (last ? finish('/(auth)/role') : setIndex(index + 1))} />
          <Button title={t('onboarding.haveAccount')} variant="ghost" onPress={() => finish('/(auth)/sign-in')} />
        </>
      }
    >
      <View style={styles.brand}>
        <Text variant="title3" style={{ letterSpacing: 3 }}>
          {t('common.appName')}
        </Text>
        <Text variant="footnote" tone="secondary">
          {t('common.slogan')}
        </Text>
      </View>
      <Animated.View key={index} entering={FadeIn.duration(250)} style={styles.center}>
        <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
          <Icon name={slide.icon} size={44} color={colors.accent} />
        </View>
        <Text variant="title1" align="center" accessibilityRole="header">
          {t(slide.title)}
        </Text>
        <Text tone="secondary" align="center">
          {t(slide.body)}
        </Text>
      </Animated.View>
      <View style={styles.dots} accessibilityLabel={`${index + 1} / ${SLIDES.length}`}>
        {SLIDES.map((_, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: i === index ? colors.primary : colors.border, width: i === index ? 20 : 6 }]} />
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: 'center', gap: 4, marginTop: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 8 },
  icon: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { height: 6, borderRadius: 3 },
});
