import { dayIsValid, nextRange } from '@/features/master/screens/WorkingHoursScreen';
import { blockedRange } from '@/features/master/screens/TimeOffScreen';
import { summarizeIncome } from '@/features/master/screens/FinanceScreen';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}) }));

describe('working hours rules (mirror NF_HOURS_OVERLAP)', () => {
  it('accepts touching intervals and rejects overlaps and inverted ranges', () => {
    expect(dayIsValid([{ start: '09:00', end: '13:00' }, { start: '13:00', end: '18:00' }])).toBe(true);
    expect(dayIsValid([{ start: '14:00', end: '18:00' }, { start: '09:00', end: '14:30' }])).toBe(false);
    expect(dayIsValid([{ start: '18:00', end: '09:00' }])).toBe(false);
    expect(dayIsValid([])).toBe(true);
  });
  it('proposes the next interval after the last one, clamped to the day', () => {
    expect(nextRange([])).toEqual({ start: '10:00', end: '12:00' });
    expect(nextRange([{ start: '09:00', end: '13:00' }])).toEqual({ start: '13:00', end: '15:00' });
    expect(nextRange([{ start: '20:00', end: '23:30' }])).toEqual({ start: '23:00', end: '23:55' });
  });
});

describe('blockedRange (business time zone, DST)', () => {
  it('covers whole local days for an all-day vacation across the DST change', () => {
    expect(blockedRange({ from: '2027-03-27', to: '2027-03-28', allDay: true, startTime: '', endTime: '' }, 'Europe/Warsaw')).toEqual({
      starts_at: '2027-03-26T23:00:00.000Z', ends_at: '2027-03-28T22:00:00.000Z',
    });
  });
  it('uses local wall-clock times and rejects empty ranges', () => {
    expect(blockedRange({ from: '2027-07-01', to: '2027-07-01', allDay: false, startTime: '13:00', endTime: '14:00' }, 'Europe/Warsaw'))
      .toEqual({ starts_at: '2027-07-01T11:00:00.000Z', ends_at: '2027-07-01T12:00:00.000Z' });
    expect(blockedRange({ from: '2027-07-01', to: '2027-07-01', allDay: false, startTime: '14:00', endTime: '13:00' }, 'Europe/Warsaw')).toBeNull();
  });
});

describe('summarizeIncome', () => {
  it('subtracts refunds, counts paid visits and keeps tips separate', () => {
    const s = summarizeIncome([
      { type: 'income', amount_minor: 15000, tip_minor: 2000, payment_method: 'card' },
      { type: 'income', amount_minor: 10000, tip_minor: 0, payment_method: 'cash' },
      { type: 'refund', amount_minor: 5000, tip_minor: 0, payment_method: 'card' },
    ]);
    expect(s).toEqual({ net: 20000, tips: 2000, visits: 2, byMethod: { card: 10000, cash: 10000 } });
  });
});
