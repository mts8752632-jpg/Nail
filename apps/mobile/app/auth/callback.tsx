import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingState, Screen } from '@/components/ui';
import { exchangeAuthCode } from '@/features/auth/api';
import { errorMessage } from '@/lib/errors';

/** Deep link target for email confirmation and password recovery (PKCE code exchange). */
export default function AuthCallback() {
  const { t } = useTranslation();
  const { code, next } = useLocalSearchParams<{ code?: string; next?: string }>();
  const [state, setState] = useState<'pending' | 'done' | Error>('pending');
  useEffect(() => {
    if (!code) return setState(new Error('NF_VALIDATION'));
    exchangeAuthCode(code).then(() => setState('done'), (e: Error) => setState(e));
  }, [code]);
  if (state === 'pending') return <Screen scroll={false}><LoadingState /></Screen>;
  if (state instanceof Error) return <Screen scroll={false}><ErrorState message={errorMessage(state, t)} /></Screen>;
  return <Redirect href={next === 'reset-password' ? '/reset-password' : '/'} />;
}
