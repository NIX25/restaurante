import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Executor } from './executor.ts';

export interface Migration {
  name: string;
  sql: string;
  checksum: string;
}

export function readMigrations(dir: string): Migration[] {
  return readdirSync(dir)
    .filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/.test(file))
    .sort()
    .map((name) => {
      const sql = readFileSync(join(dir, name), 'utf8');
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    });
}

// `ops` no lo expone PostgREST: el registro de migraciones nunca es visible desde el navegador.
const SETUP = `
  create schema if not exists ops;
  revoke all on schema ops from public;
  create table if not exists ops.migrations (
    name text primary key,
    checksum text not null,
    applied_at timestamptz not null default now()
  );
`;

/** Aplica en orden las migraciones pendientes, cada una en su transacción. Nunca reescribe una aplicada. */
export class MigrationRunner {
  readonly #db: Executor;
  readonly #migrations: readonly Migration[];

  constructor(db: Executor, migrations: readonly Migration[]) {
    this.#db = db;
    this.#migrations = migrations;
  }

  async status(): Promise<{ applied: string[]; pending: string[]; changed: string[] }> {
    await this.#db.exec(SETUP);
    const rows = await this.#db.query<{ name: string; checksum: string }>(
      'select name, checksum from ops.migrations order by name',
    );
    const applied = new Map(rows.map((r) => [r.name, r.checksum]));
    return {
      applied: [...applied.keys()],
      pending: this.#migrations.filter((m) => !applied.has(m.name)).map((m) => m.name),
      // Una migración aplicada que cambió en el repo: se corrige con una nueva, nunca editándola.
      changed: this.#migrations
        .filter((m) => applied.has(m.name) && applied.get(m.name) !== m.checksum)
        .map((m) => m.name),
    };
  }

  async migrate(): Promise<string[]> {
    const { pending, changed } = await this.status();
    if (changed.length > 0) {
      throw new Error(`Migraciones ya aplicadas que cambiaron en el repo: ${changed.join(', ')}`);
    }
    const done: string[] = [];
    for (const migration of this.#migrations.filter((m) => pending.includes(m.name))) {
      await this.#db.transaction(async (tx) => {
        // Dos corridas a la vez no se pisan.
        await tx.query("select pg_advisory_xact_lock(hashtext('ops.migrations'))");
        const [already] = await tx.query('select 1 from ops.migrations where name = $1', [
          migration.name,
        ]);
        if (already) return;
        await tx.exec(migration.sql);
        await tx.query('insert into ops.migrations (name, checksum) values ($1, $2)', [
          migration.name,
          migration.checksum,
        ]);
        done.push(migration.name);
      });
    }
    return done;
  }
}
