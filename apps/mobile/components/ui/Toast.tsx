import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { useTheme } from '@/hooks/useTheme';
import { Icon } from './Icon';
import { Text } from './Text';

type ToastState = { message: string | null; tone: 'success' | 'error'; id: number; show: (m: string, tone?: 'success' | 'error') => void; hide: () => void };

export const useToast = create<ToastState>((set) => ({
  message: null,
  tone: 'success',
  id: 0,
  show: (message, tone = 'success') => set((s) => ({ message, tone, id: s.id + 1 })),
  hide: () => set({ message: null }),
}));

/** Success feedback (spec §4.3). Mounted once in the root layout. */
export function ToastHost() {
  const { message, tone, id, hide } = useToast();
  const { colors, radius } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!message) return;
    AccessibilityInfo.announceForAccessibility(message);
    const timer = setTimeout(hide, 2600);
    return () => clearTimeout(timer);
  }, [id, message, hide]);
  if (!message) return null;
  return (
    <Animated.View
      key={id}
      entering={FadeInUp.duration(200)}
      exiting={FadeOutUp.duration(160)}
      pointerEvents="none"
      style={[styles.toast, { top: insets.top + 8, backgroundColor: colors.primary, borderRadius: radius.lg }]}
    >
      <Icon name={tone === 'success' ? 'checkmark-circle' : 'alert-circle'} size={20} color={tone === 'success' ? colors.success : colors.danger} />
      <Text variant="subhead" style={{ color: colors.onPrimary, flexShrink: 1 }}>
        {message}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, zIndex: 1000 },
});
