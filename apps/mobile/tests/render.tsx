import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useMyContext } from '@/features/auth/api';
import { initI18n } from '@/lib/i18n';

const i18n = initI18n('en');

export async function renderWithProviders(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

export { i18n };

/** Mirrors app/(master)/_layout.tsx: master screens render only once the account context is loaded. */
function MasterGate({ children }: { children: ReactElement }) {
  const ctx = useMyContext();
  return ctx.data?.memberships.length ? children : null;
}

export async function renderMaster(ui: ReactElement) {
  return renderWithProviders(<MasterGate>{ui}</MasterGate>);
}
