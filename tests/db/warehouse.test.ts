import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addStaff, seedBusiness, TestDb, type Caller, type SeededBusiness } from './harness';

interface Request {
  id: string;
  itemId: string;
  name: string;
  status: string;
  requestedQuantity: number;
  boughtQuantity: number | null;
}
interface Warehouse {
  items: { id: string; name: string; quantity: number; suggested: number }[];
  pending: Request[];
  recent: Request[];
}

let db: TestDb;
let biz: SeededBusiness;
let cashier: Caller;
let kitchen: Caller;
let waiter: Caller;
let bar: Caller;

const turnOn = (businessId: string) =>
  db.sql(
    `update app.businesses set settings = jsonb_set(settings, '{stock,purchase_requests}', 'true') where id = $1`,
    [businessId],
  );

beforeAll(async () => {
  db = await TestDb.create();
  biz = await seedBusiness(db, 'bodega');
  await turnOn(biz.businessId);
  cashier = await addStaff(db, biz, 'cashier');
  kitchen = await addStaff(db, biz, 'kitchen');
  waiter = await addStaff(db, biz, 'waiter');
  bar = await addStaff(db, biz, 'bar');
  await cashier.call('cash_open', { openingCash: '0' });
});
afterAll(() => db.close());

const newSupply = async (name: string, minQuantity = 0) =>
  (await biz.owner.call<{ id: string }>('supply_create', { name, unit: 'libra', minQuantity })).id;

const ask = (who: Caller, id: string, quantity: number, note?: string) =>
  who.call<Request>('purchase_request_save', {
    kind: 'supply',
    id,
    quantity,
    ...(note ? { note } : {}),
  });

/** Compra de `units` a Q5 cada una, con dinero de la caja. */
const purchase = (units: number) => ({
  packs: units,
  unitsPerPack: 1,
  packPrice: '5.00',
  categoryId: biz.categoryId,
  paidFromDrawer: true,
});

const view = (who: Caller = kitchen) => who.call<Warehouse>('warehouse');
const stockOf = async (id: string) => (await view()).items.find((i) => i.id === id)?.quantity;
const pendingOf = async (id: string) => (await view()).pending.filter((r) => r.itemId === id);

const voidLast = async (id: string) => {
  const history = await biz.owner.call<{ id: string; voidable: boolean }[]>('stock_history', {
    kind: 'supply',
    id,
  });
  await biz.owner.call('stock_void', {
    kind: 'supply',
    id,
    movementId: history.find((m) => m.voidable)?.id,
  });
};

describe('pedir', () => {
  it('todos los roles piden; pedirlo otra vez edita la misma y nada entra a existencias', async () => {
    const meat = await newSupply('Carne', 8);
    for (const [who, quantity] of [
      [kitchen, 3],
      [bar, 4],
      [waiter, 5],
      [cashier, 6],
      [biz.owner, 10],
    ] as const) {
      await ask(who, meat, quantity);
    }
    expect(await pendingOf(meat)).toMatchObject([
      { name: 'Carne', status: 'pending', requestedQuantity: 10, boughtQuantity: null },
    ]);
    const item = (await view()).items.find((i) => i.id === meat);
    expect(item).toMatchObject({ quantity: 0, suggested: 8 });
  });

  it('la lista no lleva precios ni costos', async () => {
    const text = JSON.stringify(await view());
    expect(text).not.toMatch(/price|cost|margin/i);
  });

  it('lo que no está en el catálogo nace como insumo con existencia 0; no repite nombres', async () => {
    const created = await kitchen.call<Request>('purchase_request_save', {
      newSupply: { name: 'Servilletas', unit: 'unidad' },
      quantity: 200,
    });
    expect(await stockOf(created.itemId)).toBe(0);
    expect(
      await kitchen.rpc('purchase_request_save', {
        newSupply: { name: 'servilletas', unit: 'unidad' },
        quantity: 1,
      }),
    ).toMatchObject({ ok: false, error: { status: 409, code: 'name_taken' } });
    expect(
      await kitchen.rpc('purchase_request_save', {
        newSupply: { name: 'Vasos', unit: 'unidad', minQuantity: 5 },
        quantity: 1,
      }),
    ).toMatchObject({ ok: false, error: { status: 400, detail: 'minQuantity' } });
  });

  it('rechaza cantidades inválidas y artículos que no se cuentan', async () => {
    const id = await newSupply('Sal');
    for (const quantity of [0, -1, 1.5, 10_001, '3']) {
      expect(
        await kitchen.rpc('purchase_request_save', { kind: 'supply', id, quantity }),
      ).toMatchObject({ ok: false, error: { status: 400, detail: 'quantity' } });
    }
    expect(
      await kitchen.rpc('purchase_request_save', { kind: 'product', id, quantity: 1 }),
    ).toMatchObject({ ok: false, error: { status: 404 } });
  });

  it('se puede quitar de la lista una sola vez', async () => {
    const id = await newSupply('Azúcar');
    const request = await ask(kitchen, id, 2);
    await waiter.call('purchase_request_cancel', { id: request.id });
    expect(await pendingOf(id)).toEqual([]);
    expect(await waiter.rpc('purchase_request_cancel', { id: request.id })).toMatchObject({
      ok: false,
      error: { status: 409, code: 'request_closed' },
    });
  });
});

describe('comprar', () => {
  it('suma lo comprado, no lo pedido, y deja su gasto; marcarlo dos veces no duplica', async () => {
    const id = await newSupply('Pan');
    const request = await ask(kitchen, id, 10);
    const bought = await cashier.call<Request>('purchase_request_buy', {
      id: request.id,
      ...purchase(12),
    });
    expect(bought).toMatchObject({ status: 'bought', requestedQuantity: 10, boughtQuantity: 12 });
    expect(
      await biz.owner.rpc('purchase_request_buy', { id: request.id, ...purchase(12) }),
    ).toMatchObject({ ok: false, error: { status: 409, code: 'request_closed' } });
    expect(await stockOf(id)).toBe(12);
    expect(await pendingOf(id)).toEqual([]);
    expect((await view()).recent[0]).toMatchObject({ id: request.id, boughtQuantity: 12 });
    expect(
      await db.sql(
        `select amount::text, paid_from_drawer from app.expenses where description like '%de Pan%'`,
      ),
    ).toEqual([{ amount: '60.00', paid_from_drawer: true }]);
  });

  it('compra parcial: quien compra decide si lo que faltó sigue pendiente', async () => {
    const kept = await newSupply('Queso');
    const first = await ask(kitchen, kept, 10, 'del amarillo');
    await cashier.call('purchase_request_buy', {
      id: first.id,
      ...purchase(6),
      keepRemaining: true,
    });
    expect(await stockOf(kept)).toBe(6);
    expect(await pendingOf(kept)).toMatchObject([{ requestedQuantity: 4, note: 'del amarillo' }]);

    const dropped = await newSupply('Tomate');
    const second = await ask(kitchen, dropped, 10);
    await cashier.call('purchase_request_buy', { id: second.id, ...purchase(6) });
    expect(await pendingOf(dropped)).toEqual([]);
  });

  it('sin precio, o si falla el gasto, no entra nada y la solicitud sigue pendiente', async () => {
    const id = await newSupply('Aceite');
    const request = await ask(kitchen, id, 3);
    expect(
      await cashier.rpc('purchase_request_buy', {
        id: request.id,
        ...purchase(3),
        packPrice: null,
      }),
    ).toMatchObject({ ok: false, error: { status: 400, detail: 'packPrice' } });
    // La caja solo paga con dinero de la caja de hoy.
    expect(
      await cashier.rpc('purchase_request_buy', {
        id: request.id,
        ...purchase(3),
        paidFromDrawer: false,
      }),
    ).toMatchObject({ ok: false, error: { status: 403 } });
    expect(await stockOf(id)).toBe(0);
    expect(await pendingOf(id)).toHaveLength(1);
  });

  it('cocina, barra y meseros no marcan comprado', async () => {
    const id = await newSupply('Limón');
    const request = await ask(kitchen, id, 3);
    for (const who of [kitchen, bar, waiter]) {
      expect(
        await who.rpc('purchase_request_buy', { id: request.id, ...purchase(3) }),
      ).toMatchObject({ ok: false, error: { status: 403, code: 'forbidden' } });
    }
    expect(await stockOf(id)).toBe(0);
  });
});

describe('anular la compra', () => {
  it('devuelve la solicitud a pendiente', async () => {
    const id = await newSupply('Cebolla');
    const request = await ask(kitchen, id, 5);
    await cashier.call('purchase_request_buy', { id: request.id, ...purchase(5) });
    await voidLast(id);
    expect(await stockOf(id)).toBe(0);
    expect(await pendingOf(id)).toMatchObject([
      { id: request.id, requestedQuantity: 5, boughtQuantity: null },
    ]);
  });

  it('si ya había otra pendiente del mismo artículo, junta las cantidades', async () => {
    const id = await newSupply('Chile');
    const request = await ask(kitchen, id, 10);
    await cashier.call('purchase_request_buy', {
      id: request.id,
      ...purchase(6),
      keepRemaining: true,
    });
    await voidLast(id);
    expect(await pendingOf(id)).toMatchObject([{ requestedQuantity: 10 }]);
  });
});

describe('solo donde está encendida', () => {
  it('apagada: nadie tiene el permiso y la base la rechaza, aunque use Existencias', async () => {
    const other = await seedBusiness(db, 'sinbodega');
    const session = await other.owner.call<{ permissions: string[] }>('session');
    expect(session.permissions).toContain('stock.read');
    expect(session.permissions).not.toContain('stock.request');
    for (const name of [
      'warehouse',
      'purchase_request_save',
      'purchase_request_cancel',
      'purchase_request_buy',
    ]) {
      expect(await other.owner.rpc(name)).toMatchObject({
        ok: false,
        error: { status: 403, code: 'module_inactive' },
      });
    }
    const mine = await kitchen.call<{ permissions: string[] }>('session');
    expect(mine.permissions).toContain('stock.request');
    expect(mine.permissions).not.toContain('stock.read');
  });

  it('un negocio no ve, compra ni quita lo de otro', async () => {
    const other = await seedBusiness(db, 'vecino');
    await turnOn(other.businessId);
    const id = await newSupply('Arroz');
    const request = await ask(kitchen, id, 5);
    expect(await view(other.owner)).toEqual({ items: [], pending: [], recent: [] });
    const attempts: [string, Record<string, unknown>][] = [
      ['purchase_request_save', { kind: 'supply', id, quantity: 1 }],
      ['purchase_request_cancel', { id: request.id }],
      [
        'purchase_request_buy',
        { id: request.id, ...purchase(5), categoryId: other.categoryId, paidFromDrawer: false },
      ],
    ];
    for (const [name, p] of attempts) {
      expect(await other.owner.rpc(name, p)).toMatchObject({ ok: false, error: { status: 404 } });
    }
  });
});
