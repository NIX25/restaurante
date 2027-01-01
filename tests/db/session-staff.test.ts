import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addStaff, seedBusiness, TestDb, type SeededBusiness } from './harness';

let db: TestDb;
let a: SeededBusiness;
let b: SeededBusiness;

beforeAll(async () => {
  db = await TestDb.create();
  a = await seedBusiness(db, 'uno');
  b = await seedBusiness(db, 'dos', []);
});
afterAll(() => db.close());

describe('sesión', () => {
  it('sin sesión responde 401', async () => {
    const r = await db.as(null).rpc('session');
    expect(r).toMatchObject({ ok: false, error: { status: 401 } });
  });

  it('alguien sin puesto recibe 403 not_staff', async () => {
    const stranger = await db.createUser('nadie@test.local');
    const r = await db.as(stranger).rpc('session');
    expect(r).toMatchObject({ ok: false, error: { status: 403, code: 'not_staff' } });
  });

  it('el dueño ve su negocio, sus módulos, todos los permisos y el menú', async () => {
    const s = await a.owner.call<Record<string, unknown>>('session');
    expect(s).toMatchObject({
      business: { slug: 'uno', currency: 'GTQ' },
      staff: { role: 'owner' },
      modules: ['orders', 'prep', 'stock', 'timer'],
      menu: [
        { moduleId: 'orders', path: '/mesas' },
        { moduleId: 'prep', path: '/preparacion' },
      ],
    });
    expect(s['permissions']).toContain('stock.costs');
    expect((s['settings'] as Record<string, unknown>)['core']).toMatchObject({
      card_surcharge: 0.05,
    });
  });

  it('un negocio sin módulos no da permisos de módulos', async () => {
    const s = await b.owner.call<{ permissions: string[]; menu: unknown[] }>('session');
    expect(s.permissions.some((p) => p.startsWith('orders.'))).toBe(false);
    expect(s.menu).toEqual([]);
  });

  it('argumentos desconocidos se rechazan con 400', async () => {
    const r = await a.owner.rpc('session', { extra: 1 });
    expect(r).toMatchObject({
      ok: false,
      error: { status: 400, code: 'validation_error', detail: 'extra' },
    });
  });
});

describe('personal e invitaciones', () => {
  it('el mesero entra con su código y ve solo sus permisos', async () => {
    const waiter = await addStaff(db, a, 'waiter', 'Ana');
    const s = await waiter.call<{ permissions: string[]; staff: { name: string } }>('session');
    expect(s.staff.name).toBe('Ana');
    expect(s.permissions).toContain('core.tabs.open');
    expect(s.permissions).not.toContain('core.reports.read');
  });

  it('un código no se puede usar dos veces ni por otra persona', async () => {
    const created = await a.owner.call<{ code: string }>('staff_create', {
      name: 'Beto',
      role: 'bar',
    });
    const first = await db.createUser('beto@test.local');
    await db.as(first).call('redeem_invitation', { code: created.code.toLowerCase() });
    const second = await db.createUser('otro@test.local');
    const r = await db.as(second).rpc('redeem_invitation', { code: created.code });
    expect(r).toMatchObject({ ok: false, error: { status: 422, code: 'invalid_code' } });
  });

  it('solo el dueño administra personal', async () => {
    const cashier = await addStaff(db, a, 'cashier');
    const r = await cashier.rpc('staff_list');
    expect(r).toMatchObject({ ok: false, error: { status: 403, code: 'forbidden' } });
  });

  it('el negocio nunca se queda sin dueño activo', async () => {
    const r = await a.owner.rpc('staff_update', { id: a.ownerStaffId, active: false });
    expect(r).toMatchObject({ ok: false, error: { status: 409, code: 'last_owner' } });
  });

  it('un puesto desactivado ya no entra', async () => {
    const waiter = await addStaff(db, a, 'waiter', 'Temporal');
    await a.owner.call('staff_update', { id: waiter.staffId, active: false });
    const r = await waiter.rpc('session');
    expect(r).toMatchObject({ ok: false, error: { status: 403, code: 'not_staff' } });
  });

  it('quien trabaja en dos negocios elige con x-business-id', async () => {
    const created = await b.owner.call<{ code: string }>('staff_create', {
      name: 'Doble',
      role: 'waiter',
    });
    const waiterA = await addStaff(db, a, 'waiter', 'Doble');
    await db.as(waiterA.userId).call('redeem_invitation', { code: created.code });
    const ambiguous = await db.as(waiterA.userId).rpc('session');
    expect(ambiguous).toMatchObject({
      ok: false,
      error: { status: 409, code: 'business_required' },
    });
    const inB = await db
      .as(waiterA.userId, b.businessId)
      .call<{ business: { slug: string } }>('session');
    expect(inB.business.slug).toBe('dos');
    const list = await db.as(waiterA.userId).call<unknown[]>('my_businesses');
    expect(list).toHaveLength(2);
  });
});

describe('aislamiento', () => {
  it('nadie lee tablas por la API: el esquema app no es accesible para authenticated', async () => {
    const user = await db.createUser('curioso@test.local');
    const rows = await db.sql<{ ok: boolean }>(
      `select has_table_privilege('authenticated', 'app.staff', 'select') as ok`,
    );
    expect(rows[0]?.ok).toBe(false);
    expect(user).toBeTruthy();
  });

  it('anon no ejecuta ninguna función pública', async () => {
    const rows = await db.sql<{ name: string }>(`
      select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`);
    expect(rows).toEqual([]);
  });

  it('el dueño de un negocio no entra al otro aunque mande su id', async () => {
    const r = await db.as(a.owner.userId, b.businessId).rpc('session');
    expect(r).toMatchObject({ ok: false, error: { status: 403, code: 'not_staff' } });
  });
});
