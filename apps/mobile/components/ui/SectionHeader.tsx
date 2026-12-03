import { StyleSheet, View } from 'react-native';
import { Text } from './Text';

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.row}>
      <Text variant="title3" accessibilityRole="header" style={styles.title}>{title}</Text>
      {action && onAction ? <Text variant="subhead" tone="accent" accessibilityRole="button" onPress={onAction} suppressHighlighting>{action}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  title: { flexShrink: 1 },
});
