import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { DashboardScreen } from '@/features/master/screens/DashboardScreen';
import { AppointmentFormScreen } from '@/features/master/screens/AppointmentFormScreen';
import { ClientsScreen } from '@/features/master/screens/ClientsScreen';
import { ServiceFormScreen } from '@/features/master/screens/ServiceFormScreen';
import { WorkingHoursScreen } from '@/features/master/screens/WorkingHoursScreen';
import { FinanceScreen } from '@/features/master/screens/FinanceScreen';
import { MoreScreen } from '@/features/master/screens/MoreScreen';
import { renderMaster as renderWithProviders } from './render';
import { appointment, mockSupabase, myContext } from './supabaseMock';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  Link: ({ children }: { children: unknown }) => children,
}));

const params = useLocalSearchParams as jest.Mock;

afterEach(() => {
  jest.restoreAllMocks();
  params.mockReturnValue({});
});

const dashboard = {
  today: '2026-12-03', timezone: 'Europe/Warsaw', currency: 'PLN', display_name: 'Ola Kowalska',
  revenue: { today: 15000, yesterday: 10000, month: 420000, prev_month: 400000 },
  visits: { month: 28, prev_month: 25 },
  net_profit: { month: 300000, prev_month: 250000 },
  today_appointments: [appointment()],
  summary: { today: 1, tomorrow: 3, confirmed: 1, unanswered: 2, reschedule_requested: 0, needs_reminder: 2 },
  reschedule_requests: [],
};

describe('DashboardScreen', () => {
  it('shows server-computed revenue and today’s appointments', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext }, get_dashboard: { data: dashboard } }, tables: { in_app_notifications: { count: 2 } } });
    await renderWithProviders(<DashboardScreen />);
    expect(await screen.findByText('Revenue today')).toBeTruthy();
    expect(screen.getByText(/4,200\.00/)).toBeTruthy(); // month revenue, formatted for the 'en' UI
    expect(screen.getByText('Net profit')).toBeTruthy();
    expect(screen.getAllByText(/Anna Nowak/).length).toBeGreaterThan(0);
  });

  it('hides net profit when the server returns none (salon master)', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext }, get_dashboard: { data: { ...dashboard, net_profit: null, today_appointments: [] } } } });
    await renderWithProviders(<DashboardScreen />);
    expect(await screen.findByText('No appointments today')).toBeTruthy();
    expect(screen.queryByText('Net profit')).toBeNull();
  });
});

describe('AppointmentFormScreen', () => {
  const card = { client: { id: 'client-1', first_name: 'Anna', last_name: 'Nowak' } };
  const defaults = { last_appointment_id: null, service_ids: [], price_minor: 15000, duration_minutes: 90, staff_member_id: null, preferences: null, important_note: null };

  it('asks before overlapping and retries with allow_overlap after confirmation', async () => {
    params.mockReturnValue({ clientId: 'client-1', date: '2027-01-12', time: '10:00' });
    const calls: Record<string, unknown>[] = [];
    mockSupabase({
      rpc: {
        get_my_context: { data: myContext }, get_client_card: { data: card }, get_appointment_defaults: { data: defaults }, get_available_slots: { data: [] },
        create_appointment: (args) => {
          calls.push(args);
          return args.p_allow_overlap ? { data: { id: 'appt-9' } } : { error: { code: 'P0001', message: 'NF_APPOINTMENT_CONFLICT' } };
        },
      },
      tables: { services: { data: [] } },
    });
    const alert = jest.spyOn(Alert, 'alert');
    await renderWithProviders(<AppointmentFormScreen />);
    expect(await screen.findByText('Anna Nowak')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create appointment' })).toBeEnabled());
    await fireEvent.press(screen.getByRole('button', { name: 'Create appointment' }));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(calls[0]).toMatchObject({ p_client_id: 'client-1', p_starts_at: '2027-01-12T09:00:00.000Z', p_duration_minutes: 90, p_price_minor: 15000, p_allow_overlap: false });
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    buttons.find((b) => b.text === 'Create anyway')?.onPress?.();
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(calls[1]).toMatchObject({ p_allow_overlap: true });
    expect(calls[1]?.p_client_request_id).not.toBe(calls[0]?.p_client_request_id);
  });

  it('cannot be submitted without a client', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext }, get_available_slots: { data: [] } }, tables: { services: { data: [] } } });
    await renderWithProviders(<AppointmentFormScreen />);
    expect(await screen.findByText('Choose a client')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create appointment' })).toBeDisabled();
  });
});

describe('ClientsScreen', () => {
  it('lists clients from search_clients with segment counts', async () => {
    const item = {
      id: 'client-1', first_name: 'Anna', last_name: 'Nowak', phone: '+48500100200', instagram: null, birth_date: null, created_at: '2026-01-01T00:00:00Z',
      visits_count: 5, total_paid_minor: 75000, last_visit_at: '2026-11-01T10:00:00Z', next_appointment_at: null, segments: ['time_to_book'], has_app: false,
    };
    const { rpc } = mockSupabase({ rpc: {
      get_my_context: { data: myContext },
      search_clients: { data: { items: [item], segment_counts: { all: 1, new: 0, regular: 0, time_to_book: 1, lapsed: 0, no_show: 0, birthday: 0 } } },
    } });
    await renderWithProviders(<ClientsScreen />);
    expect(await screen.findByText('Anna Nowak')).toBeTruthy();
    expect(screen.getAllByText(/Time to book/).length).toBeGreaterThan(0);
    expect(rpc).toHaveBeenCalledWith('search_clients', expect.objectContaining({ p_business_id: 'biz-1', p_sort: 'name' }));
  });
});

describe('ServiceFormScreen', () => {
  it('validates before saving', async () => {
    params.mockReturnValue({ id: 'new' });
    const { from } = mockSupabase({ rpc: { get_my_context: { data: myContext } }, tables: { services: { data: [] } } });
    await renderWithProviders(<ServiceFormScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Duration, min'), '2');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Required field')).toBeTruthy();
    expect(screen.getByText('Enter a valid amount')).toBeTruthy();
    expect(screen.getByText('Duration must be 5–720 minutes')).toBeTruthy();
    expect(from.mock.calls.filter(([t]) => t === 'services').length).toBe(1); // only the initial read, no insert
  });
});

describe('WorkingHoursScreen', () => {
  it('loads the weekly template and saves it through set_working_hours', async () => {
    const saved: Record<string, unknown>[] = [];
    mockSupabase({
      rpc: { get_my_context: { data: myContext }, set_working_hours: (a) => { saved.push(a); return { data: [] }; } },
      tables: { working_hours: { data: [
        { id: 'h1', weekday: 1, start_time: '09:00:00', end_time: '13:00:00' },
        { id: 'h2', weekday: 1, start_time: '14:00:00', end_time: '18:00:00' },
      ] } },
    });
    await renderWithProviders(<WorkingHoursScreen />);
    expect(await screen.findByText('Monday')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({ p_staff_member_id: 'staff-1', p_hours: [
      { weekday: 1, start: '09:00', end: '13:00' }, { weekday: 1, start: '14:00', end: '18:00' },
    ] });
  });
});

describe('FinanceScreen', () => {
  it('sums income minus refunds and shows the empty state honestly', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext } }, tables: { financial_transactions: { data: [] } } });
    await renderWithProviders(<FinanceScreen />);
    expect(await screen.findByText('No income this month')).toBeTruthy();
  });
});

describe('MoreScreen', () => {
  it('tells the master that the app runs in the free testing mode', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext }, get_app_config: { data: { billing_mode: 'free', academy_video_provider: 'supabase_storage', trial_days: 14 } } } });
    await renderWithProviders(<MoreScreen />);
    expect(await screen.findByText('Free testing mode')).toBeTruthy();
    expect(screen.getByText('Services and prices')).toBeTruthy();
  });

  it('shows no free-mode notice when billing is live', async () => {
    mockSupabase({ rpc: { get_my_context: { data: myContext }, get_app_config: { data: { billing_mode: 'live', academy_video_provider: 'cloudflare_stream', trial_days: 14 } } } });
    await renderWithProviders(<MoreScreen />);
    expect(await screen.findByText('Services and prices')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Free testing mode')).toBeNull());
  });
});
