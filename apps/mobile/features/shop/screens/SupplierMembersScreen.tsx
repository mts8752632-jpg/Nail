import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, ErrorState, IconButton, ListRow, LoadingState, Screen, Select, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useAddMember, useRemoveMember, useSupplierMembers, useSupplierOverview } from '../api';
import { ScreenHeader } from '../components/ScreenHeader';
import { canDo, useSupplierId } from '../hooks';
import { SUPPLIER_ROLES, type SupplierRole } from '../types';

type AssignableRole = Exclude<SupplierRole, 'owner'>;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Store team: roles owner / manager / catalog / orders / finance (only the owner manages the team). */
export function SupplierMembersScreen() {
  const supplierId = useSupplierId();
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const overview = useSupplierOverview(supplierId);
  const q = useSupplierMembers(supplierId);
  const add = useAddMember();
  const remove = useRemoveMember();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignableRole>('catalog');
  const [error, setError] = useState<string>();
  const manage = canDo(overview.data?.supplier.role, 'members');
  const onErr = (e: unknown) => toast(errorMessage(e, t), 'error');

  const invite = () => {
    if (!EMAIL.test(email.trim())) { setError(t('validation.email')); return; }
    setError(undefined);
    add.mutate({ supplierId, email, role }, { onSuccess: () => { setEmail(''); toast(t('supplier.memberAdded')); }, onError: onErr });
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <ScreenHeader title={t('supplier.members')} />
      {q.isPending ? <LoadingState /> : q.error ? <ErrorState message={errorMessage(q.error, t)} onRetry={() => void q.refetch()} /> : (
        <Card padded={false}>
          {q.data.map((m, i) => (
            <View key={m.id} style={styles.row}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.line}>
                <View style={styles.flex}><ListRow icon="person-circle-outline" title={m.name || m.email} subtitle={`${m.email} · ${t(`supplierRole.${m.role}`)}`} /></View>
                {manage && m.role !== 'owner' ? (
                  <IconButton icon="person-remove-outline" label={t('supplier.removeMember')} onPress={() => Alert.alert(t('supplier.removeMember'), m.email, [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('common.delete'), style: 'destructive', onPress: () => remove.mutate(m.id, { onError: onErr }) },
                  ])} />
                ) : null}
              </View>
            </View>
          ))}
        </Card>
      )}
      <Card>
        {SUPPLIER_ROLES.map((r) => <Text key={r} variant="footnote" tone="secondary">{`${t(`supplierRole.${r}`)} — ${t(`supplierRoleHint.${r}`)}`}</Text>)}
      </Card>
      {manage ? (
        <>
          <Text variant="subhead" tone="secondary">{t('supplier.addMember')}</Text>
          <TextField label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" error={error} hint={t('supplier.memberHint')} />
          <Select<AssignableRole> label={t('supplier.role')} value={role} onChange={setRole} options={SUPPLIER_ROLES.map((r) => ({ value: r, label: t(`supplierRole.${r}`) }))} />
          <Button title={t('supplier.addMember')} onPress={invite} loading={add.isPending} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ row: {}, line: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 }, flex: { flex: 1 } });
