/**
 * NAILFLOW design tokens (spec §4). Premium minimalism / modern fintech:
 * neutral warm background, dark primary, lavender accent used sparingly, pink only as a soft tint.
 */
export const palette = {
  light: {
    background: '#F7F6F3',
    surface: '#FFFFFF',
    surfaceMuted: '#F1EFEB',
    primary: '#29272E',
    onPrimary: '#FFFFFF',
    secondary: '#77737D',
    accent: '#A995D8',
    accentSoft: '#EEE9F8',
    pink: '#E9C9D7',
    pinkSoft: '#F8EEF2',
    success: '#4E9B79',
    successSoft: '#E5F2EC',
    warning: '#D9A441',
    warningSoft: '#FBF1DE',
    danger: '#D96B75',
    dangerSoft: '#FAE6E8',
    border: '#EBE8E5',
    overlay: 'rgba(20, 18, 24, 0.40)',
    textPrimary: '#29272E',
    textSecondary: '#77737D',
    textTertiary: '#A6A2AB',
  },
  dark: {
    background: '#121115',
    surface: '#1C1B20',
    surfaceMuted: '#25232A',
    primary: '#F4F2F7',
    onPrimary: '#18171B',
    secondary: '#A8A4AE',
    accent: '#B9A8E3',
    accentSoft: '#2C2738',
    pink: '#C9A3B5',
    pinkSoft: '#33262D',
    success: '#6DB894',
    successSoft: '#1E2D26',
    warning: '#E2B45E',
    warningSoft: '#33291A',
    danger: '#E2848D',
    dangerSoft: '#3A2124',
    border: '#2E2C33',
    overlay: 'rgba(0, 0, 0, 0.55)',
    textPrimary: '#F4F2F7',
    textSecondary: '#A8A4AE',
    textTertiary: '#6F6B76',
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = { [K in keyof (typeof palette)['light']]: string };

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

/** iOS-native type scale; sizes scale with Dynamic Type through allowFontScaling (default on). */
export const typography = {
  largeTitle: { fontSize: 32, lineHeight: 38, fontWeight: '700' as const, letterSpacing: -0.6 },
  title1: { fontSize: 26, lineHeight: 32, fontWeight: '700' as const, letterSpacing: -0.4 },
  title2: { fontSize: 21, lineHeight: 26, fontWeight: '600' as const, letterSpacing: -0.3 },
  title3: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  callout: { fontSize: 15, lineHeight: 20, fontWeight: '400' as const },
  subhead: { fontSize: 14, lineHeight: 19, fontWeight: '500' as const },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const, letterSpacing: 0.2 },
  money: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const, letterSpacing: -0.5, fontVariant: ['tabular-nums'] as const },
} as const;
export type TypographyVariant = keyof typeof typography;

/** Minimum interactive size (Apple HIG 44pt). */
export const HIT_SLOP_MIN = 44;

export const motion = { fast: 120, normal: 200, slow: 320 } as const;

export const shadow = {
  card: { shadowColor: '#29272E', shadowOpacity: 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  sheet: { shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
} as const;
