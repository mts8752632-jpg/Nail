import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { DemoAutoSignIn } from '@/features/auth/demo';
import { usePreferencesStore } from '@/store/preferences';
import { renderWithProviders } from './render';

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() } }));
jest.mock('@/lib/env', () => ({
  env: { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k', appUrl: 'https://nailflow.app', demoEmail: 'demo@nailflow.test', demoPassword: 'pw' },
  isConfigured: true,
  isDemoEnabled: true,
}));

afterEach(() => jest.restoreAllMocks());

describe('DemoAutoSignIn (preview builds)', () => {
  it('signs in to the demo account and returns to the router gate', async () => {
    const signIn = jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({ data: { session: {}, user: {} }, error: null } as never);
    await renderWithProviders(<DemoAutoSignIn />);
    await waitFor(() => expect(signIn).toHaveBeenCalledWith({ email: 'demo@nailflow.test', password: 'pw' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  });

  it('on failure offers to continue without the demo', async () => {
    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({ data: { session: null, user: null }, error: { message: 'Invalid login credentials', status: 400 } } as never);
    await renderWithProviders(<DemoAutoSignIn />);
    const skip = await screen.findByRole('button', { name: 'Continue without the demo' });
    await fireEvent.press(skip);
    expect(usePreferencesStore.getState().demoDeclined).toBe(true);
  });
});
