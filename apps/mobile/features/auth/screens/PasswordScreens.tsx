import { zodResolver } from '@hookform/resolvers/zod';
import { router, useLocalSearchParams } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { forgotPasswordSchema, resetPasswordSchema } from '@nailflow/shared';
import { Button, Card, Icon, Screen, Text, TextField, useToast } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { errorMessage } from '@/lib/errors';
import { useAuthStore } from '@/store/auth';
import { useForgotPassword, useUpdatePassword } from '../api';

export function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const forgot = useForgotPassword();
  const { control, handleSubmit, formState } = useForm({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });
  return (
    <Screen footer={forgot.isSuccess ? undefined : <Button title={t('auth.sendLink')} loading={forgot.isPending} onPress={() => void handleSubmit((v) => forgot.mutate(v.email))()} />}>
      <Text variant="largeTitle" accessibilityRole="header">{t('auth.forgotTitle')}</Text>
      {forgot.isSuccess ? (
        <Card><Text>{t('auth.linkSent')}</Text></Card>
      ) : (
        <>
          <Text tone="secondary">{t('auth.forgotBody')}</Text>
          <Controller control={control} name="email" render={({ field }) => (
            <TextField label={t('auth.email')} value={field.value} onChangeText={field.onChange} autoCapitalize="none" keyboardType="email-address" autoComplete="email"
              error={formState.errors.email && t(formState.errors.email.message!)} />
          )} />
          {forgot.error ? <Text tone="danger" accessibilityRole="alert">{errorMessage(forgot.error, t)}</Text> : null}
        </>
      )}
    </Screen>
  );
}

export function ResetPasswordScreen() {
  const { t } = useTranslation();
  const update = useUpdatePassword();
  const toast = useToast((s) => s.show);
  const { control, handleSubmit, formState } = useForm({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: '', confirm: '' } });
  const onSubmit = handleSubmit((v) =>
    update.mutate(v.password, {
      onSuccess: () => {
        useAuthStore.setState({ recovery: false });
        toast(t('auth.passwordUpdated'));
        router.replace('/');
      },
    }),
  );
  const submit = () => void onSubmit();
  return (
    <Screen footer={<Button title={t('common.save')} loading={update.isPending} onPress={submit} />}>
      <Text variant="largeTitle" accessibilityRole="header">{t('auth.resetTitle')}</Text>
      <Controller control={control} name="password" render={({ field }) => (
        <TextField label={t('auth.newPassword')} value={field.value} onChangeText={field.onChange} secure autoComplete="new-password" textContentType="newPassword" hint={t('auth.passwordHint')}
          error={formState.errors.password && t(formState.errors.password.message!)} />
      )} />
      <Controller control={control} name="confirm" render={({ field }) => (
        <TextField label={t('auth.confirmPassword')} value={field.value} onChangeText={field.onChange} secure autoComplete="new-password"
          error={formState.errors.confirm && t(formState.errors.confirm.message!)} />
      )} />
      {update.error ? <Text tone="danger" accessibilityRole="alert">{errorMessage(update.error, t)}</Text> : null}
    </Screen>
  );
}

export function CheckEmailScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { email } = useLocalSearchParams<{ email: string }>();
  return (
    <Screen footer={<Button title={t('auth.signIn')} variant="secondary" onPress={() => router.replace('/(auth)/sign-in')} />}>
      <View style={{ alignItems: 'center', gap: 16, marginTop: 48 }}>
        <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="mail-unread-outline" size={38} color={colors.accent} />
        </View>
        <Text variant="title1" align="center" accessibilityRole="header">{t('auth.checkEmailTitle')}</Text>
        <Text tone="secondary" align="center">{t('auth.checkEmailBody', { email })}</Text>
      </View>
    </Screen>
  );
}
