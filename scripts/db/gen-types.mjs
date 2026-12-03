#!/usr/bin/env node
/**
 * Generates apps/mobile/types/database.ts (supabase-js `Database` shape) from the local database
 * created by `scripts/db/local.sh reset`. Equivalent to `supabase gen types typescript` for the
 * public schema, but works without Docker. Run: `pnpm db:types`.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = resolve(root, 'apps/mobile/types/database.ts');
const client = new pg.Client({ host: '127.0.0.1', port: Number(process.env.NF_DB_PORT ?? 54329), user: 'postgres', database: process.env.NF_DB_NAME ?? 'nailflow_test' });
await client.connect();

const enums = (await client.query(`
  select t.typname as name, array_agg(e.enumlabel::text order by e.enumsortorder) as values
  from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public' group by t.typname order by t.typname`)).rows;
const enumNames = new Set(enums.map((e) => e.name));

const columns = (await client.query(`
  select c.relname as table, a.attname as column, format_type(a.atttypid, a.atttypmod) as type,
         t.typname as udt, t.typcategory as category, et.typname as elem_udt,
         not a.attnotnull as nullable, (a.atthasdef or a.attidentity <> '' or a.attgenerated <> '') as has_default,
         a.attgenerated <> '' as generated
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid and c.relkind in ('r', 'v')
  join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
  join pg_type t on t.oid = a.atttypid
  left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
  where a.attnum > 0 and not a.attisdropped
  order by c.relname, a.attnum`)).rows;

const fns = (await client.query(`
  select p.proname as name, pg_get_function_identity_arguments(p.oid) as args,
         p.proargnames as arg_names, p.proargmodes as arg_modes,
         array(select format_type(x, null) from unnest(p.proargtypes) x) as arg_types,
         array(select t.typname::text from unnest(p.proargtypes) with ordinality as x(oid, ord) join pg_type t on t.oid = x.oid order by x.ord) as arg_udts,
         p.pronargdefaults as n_defaults, p.proretset as returns_set,
         rt.typname::text as ret_udt, rt.typtype as ret_kind, format_type(p.prorettype, null) as ret_type
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type rt on rt.oid = p.prorettype
  where n.nspname = 'public' and p.prokind = 'f'
    and has_function_privilege('authenticated', p.oid, 'execute')
  order by p.proname`)).rows;

// Foreign keys between public tables → supabase-js `Relationships`, so typed embeds (`clients(first_name)`) resolve.
const fks = (await client.query(`
  select con.conname as name, src.relname as table, dst.relname as ref,
         array(select a.attname::text from unnest(con.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o) as cols,
         array(select a.attname::text from unnest(con.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o) as ref_cols,
         exists (select 1 from pg_index i where i.indrelid = con.conrelid and i.indisunique and (i.indkey::int2[])::int2[] @> con.conkey and cardinality(con.conkey) = i.indnatts) as one_to_one
  from pg_constraint con
  join pg_class src on src.oid = con.conrelid join pg_namespace sn on sn.oid = src.relnamespace and sn.nspname = 'public'
  join pg_class dst on dst.oid = con.confrelid join pg_namespace dn on dn.oid = dst.relnamespace and dn.nspname = 'public'
  where con.contype = 'f' order by src.relname, con.conname`)).rows;
const relsOf = (table) => fks.filter((f) => f.table === table).map((f) =>
  `          { foreignKeyName: '${f.name}'; columns: [${f.cols.map((c) => `'${c}'`).join(', ')}]; isOneToOne: ${f.one_to_one}; referencedRelation: '${f.ref}'; referencedColumns: [${f.ref_cols.map((c) => `'${c}'`).join(', ')}] },`).join('\n');

function tsType(udt, category, elemUdt) {
  if (category === 'A') return `${tsType(elemUdt, null, null)}[]`;
  if (enumNames.has(udt)) return `Database['public']['Enums']['${udt}']`;
  switch (udt) {
    case 'int2': case 'int4': case 'float4': case 'float8': case 'numeric': case 'int8': return 'number';
    case 'bool': return 'boolean';
    case 'json': case 'jsonb': return 'Json';
    case 'uuid': case 'text': case 'varchar': case 'bpchar': case 'date': case 'time': case 'timetz':
    case 'timestamp': case 'timestamptz': case 'interval': case 'tstzrange': case 'citext': return 'string';
    default: return 'unknown';
  }
}

const tables = new Map();
for (const c of columns) {
  if (!tables.has(c.table)) tables.set(c.table, []);
  tables.get(c.table).push(c);
}
const tableNames = new Set(tables.keys());

let s = `/* eslint-disable */\n// AUTO-GENERATED by scripts/db/gen-types.mjs from supabase/migrations. Do not edit by hand.\n\n`;
s += `export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];\n\n`;
s += `export type Database = {\n  public: {\n    Tables: {\n`;
for (const [name, cols] of tables) {
  const row = cols.map((c) => `          ${c.column}: ${tsType(c.udt, c.category, c.elem_udt)}${c.nullable ? ' | null' : ''};`).join('\n');
  const ins = cols.filter((c) => !c.generated).map((c) => `          ${c.column}${c.nullable || c.has_default ? '?' : ''}: ${tsType(c.udt, c.category, c.elem_udt)}${c.nullable ? ' | null' : ''};`).join('\n');
  const upd = cols.filter((c) => !c.generated).map((c) => `          ${c.column}?: ${tsType(c.udt, c.category, c.elem_udt)}${c.nullable ? ' | null' : ''};`).join('\n');
  s += `      ${name}: {\n        Row: {\n${row}\n        };\n        Insert: {\n${ins}\n        };\n        Update: {\n${upd}\n        };\n        Relationships: [${relsOf(name) ? `\n${relsOf(name)}\n        ` : ''}];\n      };\n`;
}
s += `    };\n    Views: { [_ in never]: never };\n    Functions: {\n`;
const byName = new Map();
for (const f of fns) {
  if (!byName.has(f.name)) byName.set(f.name, f); // first overload only
}
for (const [name, f] of byName) {
  const names = f.arg_names ?? [];
  const nArgs = f.arg_types.length;
  const firstDefault = nArgs - f.n_defaults;
  const args = f.arg_udts.map((udt, i) => {
    const isArr = udt.startsWith('_');
    const t = isArr ? `${tsType(udt.slice(1), null, null)}[]` : tsType(udt, null, null);
    return `${names[i] ?? `arg${i}`}${i >= firstDefault ? '?' : ''}: ${t}`;
  });
  let ret;
  if (tableNames.has(f.ret_udt)) ret = `Database['public']['Tables']['${f.ret_udt}']['Row']`;
  else if (f.ret_udt === 'void') ret = 'undefined';
  else ret = tsType(f.ret_udt, null, null);
  if (f.returns_set) ret = `${ret}[]`;
  s += `      ${name}: {\n        Args: ${args.length ? `{ ${args.join('; ')} }` : 'Record<PropertyKey, never>'};\n        Returns: ${ret};\n      };\n`;
}
s += `    };\n    Enums: {\n`;
for (const e of enums) s += `      ${e.name}: ${e.values.map((v) => `'${v}'`).join(' | ')};\n`;
s += `    };\n    CompositeTypes: { [_ in never]: never };\n  };\n};\n\n`;
s += `type PublicSchema = Database['public'];\nexport type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row'];\n`;
s += `export type TablesInsert<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Insert'];\n`;
s += `export type TablesUpdate<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Update'];\n`;
s += `export type Enums<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T];\n`;

writeFileSync(out, s);
await client.end();
console.log(`Generated ${out}: ${tables.size} tables, ${byName.size} functions, ${enums.length} enums`);
