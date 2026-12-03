/**
 * Master-core data layer (stage 2). Every call goes to Supabase RPCs / RLS-protected tables;
 * business rules (conflicts, totals, statuses, segments) live in the database.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Tables, TablesInsert, TablesUpdate } from '@/types/database';
import type {
  AppointmentDefaults, AppointmentDetails, AppointmentStatus, CalendarData, ClientCard, ClientSearchResult, Dashboard,
  PaymentMethod, SeriesResult, Slot,
} from './types';

export const masterKeys = {
  all: ['master'] as const,
  dashboard: (b: string) => ['master', b, 'dashboard'] as const,
  calendar: (b: string, from: string, to: string, staff?: string | null) => ['master', b, 'calendar', from, to, staff ?? 'all'] as const,
  appointment: (id: string) => ['master', 'appointment', id] as const,
  slots: (b: string, staff: string, from: string, to: string, minutes: number, exclude?: string) => ['master', b, 'slots', staff, from, to, minutes, exclude ?? ''] as const,
  clients: (b: string, q: string, segment: string | null, sort: string) => ['master', b, 'clients', q, segment ?? 'all', sort] as const,
  client: (id: string) => ['master', 'client', id] as const,
  defaults: (clientId: string) => ['master', 'defaults', clientId] as const,
  services: (b: string) => ['master', b, 'services'] as const,
  hours: (staff: string) => ['master', 'hours', staff] as const,
  timeOff: (b: string, staff: string) => ['master', b, 'timeoff', staff] as const,
  income: (b: string, from: string, to: string) => ['master', b, 'income', from, to] as const,
};

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(fn, args);
  if (error) throw error;
  return data as T;
}

/** Anything that changes the schedule invalidates all master read models of the business. */
function useInvalidateMaster() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: masterKeys.all });
}

// ---------------------------------------------------------------- dashboard & calendar
export function useDashboard(businessId: string) {
  return useQuery({ queryKey: masterKeys.dashboard(businessId), queryFn: () => rpc<Dashboard>('get_dashboard', { p_business_id: businessId }) });
}

export function useCalendar(businessId: string, from: string, to: string, staffId?: string | null) {
  return useQuery({
    queryKey: masterKeys.calendar(businessId, from, to, staffId),
    queryFn: () => rpc<CalendarData>('get_calendar', { p_business_id: businessId, p_from: from, p_to: to, p_staff_member_id: staffId ?? null }),
    placeholderData: (prev) => prev,
  });
}

export function useAppointment(id: string) {
  return useQuery({ queryKey: masterKeys.appointment(id), enabled: !!id, queryFn: () => rpc<AppointmentDetails>('get_appointment', { p_appointment_id: id }) });
}

export function useSlots(args: { businessId: string; staffId: string | null; from: string; to: string; minutes: number; excludeId?: string }) {
  return useQuery({
    queryKey: masterKeys.slots(args.businessId, args.staffId ?? '', args.from, args.to, args.minutes, args.excludeId),
    enabled: !!args.staffId && args.minutes >= 5,
    queryFn: () => rpc<Slot[]>('get_available_slots', {
      p_business_id: args.businessId, p_staff_member_id: args.staffId, p_date_from: args.from, p_date_to: args.to,
      p_duration_minutes: args.minutes, p_exclude_appointment_id: args.excludeId ?? null,
    }),
  });
}

// ---------------------------------------------------------------- appointment mutations
export type AppointmentInput = {
  businessId: string; clientId: string; startsAt: string; serviceIds: string[]; staffId?: string | null;
  durationMinutes?: number | null; priceMinor?: number | null; note?: string | null; allowOverlap?: boolean; requestId: string;
};

export function useCreateAppointment() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: (v: AppointmentInput) => rpc<Tables<'appointments'>>('create_appointment', {
      p_business_id: v.businessId, p_client_id: v.clientId, p_starts_at: v.startsAt, p_service_ids: v.serviceIds,
      p_staff_member_id: v.staffId ?? null, p_duration_minutes: v.durationMinutes ?? null, p_price_minor: v.priceMinor ?? null,
      p_note: v.note ?? null, p_allow_overlap: v.allowOverlap ?? false, p_client_request_id: v.requestId,
    }),
    onSuccess: invalidate,
  });
}

export function useUpdateAppointment() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: (v: { id: string; startsAt?: string; staffId?: string | null; serviceIds?: string[]; durationMinutes?: number | null; priceMinor?: number | null; note?: string | null; allowOverlap?: boolean }) =>
      rpc<Tables<'appointments'>>('update_appointment', {
        p_appointment_id: v.id, p_starts_at: v.startsAt ?? null, p_staff_member_id: v.staffId ?? null, p_service_ids: v.serviceIds ?? null,
        p_duration_minutes: v.durationMinutes ?? null, p_price_minor: v.priceMinor ?? null, p_note: v.note ?? '', p_allow_overlap: v.allowOverlap ?? null,
      }),
    onSuccess: invalidate,
  });
}

export function useChangeStatus() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: (v: { id: string; status: Exclude<AppointmentStatus, 'completed'> | 'completed'; reason?: string }) =>
      rpc<Tables<'appointments'>>('change_appointment_status', { p_appointment_id: v.id, p_status: v.status, p_reason: v.reason ?? null }),
    onSuccess: invalidate,
  });
}

export function useCompleteVisit() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: (v: { id: string; priceMinor?: number | null; paymentMethod?: PaymentMethod | null; tipMinor?: number; note?: string | null }) =>
      rpc<Tables<'client_visits'>>('complete_visit', {
        p_appointment_id: v.id, p_price_minor: v.priceMinor ?? null, p_payment_method: v.paymentMethod ?? null,
        p_tip_minor: v.tipMinor ?? 0, p_master_note: v.note ?? null,
      }),
    onSuccess: invalidate,
  });
}

export function useCreateSeries() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: (v: { businessId: string; clientId: string; firstStartsAt: string; everyWeeks: number; count: number; serviceIds: string[]; staffId?: string | null; durationMinutes?: number | null; priceMinor?: number | null; note?: string | null }) =>
      rpc<SeriesResult>('create_appointment_series', {
        p_business_id: v.businessId, p_client_id: v.clientId, p_first_starts_at: v.firstStartsAt, p_every_weeks: v.everyWeeks, p_count: v.count,
        p_service_ids: v.serviceIds, p_staff_member_id: v.staffId ?? null, p_duration_minutes: v.durationMinutes ?? null,
        p_price_minor: v.priceMinor ?? null, p_note: v.note ?? null,
      }),
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------- clients
export function useClients(businessId: string, query: string, segment: string | null, sort: string) {
  return useQuery({
    queryKey: masterKeys.clients(businessId, query, segment, sort),
    queryFn: () => rpc<ClientSearchResult>('search_clients', { p_business_id: businessId, p_query: query || null, p_segment: segment, p_sort: sort, p_limit: 200 }),
    placeholderData: (prev) => prev,
  });
}

export function useClientCard(clientId: string) {
  return useQuery({ queryKey: masterKeys.client(clientId), enabled: !!clientId, queryFn: () => rpc<ClientCard>('get_client_card', { p_client_id: clientId }) });
}

export function useAppointmentDefaults(clientId: string | null) {
  return useQuery({
    queryKey: masterKeys.defaults(clientId ?? ''),
    enabled: !!clientId,
    queryFn: () => rpc<AppointmentDefaults>('get_appointment_defaults', { p_client_id: clientId }),
  });
}

export function useSaveClient() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: { id?: string; values: TablesInsert<'clients'> }) => {
      const q = v.id
        ? supabase.from('clients').update(v.values as TablesUpdate<'clients'>).eq('id', v.id).select().single()
        : supabase.from('clients').insert({ ...v.values, source: 'manual' }).select().single();
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteClient() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('clients').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useSavePreferences() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: TablesInsert<'client_preferences'>) => {
      const { error } = await supabase.from('client_preferences').upsert(v, { onConflict: 'client_id' });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useAddNote() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: TablesInsert<'client_notes'>) => {
      const { error } = await supabase.from('client_notes').insert(v);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteNote() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('client_notes').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

/** Health data (GDPR art. 9): consent recorded by the master, then notes; withdrawal erases notes (DB trigger). */
export function useRecordClientConsent() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: { businessId: string; clientId: string; type: 'health_data' | 'marketing_sms' | 'marketing_push' | 'marketing_telegram' | 'photos'; granted: boolean; userId: string }) => {
      const { error } = await supabase.from('consent_records').insert({
        business_id: v.businessId, client_id: v.clientId, consent_type: v.type as Tables<'consent_records'>['consent_type'],
        granted: v.granted, source: 'master_recorded', recorded_by: v.userId,
      });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useAddHealthNote() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: TablesInsert<'client_health_notes'>) => {
      const { error } = await supabase.from('client_health_notes').insert(v);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteHealthNote() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('client_health_notes').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------- visit photos (Storage bucket visit-photos)
export function useUploadVisitPhoto() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: { businessId: string; clientId: string; visitId: string; uri: string; mimeType: string; userId: string }) => {
      const ext = v.mimeType === 'image/png' ? 'png' : v.mimeType === 'image/heic' ? 'heic' : 'jpg';
      const path = `${v.businessId}/${v.clientId}/${v.visitId}-${Date.now()}.${ext}`;
      const body = await (await fetch(v.uri)).arrayBuffer();
      const up = await supabase.storage.from('visit-photos').upload(path, body, { contentType: v.mimeType, upsert: false });
      if (up.error) throw up.error;
      const { error } = await supabase.from('visit_photos').insert({
        business_id: v.businessId, visit_id: v.visitId, client_id: v.clientId, storage_path: path, created_by: v.userId,
      });
      if (error) {
        await supabase.storage.from('visit-photos').remove([path]); // keep storage consistent
        throw error;
      }
    },
    onSuccess: invalidate,
  });
}

export function useDeleteVisitPhoto() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: { id: string; path: string }) => {
      const { error } = await supabase.from('visit_photos').delete().eq('id', v.id);
      if (error) throw error;
      await supabase.storage.from('visit-photos').remove([v.path]);
    },
    onSuccess: invalidate,
  });
}

export function useSignedPhotoUrls(paths: string[]) {
  return useQuery({
    queryKey: ['master', 'photo-urls', ...paths],
    enabled: paths.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('visit-photos').createSignedUrls(paths, 3600);
      if (error) throw error;
      return Object.fromEntries(data.map((d) => [d.path ?? '', d.signedUrl]));
    },
  });
}

// ---------------------------------------------------------------- services
export function useServices(businessId: string) {
  return useQuery({
    queryKey: masterKeys.services(businessId),
    queryFn: async () => {
      const { data, error } = await supabase.from('services').select('*').eq('business_id', businessId).is('deleted_at', null)
        .order('sort_order').order('name');
      if (error) throw error;
      return data;
    },
  });
}

export function useSaveService() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: { id?: string; values: TablesInsert<'services'> }) => {
      const q = v.id
        ? supabase.from('services').update(v.values as TablesUpdate<'services'>).eq('id', v.id).select().single()
        : supabase.from('services').insert(v.values).select().single();
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

/** Services are soft-deleted: past appointments keep their snapshots (A10). */
export function useDeleteService() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('services').update({ deleted_at: new Date().toISOString(), is_active: false }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------- working hours, exceptions, time off
export function useWorkingHours(staffId: string) {
  return useQuery({
    queryKey: masterKeys.hours(staffId),
    queryFn: async () => {
      const { data, error } = await supabase.from('working_hours').select('*').eq('staff_member_id', staffId).order('weekday').order('start_time');
      if (error) throw error;
      return data;
    },
  });
}

export function useSetWorkingHours() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: (v: { staffId: string; hours: { weekday: number; start: string; end: string }[] }) =>
      rpc<Tables<'working_hours'>[]>('set_working_hours', { p_staff_member_id: v.staffId, p_hours: v.hours }),
    onSuccess: invalidate,
  });
}

export function useTimeOff(businessId: string, staffId: string) {
  return useQuery({
    queryKey: masterKeys.timeOff(businessId, staffId),
    queryFn: async () => {
      const today = new Date().toISOString().slice(0, 10);
      const [blocked, exceptions] = await Promise.all([
        supabase.from('blocked_time').select('*').eq('staff_member_id', staffId).gte('ends_at', new Date().toISOString()).order('starts_at'),
        supabase.from('availability').select('*').eq('staff_member_id', staffId).gte('date', today).order('date'),
      ]);
      if (blocked.error) throw blocked.error;
      if (exceptions.error) throw exceptions.error;
      return { blocked: blocked.data, exceptions: exceptions.data };
    },
  });
}

export function useAddBlockedTime() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (v: TablesInsert<'blocked_time'>) => {
      const { data: auth } = await supabase.auth.getSession();
      const { error } = await supabase.from('blocked_time').insert({ ...v, created_by: auth.session?.user.id ?? null });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteBlockedTime() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('blocked_time').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

/** Date exception: day off or custom hours for one date (atomic RPC set_day_exception). */
export function useSetDayException() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: (v: { staffId: string; date: string; closed: boolean; intervals?: { start: string; end: string }[]; note?: string }) =>
      rpc<Tables<'availability'>[]>('set_day_exception', {
        p_staff_member_id: v.staffId, p_date: v.date, p_closed: v.closed, p_intervals: v.intervals ?? [], p_note: v.note ?? null,
      }),
    onSuccess: invalidate,
  });
}

export function useDeleteDayException() {
  const invalidate = useInvalidateMaster();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('availability').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------- income (finance tab, stage 2 scope)
export function useIncome(businessId: string, fromIso: string, toIso: string) {
  return useQuery({
    queryKey: masterKeys.income(businessId, fromIso, toIso),
    queryFn: async () => {
      const { data, error } = await supabase.from('financial_transactions')
        .select('id, type, amount_minor, tip_minor, currency, occurred_at, payment_method, description, client_id, appointment_id, clients(first_name, last_name)')
        .eq('business_id', businessId).is('deleted_at', null).gte('occurred_at', fromIso).lt('occurred_at', toIso)
        .order('occurred_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}
