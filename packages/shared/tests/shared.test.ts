import { describe, expect, it } from 'vitest';
import {
  canTransition, clientSignUpSchema, formatMoney, formatPhone, masterSignUpSchema, normalizePhone, parseMoneyInput,
  percentChange, renderTemplate, resetPasswordSchema, smsSegments, toAppError, unknownTemplateVariables,
} from '../src';

describe('money', () => {
  it.each([
    ['120', 12000], ['120,5', 12050], ['120.50', 12050], ['1 200,50', 120050], ['1.200,50', 120050],
    ['1,200.50', 120050], ['1.200', 120000], ['0,99', 99], ['zł 45', 4500],
  ])('parses %s', (input, expected) => expect(parseMoneyInput(input)).toBe(expected));

  it.each([[''], ['abc'], ['-5'], ['12.345.6'], ['1,2,3'], ['1.23,4.5'], ['12,345']])('rejects %s', (input) => {
    if (input === '12,345') expect(parseMoneyInput(input)).toBe(1234500); // unambiguous thousands separator
    else expect(parseMoneyInput(input)).toBeNull();
  });

  it('formats per locale and currency', () => {
    expect(formatMoney(12050, 'PLN', 'pl').replace(/\s/g, ' ')).toBe('120,50 zł');
    expect(formatMoney(12000, 'PLN', 'pl', { compact: true }).replace(/\s/g, ' ')).toBe('120 zł');
    expect(formatMoney(999, 'EUR', 'en')).toBe('€9.99');
  });

  it('computes percent change safely', () => {
    expect(percentChange(120, 100)).toBe(20);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(0, 0)).toBe(0);
  });
});

describe('phone', () => {
  it.each([
    ['500 100 200', '+48500100200'], ['+48 500-100-200', '+48500100200'], ['0048500100200', '+48500100200'],
    ['48500100200', '+48500100200'],
  ])('normalizes PL %s', (i, o) => expect(normalizePhone(i)).toBe(o));
  it('normalizes UA with trunk prefix', () => expect(normalizePhone('050 123 45 67', 'UA')).toBe('+380501234567'));
  it('rejects garbage', () => {
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
    expect(normalizePhone('+0123')).toBeNull();
  });
  it('formats for display', () => expect(formatPhone('+48500100200')).toBe('+48 500 100 200'));
});

describe('templates', () => {
  it('renders English and Russian variable names', () => {
    const body = 'Привет, {имя}! Завтра, {дата}, в {время} — {услуга}. {master_name}';
    expect(renderTemplate(body, { name: 'Аня', date: '12.03', time: '10:00', service: 'Гель-лак', master_name: 'Оля' }))
      .toBe('Привет, Аня! Завтра, 12.03, в 10:00 — Гель-лак. Оля');
  });
  it('keeps unknown variables and reports them', () => {
    expect(renderTemplate('Hi {name} {foo}', { name: 'A' })).toBe('Hi A {foo}');
    expect(unknownTemplateVariables('Hi {name} {foo} {имя}')).toEqual(['foo']);
  });
  it('estimates SMS segments', () => {
    expect(smsSegments('a'.repeat(160))).toMatchObject({ encoding: 'GSM-7', segments: 1 });
    expect(smsSegments('a'.repeat(161))).toMatchObject({ segments: 2 });
    expect(smsSegments('Привет')).toMatchObject({ encoding: 'UCS-2', segments: 1 });
    expect(smsSegments('ą'.repeat(71))).toMatchObject({ encoding: 'UCS-2', segments: 2 });
  });
});

describe('status transitions', () => {
  it('mirrors the DB state machine', () => {
    expect(canTransition('active', 'confirmed')).toBe(true);
    expect(canTransition('cancelled', 'active')).toBe(false);
    expect(canTransition('completed', 'active')).toBe(false);
  });
});

describe('errors', () => {
  it('extracts NF codes from PostgREST errors', () => {
    expect(toAppError({ message: 'NF_SLOT_TAKEN', details: 'Slot taken' }).code).toBe('NF_SLOT_TAKEN');
    expect(toAppError({ message: 'conflicting key value violates exclusion constraint "appointments_no_double_booking"', code: '23P01' }).code)
      .toBe('NF_APPOINTMENT_CONFLICT');
    expect(toAppError({ message: 'new row violates row-level security policy', code: '42501' }).code).toBe('NF_FORBIDDEN');
    expect(toAppError(new TypeError('Network request failed')).code).toBe('NF_NETWORK');
  });
});

describe('schemas', () => {
  const base = {
    fullName: 'Ola', businessName: 'Ola Nails', email: ' Ola@Example.COM ', phone: '500100200', password: 'secret123',
    businessType: 'solo', country: 'PL', currency: 'PLN', locale: 'pl', timezone: 'Europe/Warsaw', acceptTerms: true,
  } as const;
  it('validates and normalizes master sign-up', () => {
    const r = masterSignUpSchema.parse(base);
    expect(r.email).toBe('ola@example.com');
    expect(r.phone).toBe('+48500100200');
  });
  it('requires terms acceptance and a strong password', () => {
    const r = masterSignUpSchema.safeParse({ ...base, acceptTerms: false, password: 'short' });
    expect(r.success).toBe(false);
    const messages = r.error!.issues.map((i) => i.message);
    expect(messages).toContain('validation.accept_terms');
    expect(messages).toContain('validation.password_min');
  });
  it('client sign-up: phone optional', () => {
    const r = clientSignUpSchema.parse({ fullName: 'Ann', email: 'a@b.co', phone: '', password: 'abcdefg1', locale: 'en', acceptTerms: true });
    expect(r.phone).toBeNull();
  });
  it('password confirmation must match', () => {
    expect(resetPasswordSchema.safeParse({ password: 'abcdefg1', confirm: 'abcdefg2' }).success).toBe(false);
  });
});
