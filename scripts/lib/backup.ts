import type { Executor } from './executor.ts';

// Respaldo lógico de todos los negocios: cada tabla de `app` como JSON (Postgres hace la conversión
// de tipos en los dos sentidos con to_jsonb / jsonb_populate_recordset) y las cuentas de Auth.
// Sirve para restaurar en otro Postgres (un servidor propio) y para probar la restauración.

export interface Backup {
  format: 'negocios-backup';
  version: 1;
  createdAt: string;
  /** Migraciones aplicadas: la base destino debe tener las mismas antes de cargar datos. */
  migrations: string[];
  tables: Record<string, unknown[]>;
  /** Cuentas (id, correo, contraseña cifrada por Supabase, confirmación): sin ellas nadie entra. */
  authUsers: Record<string, unknown>[];
}

const AUTH_COLUMNS = ['id', 'email', 'encrypted_password', 'email_confirmed_at', 'created_at'];

async function appTables(db: Executor): Promise<string[]> {
  const rows = await db.query<{ name: string }>(
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'app' and c.relkind = 'r' order by 1`,
  );
  return rows.map((r) => r.name);
}

const safeName = (name: string) => {
  if (!/^[a-z_]+$/.test(name)) throw new Error(`Nombre de tabla inesperado: ${name}`);
  return name;
};

export async function takeBackup(db: Executor, migrations: string[]): Promise<Backup> {
  const tables: Record<string, unknown[]> = {};
  for (const name of await appTables(db)) {
    const [row] = await db.query<{ rows: unknown[] }>(
      `select coalesce(jsonb_agg(to_jsonb(t)), '[]') as rows from app.${safeName(name)} t`,
    );
    tables[name] = row?.rows ?? [];
  }
  const existing = await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_schema = 'auth' and table_name = 'users'`,
  );
  const columns = AUTH_COLUMNS.filter((c) => existing.some((e) => e.column_name === c));
  const [auth] = await db.query<{ rows: Record<string, unknown>[] }>(
    `select coalesce(jsonb_agg(jsonb_build_object(${columns.map((c) => `'${c}', u.${c}`).join(', ')})), '[]') as rows
     from auth.users u`,
  );
  return {
    format: 'negocios-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    migrations,
    tables,
    authUsers: auth?.rows ?? [],
  };
}

/**
 * Carga un respaldo en una base con las mismas migraciones y sin datos. Los disparadores y las
 * referencias se apagan mientras carga (`session_replication_role = replica`): así el descuento de
 * existencias no se repite y el orden de las tablas no importa. Necesita un rol con ese permiso.
 */
export async function restoreBackup(db: Executor, backup: Backup): Promise<void> {
  if (backup.format !== 'negocios-backup' || backup.version !== 1)
    throw new Error('No es un respaldo válido');
  const [existing] = await db.query<{ n: number }>('select count(*)::int as n from app.businesses');
  // Nunca encima de datos: restaurar es para una base nueva (o la de prueba).
  if ((existing?.n ?? 0) > 0)
    throw new Error('La base destino ya tiene negocios: restaura solo en una base vacía');
  await db.transaction(async (tx) => {
    await tx.exec('set local session_replication_role = replica');
    // Las migraciones ya cargan permisos y menú: se reemplazan por los del respaldo.
    for (const name of Object.keys(backup.tables))
      await tx.exec(`delete from app.${safeName(name)}`);
    const authColumns = await tx.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'auth' and table_name = 'users'`,
    );
    const usable = AUTH_COLUMNS.filter((c) => authColumns.some((a) => a.column_name === c));
    if (backup.authUsers.length > 0) {
      await tx.query(
        `insert into auth.users (${usable.join(', ')})
         select ${usable.join(', ')} from jsonb_populate_recordset(null::auth.users, $1::text::jsonb)`,
        [JSON.stringify(backup.authUsers)],
      );
    }
    for (const [name, rows] of Object.entries(backup.tables)) {
      if (rows.length === 0) continue;
      await tx.query(
        `insert into app.${safeName(name)} select * from jsonb_populate_recordset(null::app.${safeName(name)}, $1::text::jsonb)`,
        [JSON.stringify(rows)],
      );
    }
  });
}

/** Filas por tabla, para comparar origen y restauración. */
export async function rowCounts(db: Executor): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const name of await appTables(db)) {
    const [row] = await db.query<{ n: number }>(
      `select count(*)::int as n from app.${safeName(name)}`,
    );
    counts[name] = row?.n ?? 0;
  }
  return counts;
}
