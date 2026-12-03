import { zodResolver } from '@hookform/resolvers/zod';
import { Link, router } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { signInSchema } from '@nailflow/shared';
import { Button, Screen, Text, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useSignIn } from '../api';
import { isDemoEnabled, useDemoSignIn } from '../demo';

export function SignInScreen() {
  const { t } = useTranslation();
  const signIn = useSignIn();
  const demo = useDemoSignIn();
  const { control, handleSubmit, formState } = useForm({ resolver: zodResolver(signInSchema), defaultValues: { email: '', password: '' } });
  const onSubmit = handleSubmit((v) => signIn.mutate(v, { onSuccess: () => router.replace('/') }));
  const submit = () => void onSubmit();
  return (
    <Screen footer={<Button title={t('auth.signIn')} onPress={submit} loading={signIn.isPending} />}>
      <Text variant="largeTitle" accessibilityRole="header">
        {t('auth.signInTitle')}
      </Text>
      <Controller
        control={control}
        name="email"
        render={({ field }) => (
          <TextField label={t('auth.email')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur}
            autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress"
            error={formState.errors.email && t(formState.errors.email.message!)} />
        )}
      />
      <Controller
        control={control}
        name="password"
        render={({ field }) => (
          <TextField label={t('auth.password')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} secure
            autoComplete="current-password" textContentType="password" onSubmitEditing={submit}
            error={formState.errors.password && t(formState.errors.password.message!)} />
        )}
      />
      {signIn.error ? (
        <Text tone="danger" accessibilityRole="alert">
          {errorMessage(signIn.error, t)}
        </Text>
      ) : null}
      {isDemoEnabled ? (
        <Button title={t('demo.open')} variant="secondary" icon="eye-outline" onPress={demo.start} loading={demo.isPending} />
      ) : null}
      <Link href="/(auth)/forgot-password" asChild>
        <Text tone="accent" variant="subhead" accessibilityRole="link">
          {t('auth.forgotPassword')}
        </Text>
      </Link>
      <Link href="/(auth)/role" asChild>
        <Text tone="secondary" variant="subhead" accessibilityRole="link">
          {t('auth.noAccount')} <Text tone="accent" variant="subhead">{t('auth.signUp')}</Text>
        </Text>
      </Link>
    </Screen>
  );
}
