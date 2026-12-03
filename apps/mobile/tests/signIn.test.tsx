import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { SignInScreen } from '@/features/auth/screens/SignInScreen';
import { supabase } from '@/lib/supabase';
import { renderWithProviders } from './render';

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() }, Link: ({ children }: { children: unknown }) => children }));

describe('SignInScreen', () => {
  it('validates input before calling the backend', async () => {
    const spy = jest.spyOn(supabase.auth, 'signInWithPassword');
    await renderWithProviders(<SignInScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email')).toBeTruthy();
    expect(screen.getByText('Required field')).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows a human message for wrong credentials', async () => {
    jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: Object.assign(new Error('Invalid login credentials'), { code: 'invalid_credentials', status: 400 }),
    } as never);
    await renderWithProviders(<SignInScreen />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'Ola@Example.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'secret123');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByText('Wrong email or password.')).toBeTruthy());
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'ola@example.com', password: 'secret123' });
  });
});
