import { Image } from 'expo-image';
import { Avatar } from '@/components/ui';
import { shopMediaUrl } from '../api';

export function SupplierLogo({ name, path, size = 48 }: { name: string; path: string | null; size?: number }) {
  const url = shopMediaUrl(path);
  if (!url) return <Avatar name={name} size={size} />;
  return <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: size / 2 }} accessibilityLabel={name} accessible />;
}
