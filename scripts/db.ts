// Tareas de base contra Supabase (o cualquier Postgres), con SUPABASE_DB_URL del .env:
//   npm run db:migrate | db:status
//   npm run db:bootstrap -- --name "Donde los Grillos" --slug dlg --owner "Kevin"
//   npm run db:seed-dlg -- --slug dlg
//   npm run db:backup            respalda todo y prueba la restauración en el acto
//   npm run db:restore-test -- --file <respaldo.json.gz>
// La conexión usa la contraseña de la base: solo corre en tu máquina, nunca en el navegador.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { dlgCatalog } from './data/dlg-catalog.ts';
import { dlgTables, dlgTheme, dlgTimedResources, dlgTimerComboRules } from './data/dlg-tables.ts';
import { CatalogSeeder } from './lib/catalog-seed.ts';
import { auditIsolation } from './lib/audit.ts';
import { takeBackup, type Backup } from './lib/backup.ts';
import { checkRestore, type RestoreCheck } from './lib/restore-check.ts';
import type { Executor } from './lib/executor.ts';
import { MigrationRunner, readMigrations } from './lib/migrations.ts';

const ROOT = join(import.meta.dirname, '..');
// Fuera del repo: el respaldo trae datos de clientes y contraseñas cifradas. BACKUP_DIR lo cambia.
const BACKUP_DIR =
  process.env['BACKUP_DIR'] ?? join(homedir(), 'Trabajo', '_respaldos', 'negocios');

function reportRestore(check: RestoreCheck): string {
  if (check.ok)
    return `Restauración probada: ${check.rows} filas y ${check.users} cuentas, idénticas al respaldo.`;
  return ['LA RESTAURACIÓN NO CUADRA:', ...check.mismatches, ...check.auditProblems].join('\n- ');
}

const SLUG = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;

function statements(sql: postgres.Sql | postgres.TransactionSql): Pick<Executor, 'query' | 'exec'> {
  return {
    query: async (text, params = []) =>
      (await sql.unsafe(text, params as postgres.ParameterOrJSON<never>[])) as never,
    exec: async (text) => {
      await sql.unsafe(text);
    },
  };
}

/** Dentro de una transacción: lo anidado corre en la misma. */
function txExecutor(tx: postgres.TransactionSql): Executor {
  return { ...statements(tx), transaction: (fn) => fn(txExecutor(tx)) };
}

function executor(sql: postgres.Sql): Executor {
  return {
    ...statements(sql),
    transaction: async (fn) =>
      (await sql.begin((tx) => fn(txExecutor(tx)))) as Awaited<ReturnType<typeof fn>>,
  };
}

function connect(): postgres.Sql {
  if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
  const url = process.env['SUPABASE_DB_URL'];
  if (!url) throw new Error('Falta SUPABASE_DB_URL (ver .env.example)');
  // onnotice: silencia los avisos de "ya existe" de Postgres.
  return postgres(url, { max: 1, prepare: false, onnotice: () => undefined });
}

const migrationsDir = () => readMigrations(join(ROOT, 'supabase', 'migrations'));

async function backup(db: Executor, runner: MigrationRunner): Promise<void> {
  const data = await takeBackup(db, (await runner.status()).applied);
  const check = await checkRestore(data, migrationsDir());
  mkdirSync(BACKUP_DIR, { recursive: true });
  const file = join(BACKUP_DIR, `negocios-${data.createdAt.replace(/[:.]/g, '-')}.json.gz`);
  writeFileSync(file, gzipSync(JSON.stringify(data)));
  process.stdout.write(`Respaldo: ${file}
${reportRestore(check)}
`);
  if (!check.ok) process.exitCode = 1;
}

async function restoreTest(path: string | undefined): Promise<void> {
  if (!path) throw new Error('Falta --file <respaldo.json.gz>');
  const file = isAbsolute(path) ? path : join(process.cwd(), path);
  const data = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Backup;
  const check = await checkRestore(data, migrationsDir());
  process.stdout.write(`${reportRestore(check)}
`);
  if (!check.ok) process.exitCode = 1;
}

function slugArg(values: { slug?: string | undefined }): string {
  if (!values.slug || !SLUG.test(values.slug))
    throw new Error('--slug inválido (minúsculas, números y guiones)');
  return values.slug;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      name: { type: 'string' },
      slug: { type: 'string' },
      owner: { type: 'string' },
      file: { type: 'string' },
    },
  });
  // Sin conexión: la prueba corre completa en memoria.
  if (command === 'restore-test') return restoreTest(values.file);
  const sql = connect();
  const db = executor(sql);
  try {
    const runner = new MigrationRunner(db, migrationsDir());
    if (command === 'status') {
      const s = await runner.status();
      process.stdout.write(
        `Aplicadas: ${s.applied.length}\nPendientes: ${s.pending.join(', ') || 'ninguna'}\n`,
      );
      if (s.changed.length)
        process.stdout.write(`CAMBIARON (no editar aplicadas): ${s.changed.join(', ')}\n`);
    } else if (command === 'audit') {
      const report = await auditIsolation(db);
      const c = report.checked;
      const lines = [
        `Revisadas: ${c.tables} tablas, ${c.foreignKeys} referencias, ${c.functions} funciones.`,
        report.problems.length
          ? ['PROBLEMAS:', ...report.problems.map((p) => `- ${p}`)].join('\n')
          : 'Sin problemas de aislamiento ni de exposición.',
      ];
      const byBusiness = new Map<string, number>();
      for (const r of report.rowsByBusiness) {
        byBusiness.set(r.business, (byBusiness.get(r.business) ?? 0) + r.rows);
      }
      const counts = [...byBusiness].map(([b, n]) => `${b}=${n}`).join(', ');
      lines.push(`Filas por negocio: ${counts}`);
      process.stdout.write(`${lines.join('\n')}\n`);
      if (report.problems.length) process.exitCode = 1;
    } else if (command === 'backup') {
      await backup(db, runner);
    } else if (command === 'migrate') {
      const done = await runner.migrate();
      process.stdout.write(done.length ? `Aplicadas: ${done.join(', ')}\n` : 'Nada pendiente.\n');
    } else if (command === 'bootstrap') {
      if (!values.name) throw new Error('Falta --name');
      const [row] = await db.query<{ r: { businessId: string; code: string; expiresAt: string } }>(
        'select app.create_business($1::text::jsonb) as r',
        [
          JSON.stringify({
            name: values.name,
            slug: slugArg(values),
            ownerName: values.owner ?? 'Dueño',
            modules: ['orders', 'prep', 'timer', 'stock'],
          }),
        ],
      );
      const r = (row as { r: { businessId: string; code: string; expiresAt: string } }).r;
      process.stdout.write(
        `Negocio creado (${r.businessId}).\nCódigo del dueño: ${r.code} (vence ${r.expiresAt})\n` +
          'Entra a la app, crea tu cuenta y escribe ese código.\n',
      );
    } else if (command === 'seed-dlg') {
      const result = await new CatalogSeeder(db).seed(slugArg(values), {
        catalog: dlgCatalog,
        tables: dlgTables,
        timedResources: dlgTimedResources,
        timerComboRules: dlgTimerComboRules,
        theme: dlgTheme,
      });
      process.stdout.write(
        `Listo: ${result.products} productos, ${result.combos} combos, ${result.tables} mesas, ` +
          `${result.timedResources} billares.\n`,
      );
    } else {
      throw new Error(
        'Uso: node scripts/db.ts migrate|status|audit|backup|restore-test|bootstrap|seed-dlg',
      );
    }
  } finally {
    await sql.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
