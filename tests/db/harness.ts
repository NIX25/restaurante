import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = join(import.meta.dirname, '..', '..', 'supabase', 'migrations');

/**
 * Lo mínimo de Supabase para que las migraciones corran igual que en la nube: roles, `auth.users`
 * y `auth.uid()` leyendo el JWT que PostgREST deja en `request.jwt.claims`.
 */
const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text unique);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
`;

export interface RpcError {
  status: number;
  code: string;
  detail: string;
}

/** Lo que devuelve una llamada: el JSON, o el error como lo vería el navegador. */
export type RpcResult<T = unknown> = { ok: true; data: T } | { ok: false; error: RpcError };

export interface Caller {
  userId: string;
  rpc<T = unknown>(name: string, p?: Record<string, unknown>): Promise<RpcResult<T>>;
  /** Como `rpc`, pero falla la prueba si la base responde con error. */
  call<T = unknown>(name: string, p?: Record<string, unknown>): Promise<T>;
}

// Como PostgREST: permiso denegado es 401 sin sesión y 403 con sesión.
function toRpcError(error: unknown, signedIn: boolean): RpcError {
  const e = error as { code?: string; message?: string; detail?: string };
  const code = e.code ?? '';
  if (code === '42501') {
    return { status: signedIn ? 403 : 401, code: 'permission_denied', detail: '' };
  }
  if (/^PT\d{3}$/.test(code)) {
    return { status: Number(code.slice(2)), code: e.message ?? '', detail: e.detail ?? '' };
  }
  return { status: 500, code: `pg_${code}: ${e.message ?? ''}`, detail: e.detail ?? '' };
}

const NAME = /^[a-z_]+$/;

export class TestDb {
  readonly #db: PGlite;

  private constructor(db: PGlite) {
    this.#db = db;
  }

  static async create(): Promise<TestDb> {
    const db = await PGlite.create();
    await db.exec(SUPABASE_STUBS);
    for (const file of readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      try {
        await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
      } catch (error) {
        throw new Error(`${file}: ${(error as Error).message}`, { cause: error });
      }
    }
    return new TestDb(db);
  }

  /** SQL como superusuario (semillas y comprobaciones directas). */
  async sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
    return (await this.#db.query<T>(query, params)).rows;
  }

  async createUser(email: string): Promise<string> {
    const [row] = await this.sql<{ id: string }>(
      'insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id',
      [email],
    );
    return (row as { id: string }).id;
  }

  /** Alguien con sesión (`authenticated`), opcionalmente eligiendo negocio con `x-business-id`. */
  as(userId: string | null, businessId?: string): Caller {
    const rpc = async <T>(name: string, p: Record<string, unknown> = {}): Promise<RpcResult<T>> => {
      if (!NAME.test(name)) throw new Error(`nombre de función inválido: ${name}`);
      const claims = JSON.stringify(userId ? { sub: userId, role: 'authenticated' } : {});
      const headers = JSON.stringify(businessId ? { 'x-business-id': businessId } : {});
      try {
        const data = await this.#db.transaction(async (tx) => {
          await tx.query(
            `select set_config('request.jwt.claims', $1, true),
                                 set_config('request.headers', $2, true)`,
            [claims, headers],
          );
          await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`);
          const result = await tx.query<{ r: T }>(`select public.${name}($1::jsonb) as r`, [
            JSON.stringify(p),
          ]);
          return result.rows[0]?.r as T;
        });
        return { ok: true, data };
      } catch (error) {
        return { ok: false, error: toRpcError(error, userId !== null) };
      }
    };
    return {
      userId: userId ?? '',
      rpc,
      call: async <T>(name: string, p?: Record<string, unknown>) => {
        const result = await rpc<T>(name, p);
        if (!result.ok) {
          throw new Error(
            `${name} falló: ${result.error.status} ${result.error.code} ${result.error.detail}`,
          );
        }
        return result.data;
      },
    };
  }

  close(): Promise<void> {
    return this.#db.close();
  }
}

export interface SeededBusiness {
  businessId: string;
  owner: Caller;
  ownerStaffId: string;
  areas: { kitchen: string; bar: string };
  /** Categorías de producto: Comida y Bebidas. */
  categories: { food: string; drinks: string };
  /** Categoría de gasto (Bebidas). */
  categoryId: string;
}

/** Un negocio con su dueño ya ligado (crea el negocio y canjea el código como lo haría el dueño). */
export async function seedBusiness(
  db: TestDb,
  slug: string,
  modules: string[] = ['orders', 'prep', 'timer', 'stock'],
): Promise<SeededBusiness> {
  const [created] = await db.sql<{ r: { businessId: string; ownerStaffId: string; code: string } }>(
    'select app.create_business($1::jsonb) as r',
    [
      JSON.stringify({
        name: `Negocio ${slug}`,
        slug,
        ownerName: `Dueño ${slug}`,
        modules,
        categories: ['Comida', 'Bebidas'],
      }),
    ],
  );
  const { businessId, ownerStaffId, code } = (
    created as { r: { businessId: string; ownerStaffId: string; code: string } }
  ).r;
  const userId = await db.createUser(`owner-${slug}@test.local`);
  await db.as(userId).call('redeem_invitation', { code });
  const areas = await db.sql<{ id: string; name: string }>(
    'select id, name from app.areas where business_id = $1',
    [businessId],
  );
  const productCategories = await db.sql<{ id: string; name: string }>(
    'select id, name from app.product_categories where business_id = $1',
    [businessId],
  );
  const [category] = await db.sql<{ id: string }>(
    "select id from app.expense_categories where business_id = $1 and name = 'Bebidas'",
    [businessId],
  );
  return {
    businessId,
    ownerStaffId,
    owner: db.as(userId, businessId),
    areas: {
      kitchen: areas.find((a) => a.name === 'Cocina')?.id ?? '',
      bar: areas.find((a) => a.name === 'Barra')?.id ?? '',
    },
    categories: {
      food: productCategories.find((c) => c.name === 'Comida')?.id ?? '',
      drinks: productCategories.find((c) => c.name === 'Bebidas')?.id ?? '',
    },
    categoryId: (category as { id: string }).id,
  };
}

/** Alguien del personal con su propia cuenta ya ligada. */
export async function addStaff(
  db: TestDb,
  biz: SeededBusiness,
  role: 'cashier' | 'waiter' | 'kitchen' | 'bar' | 'owner',
  name: string = role,
): Promise<Caller & { staffId: string }> {
  const created = await biz.owner.call<{ staff: { id: string }; code: string }>('staff_create', {
    name,
    role,
  });
  const userId = await db.createUser(`${name}-${created.staff.id}@test.local`);
  await db.as(userId).call('redeem_invitation', { code: created.code });
  return { ...db.as(userId, biz.businessId), staffId: created.staff.id };
}
