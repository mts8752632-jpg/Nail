/**
 * iPhone calendar integration via EventKit (spec §7.6), ONE-WAY: NAILFLOW → device calendar.
 * Events are created only for appointments, remembered by id, updated on change and deleted on
 * cancellation — only events this app created. Changes made in the device calendar are never
 * read back (spec: no automatic changes to NAILFLOW records without conflict-resolution logic).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

type SyncState = {
  enabled: boolean;
  calendarId: string | null;
  events: Record<string, string>; // appointmentId → eventId
  setEnabled: (v: boolean) => void;
  setCalendarId: (id: string | null) => void;
  remember: (appointmentId: string, eventId: string) => void;
  forget: (appointmentId: string) => void;
};

export const useCalendarSyncStore = create<SyncState>()(
  persist(
    (set) => ({
      enabled: false,
      calendarId: null,
      events: {},
      setEnabled: (enabled) => set({ enabled }),
      setCalendarId: (calendarId) => set({ calendarId }),
      remember: (id, eventId) => set((s) => ({ events: { ...s.events, [id]: eventId } })),
      forget: (id) => set((s) => {
        const { [id]: _removed, ...rest } = s.events;
        return { events: rest };
      }),
    }),
    { name: 'nailflow.calendar-sync', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

export async function requestCalendarAccess(): Promise<boolean> {
  const { status } = await Calendar.requestCalendarPermissionsAsync();
  return status === 'granted';
}

export async function writableCalendars() {
  const list = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  return list.filter((c) => c.allowsModifications).map((c) => ({ id: c.id, title: c.title, color: c.color, source: c.source?.name ?? '' }));
}

export async function defaultCalendarId(): Promise<string | null> {
  if (Platform.OS === 'ios') return (await Calendar.getDefaultCalendarAsync()).id;
  return (await writableCalendars())[0]?.id ?? null;
}

export type SyncableAppointment = {
  id: string; startsAt: string; endsAt: string; status: string; title: string; notes?: string | null; timeZone: string;
};

/** Creates, updates or removes the device event of one appointment. Never throws into UI flows: returns an error instead. */
export async function syncAppointmentToDevice(a: SyncableAppointment, opts: { force?: boolean } = {}): Promise<{ ok: true } | { ok: false; error: unknown }> {
  const s = useCalendarSyncStore.getState();
  if (!opts.force && (!s.enabled || !s.calendarId)) return { ok: true };
  try {
    // A one-off «Add to iPhone calendar» uses the chosen calendar or the device default.
    const calendarId = s.calendarId ?? (opts.force ? await defaultCalendarId() : null);
    if (!calendarId) return { ok: true };
    const existing = s.events[a.id];
    if (a.status === 'cancelled' || a.status === 'no_show') {
      if (existing) {
        await Calendar.deleteEventAsync(existing).catch(() => undefined); // already deleted by the user
        s.forget(a.id);
      }
      return { ok: true };
    }
    const details = { title: a.title, startDate: new Date(a.startsAt), endDate: new Date(a.endsAt), notes: a.notes ?? undefined, timeZone: a.timeZone };
    if (existing) {
      try {
        await Calendar.updateEventAsync(existing, details);
        return { ok: true };
      } catch {
        s.forget(a.id); // event deleted in the device calendar → recreate it
      }
    }
    const eventId = await Calendar.createEventAsync(calendarId, details);
    s.remember(a.id, eventId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}
