import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { requestCalendarAccess, syncAppointmentToDevice, useCalendarSyncStore } from './calendarSync';
import type { AppointmentView } from './types';

/** After a server change, mirror the appointment into the iPhone calendar (if the master enabled it). */
export function useDeviceSync() {
  const { t } = useTranslation();
  const toast = useToast((s) => s.show);
  return async (appointmentId: string, timezone: string, force = false): Promise<boolean> => {
    if (!force && !useCalendarSyncStore.getState().enabled) return false;
    if (force && !(await requestCalendarAccess())) {
      toast(t('calendarSync.noPermission'), 'error');
      return false;
    }
    const { data, error } = await supabase.rpc('get_appointment', { p_appointment_id: appointmentId });
    if (error || !data) { toast(t('calendarSync.failed'), 'error'); return false; }
    const a = data as unknown as AppointmentView;
    const name = [a.client.first_name, a.client.last_name].filter(Boolean).join(' ');
    const res = await syncAppointmentToDevice({
      id: a.id, startsAt: a.starts_at, endsAt: a.ends_at, status: a.status, timeZone: timezone,
      title: `${name} · ${a.services.map((s) => s.name).join(', ') || t('appointment.noService')}`,
      notes: [a.note, a.client.phone].filter(Boolean).join('\n'),
    }, { force });
    if (!res.ok) toast(t('calendarSync.failed'), 'error');
    return res.ok;
  };
}
