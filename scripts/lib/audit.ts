import type { Executor } from './executor.ts';

// Auditoría de aislamiento entre negocios y de lo que se expone a internet. Solo lee catálogos de
// Postgres y cuenta filas: no cambia nada. `npm run db:audit` la corre contra Supabase y las
// pruebas (tests/db/scripts.test.ts) contra PGlite.

/** Tablas globales de la plataforma: no son de un negocio. */
const GLOBAL_TABLES = new Set(['businesses', 'permissions', 'menu_entries']);

export interface AuditReport {
  problems: string[];
  /** Filas por negocio en cada tabla (para ver que cada uno tiene lo suyo). */
  rowsByBusiness: { table: string; business: string; rows: number }[];
  checked: { tables: number; foreignKeys: number; functions: number };
}

export async function auditIsolation(db: Executor): Promise<AuditReport> {
  const problems: string[] = [];
  const tables = await db.query<{ name: string; rls: boolean; has_business: boolean }>(`
    select c.relname as name, c.relrowsecurity as rls,
           exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'business_id' and not a.attisdropped) as has_business
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relkind = 'r' order by 1`);
  for (const t of tables) {
    if (!t.rls) problems.push(`app.${t.name}: sin RLS`);
    if (!t.has_business && !GLOBAL_TABLES.has(t.name))
      problems.push(`app.${t.name}: sin business_id`);
  }

  const grants = await db.query<{ grantee: string; table_name: string; privilege_type: string }>(`
    select grantee, table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'app' and grantee in ('anon', 'authenticated', 'public')`);
  for (const g of grants)
    problems.push(`app.${g.table_name}: ${g.grantee} tiene ${g.privilege_type}`);

  // Cada referencia a otra tabla de negocio debe incluir business_id: así un dato de un negocio nunca
  // apunta a otro.
  const fks = await db.query<{ table: string; name: string; cols: string[]; ref: string }>(`
    select cl.relname as "table", con.conname as name,
           array(select a.attname::text from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k) as cols,
           rn.nspname || '.' || rc.relname as ref
    from pg_constraint con
    join pg_class cl on cl.oid = con.conrelid join pg_namespace n on n.oid = cl.relnamespace
    join pg_class rc on rc.oid = con.confrelid join pg_namespace rn on rn.oid = rc.relnamespace
    where con.contype = 'f' and n.nspname = 'app'`);
  for (const fk of fks) {
    const toBusinessTable = fk.ref.startsWith('app.') && !GLOBAL_TABLES.has(fk.ref.slice(4));
    if (toBusinessTable && !fk.cols.includes('business_id')) {
      problems.push(`app.${fk.table}.${fk.name}: referencia a ${fk.ref} sin business_id`);
    }
  }

  const fns = await db.query<{
    name: string;
    definer: boolean;
    config: string[] | null;
    anon: boolean;
  }>(`
    select p.proname as name, p.prosecdef as definer, p.proconfig as config,
           exists (select 1 from pg_roles r where r.rolname = 'anon') and has_function_privilege('anon', p.oid, 'execute') as anon
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proowner = (select oid from pg_roles where rolname = current_user)`);
  for (const f of fns) {
    if (f.anon) problems.push(`public.${f.name}: la puede ejecutar anon (sin sesión)`);
    if (!f.definer) problems.push(`public.${f.name}: no es SECURITY DEFINER`);
    if (!(f.config ?? []).some((c) => c.startsWith('search_path='))) {
      problems.push(`public.${f.name}: sin search_path fijo`);
    }
  }

  const rowsByBusiness: AuditReport['rowsByBusiness'] = [];
  for (const t of tables.filter((x) => x.has_business)) {
    const rows = await db.query<{ business: string; rows: number }>(
      `select coalesce(b.slug, '?') as business, count(*)::int as rows
       from app.${t.name.replace(/[^a-z_]/g, '')} x left join app.businesses b on b.id = x.business_id
       group by b.slug order by 1`,
    );
    for (const r of rows) rowsByBusiness.push({ table: t.name, ...r });
  }

  return {
    problems,
    rowsByBusiness,
    checked: { tables: tables.length, foreignKeys: fks.length, functions: fns.length },
  };
}
