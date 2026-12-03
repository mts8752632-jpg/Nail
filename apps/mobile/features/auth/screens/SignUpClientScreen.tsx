import { zodResolver } from '@hookform/resolvers/zod';
import { router } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { type AppLocale, type ClientSignUpInput, clientSignUpSchema } from '@nailflow/shared';
import { Button, Checkbox, Screen, Text, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { LegalLinks } from '../components/LegalLinks';
import { useSignUpClient } from '../api';

/** Client registration (spec §3.2): deliberately short — no long questionnaire. */
export function SignUpClientScreen() {
  const { t, i18n } = useTranslation();
  const signUp = useSignUpClient();
  const { control, handleSubmit, formState } = useForm<ClientSignUpInput>({
    resolver: zodResolver(clientSignUpSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '', locale: i18n.language as AppLocale, acceptTerms: false as unknown as true },
  });
  const err = (name: keyof ClientSignUpInput) => {
    const m = formState.errors[name]?.message;
    return m ? t(m) : undefined;
  };
  const onSubmit = handleSubmit((v) =>
    signUp.mutate(v, {
      onSuccess: (r) => (r.needsEmailConfirmation ? router.replace({ pathname: '/(auth)/check-email', params: { email: r.email } }) : router.replace('/')),
    }),
  );
  const submit = () => void onSubmit();
  return (
    <Screen footer={<Button title={t('auth.signUp')} onPress={submit} loading={signUp.isPending} />}>
      <Text variant="largeTitle" accessibilityRole="header">{t('auth.signUpClientTitle')}</Text>
      <Controller control={control} name="fullName" render={({ field }) => (
        <TextField label={t('auth.fullName')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} autoComplete="given-name" textContentType="givenName" error={err('fullName')} />
      )} />
      <Controller control={control} name="email" render={({ field }) => (
        <TextField label={t('auth.email')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" error={err('email')} />
      )} />
      <Controller control={control} name="phone" render={({ field }) => (
        <TextField label={`${t('auth.phone')} (${t('common.optional')})`} value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} keyboardType="phone-pad" autoComplete="tel" error={err('phone')} />
      )} />
      <Controller control={control} name="password" render={({ field }) => (
        <TextField label={t('auth.password')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} secure autoComplete="new-password" textContentType="newPassword" hint={t('auth.passwordHint')} error={err('password')} />
      )} />
      <Controller control={control} name="acceptTerms" render={({ field }) => (
        <Checkbox checked={!!field.value} onChange={field.onChange} label={t('auth.acceptTerms')} error={err('acceptTerms')} />
      )} />
      <LegalLinks />
      {signUp.error ? <Text tone="danger" accessibilityRole="alert">{errorMessage(signUp.error, t)}</Text> : null}
    </Screen>
  );
}
