import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { shopMediaUrl } from '../api';

/** Paged product photos with a position indicator. */
export function ImageGallery({ images, title }: { images: { id: string; path: string; alt: string | null }[]; title: string }) {
  const { width } = useWindowDimensions();
  const { colors, radius } = useTheme();
  const [index, setIndex] = useState(0);
  const size = width - 40;
  if (images.length === 0) {
    return (
      <View style={[styles.empty, { width: size, height: size * 0.75, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg }]}>
        <Icon name="image-outline" size={40} color={colors.textTertiary} />
      </View>
    );
  }
  return (
    <View>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / size))}
        style={{ width: size, borderRadius: radius.lg }}>
        {images.map((img) => (
          <Image key={img.id} source={{ uri: shopMediaUrl(img.path) ?? undefined }} style={{ width: size, height: size }} contentFit="cover"
            accessibilityLabel={img.alt ?? title} accessible />
        ))}
      </ScrollView>
      {images.length > 1 ? (
        <View style={[styles.counter, { backgroundColor: colors.overlay }]}>
          <Text variant="caption" tone="inverse">{`${index + 1} / ${images.length}`}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center' },
  counter: { position: 'absolute', right: 10, bottom: 10, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
});
