import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { Icon } from './Icon';
import { Text } from './Text';

export type TextFieldProps = TextInputProps & {
  label: string;
  error?: string;
  hint?: string;
  secure?: boolean;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** Input Field (spec §4.3): label above, inline error, accessible error announcement. */
export function TextField({ label, error, hint, secure, style, ref, ...rest }: TextFieldProps) {
  const { colors, radius, typography } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const borderColor = error ? colors.danger : focused ? colors.accent : colors.border;
  return (
    <View style={styles.wrap}>
      <Text variant="subhead" tone="secondary">
        {label}
      </Text>
      <View style={[styles.box, { borderColor, borderRadius: radius.md, backgroundColor: colors.surface }]}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={colors.textTertiary}
          secureTextEntry={secure ? hidden : false}
          maxFontSizeMultiplier={1.6}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[styles.input, typography.body, { color: colors.textPrimary }, style]}
          {...rest}
        />
        {secure ? (
          <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'} onPress={() => setHidden((h) => !h)} hitSlop={10} style={styles.eye}>
            <Icon name={hidden ? 'eye-outline' : 'eye-off-outline'} size={20} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text variant="footnote" tone="danger" accessibilityLiveRegion="polite" accessibilityRole="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="footnote" tone="tertiary">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  box: { borderWidth: 1, flexDirection: 'row', alignItems: 'center', minHeight: 50 },
  input: { flex: 1, paddingHorizontal: 14, paddingVertical: 12 },
  eye: { paddingHorizontal: 14 },
});
