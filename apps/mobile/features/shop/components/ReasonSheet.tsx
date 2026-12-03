import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BottomSheet, Button, TextField } from '@/components/ui';

/** Collects the mandatory reason for a rejection / block / suspension (it is sent to the supplier). */
export function ReasonSheet({ visible, title, onClose, onSubmit, loading }: { visible: boolean; title: string; onClose: () => void; onSubmit: (reason: string) => void; loading: boolean }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  useEffect(() => { if (visible) { setReason(''); setError(undefined); } }, [visible]);
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title}>
      <View style={{ gap: 12 }}>
        <TextField label={t('shopAdmin.reason')} value={reason} onChangeText={setReason} multiline maxLength={1000} error={error} hint={t('shopAdmin.reasonHint')} />
        <Button title={t('common.confirm')} variant="danger" loading={loading}
          onPress={() => (reason.trim() ? onSubmit(reason.trim()) : setError(t('validation.required')))} />
      </View>
    </BottomSheet>
  );
}
