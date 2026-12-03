/// <reference types="node" />
import en from '@/locales/en.json';
import pl from '@/locales/pl.json';
import ru from '@/locales/ru.json';
import uk from '@/locales/uk.json';
import { ERROR_CODES } from '@nailflow/shared';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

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
  it('every literal translation key used in the source exists (plural base keys included)', () => {
    const keys = new Set(base.map((k) => k.replace(/_(one|few|many|other)$/, '')));
    const namespaces = new Set(base.map((k) => k.split('.')[0]));
    const root = join(__dirname, '..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name.startsWith('.') || name === 'tests') continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(name)) files.push(p);
      }
    };
    for (const d of ['app', 'features', 'components', 'lib']) walk(join(root, d));
    const missing: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*(?:[^'"`()]*\?\s*)?['"]([a-z]+(?:\.[A-Za-z_]+)+)['"]/g)) {
        const key = m[1]!;
        if (namespaces.has(key.split('.')[0]!) && !keys.has(key)) missing.push(`${key} (${file.slice(root.length)})`);
      }
    }
    expect(missing).toEqual([]);
  });
  it('plural keys have every form needed by ru/pl/uk', () => {
    const plurals = new Set(base.filter((k) => /_(one|few|many|other)$/.test(k)).map((k) => k.replace(/_(one|few|many|other)$/, '')));
    for (const p of plurals) for (const f of ['one', 'few', 'many', 'other']) expect(base).toContain(`${p}_${f}`);
  });
});
