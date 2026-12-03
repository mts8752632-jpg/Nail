import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Select, TextField } from '@/components/ui';
import { EU_COUNTRIES } from '../constants';
import type { Address } from '../types';

export function addressComplete(a: Address) {
  return !!(a.line1?.trim() && a.postal_code?.trim() && a.city?.trim() && a.country);
}

export function AddressFields({ value, onChange, error }: { value: Address; onChange: (a: Address) => void; error?: string }) {
  const { t } = useTranslation();
  const set = (k: keyof Address) => (v: string) => onChange({ ...value, [k]: v });
  return (
    <View style={styles.box}>
      <TextField label={t('address.street')} value={value.line1 ?? ''} onChangeText={set('line1')} maxLength={120} error={error} autoComplete="street-address" />
      <TextField label={`${t('address.street2')} (${t('common.optional')})`} value={value.line2 ?? ''} onChangeText={set('line2')} maxLength={120} />
      <View style={styles.row}>
        <TextField label={t('address.postalCode')} value={value.postal_code ?? ''} onChangeText={set('postal_code')} maxLength={12} autoComplete="postal-code" />
        <TextField label={t('address.city')} value={value.city ?? ''} onChangeText={set('city')} maxLength={80} style={styles.flex} />
      </View>
      <Select<string> label={t('address.country')} value={value.country ?? 'PL'} onChange={set('country')}
        options={EU_COUNTRIES.map((c) => ({ value: c, label: t(`countries.${c}`) }))} />
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: 12 }, row: { flexDirection: 'row', gap: 12 }, flex: { flex: 1 } });
