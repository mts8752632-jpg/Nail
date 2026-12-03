import { useColorScheme } from 'react-native';
import { palette, radius, spacing, typography, type ThemeColors } from '@/constants/theme';
import { usePreferencesStore } from '@/store/preferences';

export type Theme = { scheme: 'light' | 'dark'; colors: ThemeColors; spacing: typeof spacing; radius: typeof radius; typography: typeof typography };

export function useTheme(): Theme {
  const system = useColorScheme();
  const pref = usePreferencesStore((s) => s.colorScheme);
  const scheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  return { scheme, colors: palette[scheme], spacing, radius, typography };
}
