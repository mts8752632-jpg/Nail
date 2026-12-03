import { QueryClient } from '@tanstack/react-query';
import { toAppError } from '@nailflow/shared';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 24 * 60 * 60 * 1000,
      // Don't retry permission/validation errors; retry transient network failures.
      retry: (count, error) => count < 3 && ['NF_NETWORK', 'NF_UNKNOWN'].includes(toAppError(error).code),
      networkMode: 'offlineFirst',
    },
    mutations: { networkMode: 'online', retry: false },
  },
});
