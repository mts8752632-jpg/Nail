import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ErrorState, LoadingState, Screen } from '@/components/ui';
import { env, isDemoEnabled } from '@/lib/env';
import { errorMessage } from '@/lib/errors';
import { usePreferencesStore } from '@/store/preferences';
import { useSignIn } from './api';

export { isDemoEnabled };

/** Signs in to the shared demo account (preview builds only) and returns to the router gate. */
export function useDemoSignIn() {
  const signIn = useSignIn();
  const setDeclined = usePreferencesStore((s) => s.setDemoDeclined);
  return {
    ...signIn,
    start: () => {
      setDeclined(false);
      signIn.mutate({ email: env.demoEmail, password: env.demoPassword }, { onSuccess: () => router.replace('/') });
    },
  };
}

/** First launch of a preview build: open the demo account right away, no registration. */
export function DemoAutoSignIn() {
  const { t } = useTranslation();
  const demo = useDemoSignIn();
  const setDeclined = usePreferencesStore((s) => s.setDemoDeclined);
  useEffect(() => {
    demo.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (demo.error) {
    return (
      <Screen scroll={false}>
        <ErrorState message={errorMessage(demo.error, t)} onRetry={demo.start} />
        <Button title={t('demo.skip')} variant="ghost" onPress={() => setDeclined(true)} />
      </Screen>
    );
  }
  return <Screen scroll={false}><LoadingState label={t('demo.opening')} /></Screen>;
}
