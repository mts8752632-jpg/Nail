import { Text as RNText, type TextProps } from 'react-native';
import type { TypographyVariant } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';

export type AppTextProps = TextProps & {
  variant?: TypographyVariant;
  tone?: 'primary' | 'secondary' | 'tertiary' | 'accent' | 'success' | 'warning' | 'danger' | 'inverse';
  align?: 'left' | 'center' | 'right';
};

export function Text({ variant = 'body', tone = 'primary', align, style, ...rest }: AppTextProps) {
  const { colors, typography } = useTheme();
  const color = {
    primary: colors.textPrimary,
    secondary: colors.textSecondary,
    tertiary: colors.textTertiary,
    accent: colors.accent,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    inverse: colors.onPrimary,
  }[tone];
  return <RNText maxFontSizeMultiplier={1.6} {...rest} style={[typography[variant], { color, textAlign: align }, style]} />;
}
