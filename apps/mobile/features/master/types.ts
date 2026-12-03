/** Read-model shapes returned by the stage-2 RPCs (supabase/migrations/20261203001200_master_core.sql). */
import type { Tables } from '@/types/database';

export type AppointmentStatus = 'active' | 'confirmed' | 'reschedule_requested' | 'completed' | 'no_show' | 'cancelled';
export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'online' | 'other';
export type Segment = 'new' | 'regular' | 'time_to_book' | 'lapsed' | 'no_show' | 'birthday';

export type ClientPrefsSummary = {
  drink: string | null; drink_preparation: string | null; colors: string[]; nail_shapes: string[];
  movie_preference: string | null; no_movies: boolean; conversation: 'talkative' | 'quiet' | 'no_preference' | null;
} | null;

export type AppointmentView = {
  id: string; business_id: string; staff_member_id: string; staff_name: string;
  starts_at: string; ends_at: string; status: AppointmentStatus; source: 'master' | 'online' | 'telegram' | 'import';
  price_minor: number; currency: string; note: string | null; client_comment: string | null;
  reschedule_note: string | null; cancellation_reason: string | null;
  payment_status: 'unpaid' | 'partially_paid' | 'paid' | 'refunded'; allow_overlap: boolean; confirmed_at: string | null;
  client: { id: string; first_name: string; last_name: string | null; phone: string | null; important_note: string | null };
  preferences: ClientPrefsSummary;
  services: { service_id: string | null; name: string; price_minor: number; duration_minutes: number }[];
  visit_id: string | null;
};

export type AppointmentDetails = AppointmentView & {
  history: { from: AppointmentStatus | null; to: AppointmentStatus; actor: string; reason: string | null; at: string }[];
};

export type CalendarData = {
  timezone: string;
  appointments: AppointmentView[];
  blocked: { id: string; staff_member_id: string; kind: string; starts_at: string; ends_at: string; reason: string | null }[];
  work: { staff_member_id: string; day: string; starts_at: string; ends_at: string }[];
  exceptions: { id: string; staff_member_id: string; date: string; is_closed: boolean; start_time: string | null; end_time: string | null; note: string | null }[];
};

export type Slot = { starts_at: string; ends_at: string };

export type ClientListItem = {
  id: string; first_name: string; last_name: string | null; phone: string | null; instagram: string | null;
  birth_date: string | null; created_at: string; visits_count: number; total_paid_minor: number;
  last_visit_at: string | null; next_appointment_at: string | null; segments: Segment[]; has_app: boolean;
};
export type SegmentCounts = Record<Segment | 'all', number>;
export type ClientSearchResult = { items: ClientListItem[]; segment_counts: SegmentCounts };

export type ClientMetrics = {
  visits_count: number; total_paid_minor: number; avg_check_minor: number | null; avg_interval_days: number | null;
  last_visit_at: string | null; next_appointment_at: string | null; cancellations: number; no_shows: number; segments: Segment[];
};

export type VisitView = {
  id: string; visited_at: string; service_summary: string; price_minor: number; currency: string; duration_minutes: number;
  master_note: string | null; appointment_id: string | null; status: AppointmentStatus | null;
  photos: { id: string; storage_path: string; is_shared_with_client: boolean }[];
  next_appointment_at: string | null;
};

export type ClientCard = {
  client: Tables<'clients'>;
  has_app: boolean;
  preferences: Tables<'client_preferences'> | null;
  metrics: ClientMetrics | null;
  notes: Tables<'client_notes'>[];
  health: { can_access: boolean; consent: boolean; notes: Tables<'client_health_notes'>[] };
  consents: Partial<Record<string, boolean>>;
  visits: VisitView[];
  upcoming: AppointmentView[];
};

export type AppointmentDefaults = {
  last_appointment_id: string | null; service_ids: string[]; price_minor: number | null; duration_minutes: number | null;
  staff_member_id: string | null; preferences: Tables<'client_preferences'> | null; important_note: string | null;
};

export type Dashboard = {
  today: string; timezone: string; currency: string; display_name: string | null;
  revenue: { today: number; yesterday: number; month: number; prev_month: number };
  visits: { month: number; prev_month: number };
  net_profit: { month: number; prev_month: number } | null;
  today_appointments: AppointmentView[];
  summary: { today: number; tomorrow: number; confirmed: number; unanswered: number; reschedule_requested: number; needs_reminder: number };
  reschedule_requests: AppointmentView[];
};

export type SeriesResult = { created: { id: string; starts_at: string }[]; conflicts: { starts_at: string; code: string }[] };
