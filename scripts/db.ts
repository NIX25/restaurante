// Tareas de base contra Supabase (o cualquier Postgres), con SUPABASE_DB_URL del .env:
//   npm run db:migrate | db:status
//   npm run db:bootstrap -- --name "Donde los Grillos" --slug dlg --owner "Kevin"
//   npm run db:seed-dlg -- --slug dlg
// La conexión usa la contraseña de la base: solo corre en tu máquina, nunca en el navegador.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { dlgCatalog } from './data/dlg-catalog.ts';
import { dlgTables, dlgTheme, dlgTimedResources, dlgTimerComboRules } from './data/dlg-tables.ts';
import { CatalogSeeder } from './lib/catalog-seed.ts';
import { auditIsolation } from './lib/audit.ts';
import type { Executor } from './lib/executor.ts';
import { MigrationRunner, readMigrations } from './lib/migrations.ts';

const ROOT = join(import.meta.dirname, '..');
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

function slugArg(values: { slug?: string | undefined }): string {
  if (!values.slug || !SLUG.test(values.slug))
    throw new Error('--slug inválido (minúsculas, números y guiones)');
  return values.slug;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: { name: { type: 'string' }, slug: { type: 'string' }, owner: { type: 'string' } },
  });
  const sql = connect();
  const db = executor(sql);
  try {
    const runner = new MigrationRunner(db, readMigrations(join(ROOT, 'supabase', 'migrations')));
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
      throw new Error('Uso: node scripts/db.ts migrate|status|audit|bootstrap|seed-dlg');
    }
  } finally {
    await sql.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
