import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dlgCatalog } from '../../scripts/data/dlg-catalog';
import { dlgTables, dlgTimedResources, dlgTimerComboRules } from '../../scripts/data/dlg-tables';
import { CatalogSeeder } from '../../scripts/lib/catalog-seed';
import type { Executor } from '../../scripts/lib/executor';
import { auditIsolation } from '../../scripts/lib/audit';
import { restoreBackup, takeBackup } from '../../scripts/lib/backup';
import { MigrationRunner, readMigrations } from '../../scripts/lib/migrations';
import { checkRestore, pgliteExecutor } from '../../scripts/lib/restore-check';

// Mismo arranque que tests/db/harness.ts, pero las migraciones las corre el script real.
const STUBS = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key, email text unique);
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
`;

let pg: PGlite;
let db: Executor;
const migrations = readMigrations(
  new URL('../../supabase/migrations', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
);

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(STUBS);
  db = pgliteExecutor(pg);
});
afterAll(() => pg.close());

describe('migraciones', () => {
  it('aplica todas una vez y la segunda corrida no hace nada', async () => {
    const runner = new MigrationRunner(db, migrations);
    expect(await runner.migrate()).toEqual(migrations.map((m) => m.name));
    expect(await runner.migrate()).toEqual([]);
    expect((await runner.status()).pending).toEqual([]);
  });

  it('se niega si una migración aplicada cambió en el repo', async () => {
    const edited = migrations.map((m, i) => (i === 0 ? { ...m, checksum: 'otro' } : m));
    await expect(new MigrationRunner(db, edited).migrate()).rejects.toThrow(/cambiaron/);
  });
});

describe('semilla de DLG', () => {
  const data = {
    catalog: dlgCatalog,
    tables: dlgTables,
    timedResources: dlgTimedResources,
    timerComboRules: dlgTimerComboRules,
  };

  it('carga menú, combos con sus partes, mesas y billar; no corre dos veces', async () => {
    await db.query(`select app.create_business($1::jsonb)`, [
      JSON.stringify({
        name: 'Donde los Grillos',
        slug: 'dlg',
        modules: ['orders', 'prep', 'timer', 'stock'],
      }),
    ]);
    const result = await new CatalogSeeder(db).seed('dlg', data);
    expect(result).toMatchObject({ combos: 3, tables: 12, timedResources: 2 });
    const [rule] = await db.query<{ minutes: number }>('select minutes from app.timer_combo_rules');
    expect(rule?.minutes).toBe(60);
    const options = await db.query('select 1 from app.combo_choice_options');
    expect(options).toHaveLength(6);
    await expect(new CatalogSeeder(db).seed('dlg', data)).rejects.toThrow(/ya tiene productos/);
  });
});

describe('auditoría de aislamiento', () => {
  it('todas las tablas de negocio tienen business_id, RLS, referencias compuestas y nada expuesto', async () => {
    const report = await auditIsolation(db);
    expect(report.problems).toEqual([]);
    expect(report.checked.tables).toBeGreaterThan(25);
  });

  it('detecta una tabla mal hecha', async () => {
    await db.exec(
      'create table app.mala_tabla (id int); grant select on app.mala_tabla to authenticated;',
    );
    const report = await auditIsolation(db);
    expect(report.problems).toEqual(
      expect.arrayContaining([
        'app.mala_tabla: sin RLS',
        'app.mala_tabla: sin business_id',
        'app.mala_tabla: authenticated tiene SELECT',
      ]),
    );
    await db.exec('drop table app.mala_tabla');
  });
});

describe('respaldo', () => {
  it('guarda todo, la restauración en una base nueva queda idéntica y nunca pisa datos', async () => {
    await db.query(
      `insert into auth.users (id, email) values ('9c1f6a1e-7a5d-4a3e-9b1a-0d2f3e4a5b6c', 'kevin@usuarios.restaurante.invalid')`,
    );
    const applied = (await new MigrationRunner(db, migrations).status()).applied;
    const backup = await takeBackup(db, applied);
    expect(backup.tables['products']?.length).toBeGreaterThan(0);
    expect(backup.authUsers).toHaveLength(1);

    const check = await checkRestore(backup, migrations);
    expect(check).toMatchObject({ ok: true, mismatches: [], users: 1, auditProblems: [] });

    await expect(restoreBackup(db, backup)).rejects.toThrow(/base vacía/);
  });
});
