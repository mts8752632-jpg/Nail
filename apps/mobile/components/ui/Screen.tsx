import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/hooks/useTheme';

/** Screen container: safe area, background, optional scroll + pull-to-refresh, keyboard avoidance. */
export function Screen({
  children, scroll = true, edges = ['top', 'bottom'], refreshing, onRefresh, footer, padded = true,
}: { children: ReactNode; scroll?: boolean; edges?: Edge[]; refreshing?: boolean; onRefresh?: () => void; footer?: ReactNode; padded?: boolean }) {
  const { colors } = useTheme();
  const pad = padded ? styles.pad : null;
  return (
    <SafeAreaView edges={edges} style={[styles.flex, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={[pad, styles.grow]}
            keyboardShouldPersistTaps="handled"
            refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.accent} /> : undefined}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, pad]}>{children}</View>
        )}
        {footer ? <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  pad: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, gap: 16 },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, gap: 10 },
});
