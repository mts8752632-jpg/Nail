import en from '@/locales/en.json';
import pl from '@/locales/pl.json';
import ru from '@/locales/ru.json';
import uk from '@/locales/uk.json';
import { ERROR_CODES } from '@nailflow/shared';

const flatten = (o: object, prefix = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

describe('locales (spec §23)', () => {
  const base = flatten(en).sort();
  it.each([['pl', pl], ['ru', ru], ['uk', uk]])('%s has exactly the same keys as en', (_l, res) => {
    expect(flatten(res).sort()).toEqual(base);
  });
  it('every domain error code has a translation', () => {
    for (const code of ERROR_CODES) expect(base).toContain(`errors.${code}`);
  });
  it('interpolation placeholders match across languages', () => {
    const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join();
    const get = (o: any, key: string) => key.split('.').reduce((a, k) => a[k], o) as string;
    for (const key of base) for (const res of [pl, ru, uk]) expect(ph(get(res, key))).toBe(ph(get(en, key)));
  });
});
