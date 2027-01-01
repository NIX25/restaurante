import { PGlite } from '@electric-sql/pglite';
import { auditIsolation } from './audit.ts';
import { restoreBackup, rowCounts, type Backup } from './backup.ts';
import type { Executor } from './executor.ts';
import { MigrationRunner, type Migration } from './migrations.ts';

// Prueba de restauración: una base Postgres en memoria (PGlite, sin Docker ni red) con lo mínimo de
// Supabase, las mismas migraciones y el respaldo cargado. Un respaldo sin esta prueba no cuenta.

const SUPABASE_STUBS = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text unique, encrypted_password text,
                           email_confirmed_at timestamptz, created_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
`;

export function pgliteExecutor(
  db: Pick<PGlite, 'query' | 'exec'> & { transaction?: PGlite['transaction'] },
): Executor {
  return {
    query: async (text, params = []) => (await db.query(text, params)).rows as never,
    exec: async (text) => {
      await db.exec(text);
    },
    transaction: (fn) =>
      db.transaction ? db.transaction((tx) => fn(pgliteExecutor(tx))) : fn(pgliteExecutor(db)),
  };
}

export interface RestoreCheck {
  ok: boolean;
  /** Tablas cuyo conteo no coincide con el respaldo. */
  mismatches: string[];
  rows: number;
  users: number;
  auditProblems: string[];
}

export async function checkRestore(
  backup: Backup,
  migrations: readonly Migration[],
): Promise<RestoreCheck> {
  const pg = await PGlite.create();
  try {
    await pg.exec(SUPABASE_STUBS);
    const db = pgliteExecutor(pg);
    const needed = migrations.filter((m) => backup.migrations.includes(m.name));
    if (needed.length !== backup.migrations.length)
      throw new Error('El respaldo es de una versión de la base que el repo no tiene');
    await new MigrationRunner(db, needed).migrate();
    await restoreBackup(db, backup);
    const counts = await rowCounts(db);
    const mismatches = Object.entries(backup.tables)
      .filter(([name, rows]) => counts[name] !== rows.length)
      .map(([name, rows]) => `${name}: respaldo ${rows.length}, restaurado ${counts[name] ?? 0}`);
    const [users] = await db.query<{ n: number }>('select count(*)::int as n from auth.users');
    const audit = await auditIsolation(db);
    return {
      ok:
        mismatches.length === 0 &&
        (users?.n ?? 0) === backup.authUsers.length &&
        audit.problems.length === 0,
      mismatches,
      rows: Object.values(counts).reduce((a, b) => a + b, 0),
      users: users?.n ?? 0,
      auditProblems: audit.problems,
    };
  } finally {
    await pg.close();
  }
}
