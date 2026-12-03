import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastHost } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { initI18n } from '@/lib/i18n';
import { queryClient } from '@/lib/queryClient';
import { startAuthListener } from '@/store/auth';
import { usePreferencesStore } from '@/store/preferences';

initI18n(usePreferencesStore.getState().locale);

export default function RootLayout() {
  const { colors, scheme } = useTheme();
  useEffect(() => startAuthListener(), []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
          <ToastHost />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
