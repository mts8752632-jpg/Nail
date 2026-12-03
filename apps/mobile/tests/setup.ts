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

// Native modules used by the master area (device calendar, photo library, date/time picker, images).
jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  requestCalendarPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCalendarsAsync: jest.fn(async () => [{ id: 'cal-1', title: 'Work', color: '#C2185B', allowsModifications: true, source: { name: 'iCloud' } }]),
  getDefaultCalendarAsync: jest.fn(async () => ({ id: 'cal-1' })),
  createEventAsync: jest.fn(async () => 'event-1'),
  updateEventAsync: jest.fn(async () => undefined),
  deleteEventAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: View };
});
jest.mock('expo-image', () => {
  const { View } = require('react-native');
  return { Image: View };
});
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })) }));
