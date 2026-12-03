import { normalizePhone } from '@nailflow/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BottomSheet, Button, Divider, ListRow, LoadingState, SearchField, Text, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useClients, useSaveClient } from '../api';

export type PickedClient = { id: string; name: string };

/** Client selection with search and inline creation (spec §7.2 «создать новую клиентку прямо из формы»). */
export function ClientPicker({ visible, onClose, onPick, businessId, country }: {
  visible: boolean; onClose: () => void; onPick: (c: PickedClient) => void; businessId: string; country: string;
}) {
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const list = useClients(businessId, query.trim(), null, 'last_visit');
  const save = useSaveClient();

  const create = () => {
    const e164 = phone.trim() ? normalizePhone(phone, country) : null;
    if (phone.trim() && !e164) return setPhoneError(t('validation.phone'));
    if (!first.trim()) return;
    save.mutate({ values: { business_id: businessId, first_name: first.trim(), last_name: last.trim() || null, phone: e164 } }, {
      onSuccess: (c) => {
        onPick({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') });
        setCreating(false); setFirst(''); setLast(''); setPhone('');
      },
      onError: (e) => toast(errorMessage(e, t), 'error'),
    });
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={creating ? t('clients.newClient') : t('appointment.chooseClient')}>
      {creating ? (
        <View style={styles.gap}>
          <TextField label={t('clients.firstName')} value={first} onChangeText={setFirst} autoFocus autoCapitalize="words" textContentType="givenName" />
          <TextField label={`${t('clients.lastName')} (${t('common.optional')})`} value={last} onChangeText={setLast} autoCapitalize="words" textContentType="familyName" />
          <TextField label={`${t('clients.phone')} (${t('common.optional')})`} value={phone} onChangeText={(v) => { setPhone(v); setPhoneError(undefined); }}
            keyboardType="phone-pad" textContentType="telephoneNumber" error={phoneError} />
          <Button title={t('clients.createAndPick')} onPress={create} loading={save.isPending} disabled={!first.trim()} />
          <Button title={t('common.back')} variant="ghost" onPress={() => setCreating(false)} />
        </View>
      ) : (
        <View style={styles.gap}>
          <SearchField value={query} onChangeText={setQuery} placeholder={t('clients.searchPlaceholder')} />
          <ListRow icon="person-add-outline" title={t('clients.newClient')} onPress={() => { setCreating(true); setFirst(query.trim()); }} />
          <Divider />
          {list.isPending ? <LoadingState /> : list.error ? <Text tone="danger">{errorMessage(list.error, t)}</Text> : (
            list.data.items.slice(0, 30).map((c) => {
              const name = [c.first_name, c.last_name].filter(Boolean).join(' ');
              return <ListRow key={c.id} title={name} subtitle={c.phone} onPress={() => onPick({ id: c.id, name })} />;
            })
          )}
          {list.data && list.data.items.length === 0 ? <Text variant="footnote" tone="secondary">{t('clients.nothingFound')}</Text> : null}
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ gap: { gap: 12, paddingBottom: 16 } });
