import { zodResolver } from '@hookform/resolvers/zod';
import { getCalendars } from 'expo-localization';
import { router } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type AppLocale, type MasterSignUpInput, SUPPORTED_CURRENCIES, masterSignUpSchema } from '@nailflow/shared';
import { Button, Checkbox, SegmentedControl, Screen, Select, Text, TextField } from '@/components/ui';
import { COUNTRIES, TIMEZONES, countryName } from '@/constants/regions';
import { errorMessage } from '@/lib/errors';
import { LegalLinks } from '../components/LegalLinks';
import { useSignUpMaster } from '../api';

const STEP1 = ['fullName', 'email', 'phone', 'password'] as const;

/** Master registration (spec §3.1) in two short steps: account → business. */
export function SignUpMasterScreen() {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<1 | 2>(1);
  const signUp = useSignUpMaster();
  const deviceTz = getCalendars()[0]?.timeZone ?? 'Europe/Warsaw';
  const { control, handleSubmit, trigger, setValue, formState } = useForm<MasterSignUpInput>({
    resolver: zodResolver(masterSignUpSchema),
    defaultValues: {
      fullName: '', businessName: '', email: '', phone: '', password: '', businessType: 'solo', country: 'PL', city: '',
      currency: 'PLN', locale: i18n.language as AppLocale, timezone: TIMEZONES.includes(deviceTz as never) ? deviceTz : 'Europe/Warsaw',
      acceptTerms: false as unknown as true,
    },
  });
  const err = (name: keyof MasterSignUpInput) => {
    const m = formState.errors[name]?.message;
    return m ? t(m) : undefined;
  };
  const next = async () => {
    if (await trigger(STEP1 as unknown as (keyof MasterSignUpInput)[])) setStep(2);
  };
  const onSubmit = handleSubmit((v) =>
    signUp.mutate(v, {
      onSuccess: (r) => (r.needsEmailConfirmation ? router.replace({ pathname: '/(auth)/check-email', params: { email: r.email } }) : router.replace('/')),
    }),
  );

  const submit = () => void onSubmit();
  return (
    <Screen
      footer={
        step === 1 ? (
          <Button title={t('common.continue')} onPress={next} />
        ) : (
          <View style={{ gap: 8 }}>
            <Button title={t('auth.signUp')} onPress={submit} loading={signUp.isPending} />
            <Button title={t('common.back')} variant="ghost" onPress={() => setStep(1)} />
          </View>
        )
      }
    >
      <Text variant="caption" tone="secondary">
        {step}/2 · {step === 1 ? t('auth.stepAccount') : t('auth.stepBusiness')}
      </Text>
      <Text variant="largeTitle" accessibilityRole="header">
        {t('auth.signUpMasterTitle')}
      </Text>

      {step === 1 ? (
        <>
          <Controller control={control} name="fullName" render={({ field }) => (
            <TextField label={t('auth.fullName')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} autoComplete="name" textContentType="name" error={err('fullName')} />
          )} />
          <Controller control={control} name="email" render={({ field }) => (
            <TextField label={t('auth.email')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" error={err('email')} />
          )} />
          <Controller control={control} name="phone" render={({ field }) => (
            <TextField label={t('auth.phone')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="+48 500 100 200" error={err('phone')} />
          )} />
          <Controller control={control} name="password" render={({ field }) => (
            <TextField label={t('auth.password')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} secure autoComplete="new-password" textContentType="newPassword" hint={t('auth.passwordHint')} error={err('password')} />
          )} />
        </>
      ) : (
        <>
          <Controller control={control} name="businessName" render={({ field }) => (
            <TextField label={t('auth.businessName')} value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} autoComplete="organization" error={err('businessName')} />
          )} />
          <Controller control={control} name="businessType" render={({ field }) => (
            <View style={{ gap: 6 }}>
              <Text variant="subhead" tone="secondary">{t('auth.businessType')}</Text>
              <SegmentedControl value={field.value} onChange={field.onChange} options={[{ value: 'solo', label: t('auth.solo') }, { value: 'salon', label: t('auth.salon') }]} />
            </View>
          )} />
          <Controller control={control} name="country" render={({ field }) => (
            <Select
              label={t('auth.country')}
              value={field.value}
              options={COUNTRIES.map((c) => ({ value: c.code, label: countryName(c.code, i18n.language) }))}
              onChange={(code) => {
                field.onChange(code);
                const c = COUNTRIES.find((x) => x.code === code);
                if (c) {
                  setValue('currency', c.currency);
                  setValue('timezone', c.timezone);
                }
              }}
            />
          )} />
          <Controller control={control} name="city" render={({ field }) => (
            <TextField label={`${t('auth.city')} (${t('common.optional')})`} value={field.value ?? ''} onChangeText={field.onChange} autoComplete="postal-address-locality" />
          )} />
          <Controller control={control} name="currency" render={({ field }) => (
            <Select label={t('auth.currency')} value={field.value} options={SUPPORTED_CURRENCIES.map((c) => ({ value: c, label: c }))} onChange={field.onChange} />
          )} />
          <Controller control={control} name="timezone" render={({ field }) => (
            <Select label={t('auth.timezone')} value={field.value} options={TIMEZONES.map((z) => ({ value: z, label: z.replace('_', ' ') }))} onChange={field.onChange} />
          )} />
          <Controller control={control} name="acceptTerms" render={({ field }) => (
            <Checkbox checked={!!field.value} onChange={field.onChange} label={t('auth.acceptTerms')} error={err('acceptTerms')} />
          )} />
          <LegalLinks />
          {signUp.error ? <Text tone="danger" accessibilityRole="alert">{errorMessage(signUp.error, t)}</Text> : null}
        </>
      )}
    </Screen>
  );
}
