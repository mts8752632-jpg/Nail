import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
    getItemAsync: jest.fn(async (k: string) => store.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      if (v.length > 2048) throw new Error('SecureStore value too large');
      store.set(k, v);
    }),
    deleteItemAsync: jest.fn(async (k: string) => void store.delete(k)),
    __store: store,
  };
});

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));

process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://localhost:54321';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';

// Minimal Reanimated mock: layout animations become no-ops; Animated.View renders a plain View.
jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  const preset = () => {
    const builder: Record<string, unknown> = {};
    for (const m of ['duration', 'delay', 'springify', 'damping', 'easing']) builder[m] = () => builder;
    return builder;
  };
  const Animated = { View, createAnimatedComponent: (c: unknown) => c };
  return { __esModule: true, default: Animated, FadeIn: preset(), FadeOut: preset(), FadeInUp: preset(), FadeOutUp: preset(), FadeInDown: preset() };
});
