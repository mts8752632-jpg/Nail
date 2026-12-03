import { Redirect, Stack } from 'expo-router';
import { useAuthStore } from '@/store/auth';

export default function ClientLayout() {
  const session = useAuthStore((s) => s.session);
  if (!session) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
