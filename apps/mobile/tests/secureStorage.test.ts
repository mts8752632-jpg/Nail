import { secureStorage } from '@/lib/secureStorage';

describe('secureStorage (Keychain-backed auth storage)', () => {
  it('round-trips values larger than the SecureStore limit by chunking', async () => {
    const big = JSON.stringify({ access_token: 'x'.repeat(5000), refresh_token: 'y'.repeat(300) });
    await secureStorage.setItem('sb-test-auth-token', big);
    expect(await secureStorage.getItem('sb-test-auth-token')).toBe(big);
  });
  it('overwrites shorter values without leaving stale chunks', async () => {
    await secureStorage.setItem('k', 'a'.repeat(4000));
    await secureStorage.setItem('k', 'short');
    expect(await secureStorage.getItem('k')).toBe('short');
    const store = (jest.requireMock('expo-secure-store') as { __store: Map<string, string> }).__store;
    expect([...store.keys()].filter((key) => key.startsWith('k.'))).toEqual(['k.0', 'k.n']);
  });
  it('removes all chunks', async () => {
    await secureStorage.setItem('gone', 'z'.repeat(3000));
    await secureStorage.removeItem('gone');
    expect(await secureStorage.getItem('gone')).toBeNull();
  });
});
