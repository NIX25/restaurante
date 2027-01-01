import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addStaff, seedBusiness, TestDb, type Caller, type SeededBusiness } from './harness';

interface Tab {
  id: string;
  total: string;
  label: string | null;
}

let db: TestDb;
let biz: SeededBusiness;
let waiter: Caller;
let kitchen: Caller;
let cashier: Caller;
let burger: string;
let beer: string;

beforeAll(async () => {
  db = await TestDb.create();
  biz = await seedBusiness(db, 'modulos');
  waiter = await addStaff(db, biz, 'waiter');
  kitchen = await addStaff(db, biz, 'kitchen');
  cashier = await addStaff(db, biz, 'cashier');
  burger = (
    await biz.owner.call<{ id: string }>('product_create', {
      name: 'Hamburguesa',
      price: '40.00',
      categoryId: biz.categories.food,
      areaId: biz.areas.kitchen,
      isCombo: false,
      trackStock: false,
    })
  ).id;
  beer = (
    await biz.owner.call<{ id: string }>('product_create', {
      name: 'Gallo',
      price: '15.00',
      categoryId: biz.categories.drinks,
      areaId: biz.areas.bar,
      isCombo: false,
      trackStock: true,
    })
  ).id;
  await cashier.call('cash_open', { openingCash: '0' });
});
afterAll(() => db.close());

describe('estado de la jornada', () => {
  it('el mesero sabe si la jornada está abierta; cocina no lo consulta', async () => {
    expect(await waiter.call('shift_status')).toEqual({ open: true });
    expect(await kitchen.rpc('shift_status')).toMatchObject({ ok: false, error: { status: 403 } });
    const solo = await seedBusiness(db, 'sinjornada');
    expect(await solo.owner.call('shift_status')).toEqual({ open: false });
  });
});

describe('mesas', () => {
  it('una cuenta por mesa, con el nombre de la mesa; el nombre la sigue si cambia', async () => {
    const table = await biz.owner.call<{ id: string }>('table_create', {
      number: 1,
      label: 'Mesa 1',
      zone: 'Adentro',
    });
    const tab = await waiter.call<Tab>('table_open', { id: table.id });
    expect(tab.label).toBe('Mesa 1');
    expect(await waiter.rpc('table_open', { id: table.id })).toMatchObject({
      ok: false,
      error: { status: 409, code: 'table_occupied' },
    });
    expect(await biz.owner.rpc('table_update', { id: table.id, active: false })).toMatchObject({
      ok: false,
      error: { code: 'table_occupied' },
    });
    await biz.owner.call('table_update', { id: table.id, label: 'Terraza 1' });
    const list = await waiter.call<{ id: string; tab: Tab | null }[]>('tables_list');
    expect(list.find((t) => t.id === table.id)?.tab?.label).toBe('Terraza 1');
  });

  it('un negocio sin el módulo recibe 403 module_inactive', async () => {
    const bare = await seedBusiness(db, 'sinmesas', []);
    expect(await bare.owner.rpc('tables_list')).toMatchObject({
      ok: false,
      error: { status: 403, code: 'module_inactive' },
    });
  });
});

describe('preparación', () => {
  it('cocina ve lo suyo, lo entrega y puede deshacerlo; el anulado ya no se toca', async () => {
    const tab = await waiter.call<Tab>('tab_open', { label: 'Para llevar' });
    const item = await waiter.call<{ id: string }>('item_add', {
      tabId: tab.id,
      productId: burger,
      quantity: 1,
      note: 'sin cebolla',
    });
    await waiter.call('item_add', { tabId: tab.id, productId: beer, quantity: 1 });
    const queue = await kitchen.call<{ pending: { id: string; note: string; tabLabel: string }[] }>(
      'prep_queue',
      {
        areaId: biz.areas.kitchen,
      },
    );
    expect(queue.pending.map((i) => i.id)).toEqual([item.id]);
    expect(queue.pending[0]).toMatchObject({ note: 'sin cebolla', tabLabel: 'Para llevar' });
    await kitchen.call('prep_deliver', { id: item.id });
    expect(
      (await kitchen.call<{ recent: unknown[] }>('prep_queue', { areaId: biz.areas.kitchen }))
        .recent,
    ).toHaveLength(1);
    await kitchen.call('prep_undo', { id: item.id });
    await waiter.call('item_void', { id: item.id, reason: 'Se fue' });
    expect(await kitchen.rpc('prep_deliver', { id: item.id })).toMatchObject({
      ok: false,
      error: { status: 409, code: 'item_voided' },
    });
  });

  it('el mesero no entra a la cola de cocina', async () => {
    expect(await waiter.rpc('prep_queue', { areaId: biz.areas.kitchen })).toMatchObject({
      ok: false,
      error: { status: 403 },
    });
  });
});

describe('tiempo (billar)', () => {
  it('un bloque cobra tarifa × minutos y suma a la cuenta; el combo deja crédito gratis', async () => {
    const table = await biz.owner.call<{ id: string }>('table_create', {
      number: 20,
      label: 'Billar 1',
      zone: 'Billar',
    });
    const resource = await biz.owner.call<{ id: string }>('timer_resource_create', {
      name: 'Billar 1',
      tableId: table.id,
      hourlyRate: '35.00',
      blockMinutes: [30, 60],
      graceMinutes: 10,
    });
    const tab = await waiter.call<Tab>('table_open', { id: table.id });
    expect(
      await waiter.rpc('timer_add_block', { resourceId: resource.id, tabId: tab.id, minutes: 45 }),
    ).toMatchObject({
      ok: false,
      error: { status: 422, code: 'invalid_block' },
    });
    const view = await waiter.call<{ session: { endsAt: string; blocks: { amount: string }[] } }>(
      'timer_add_block',
      {
        resourceId: resource.id,
        tabId: tab.id,
        minutes: 30,
      },
    );
    expect(view.session.blocks[0]?.amount).toBe('17.50');
    await waiter.call('timer_add_block', { resourceId: resource.id, tabId: tab.id, minutes: 60 });
    const detail = await waiter.call<Tab & { charges: { description: string }[] }>('tab_get', {
      id: tab.id,
    });
    expect(detail.total).toBe('52.50');
    expect(detail.charges.map((c) => c.description)).toEqual(['Billar 1: 30 min', 'Billar 1: 1 h']);

    // Combo con 60 min de billar: crédito por unidad × cantidad, gratis al usarse.
    const combo = await biz.owner.call<{ id: string }>('product_create', {
      name: 'Combo Billar',
      price: '80.00',
      categoryId: biz.categories.food,
      areaId: null,
      isCombo: true,
      trackStock: false,
      comboItems: [{ productId: burger, quantity: 1 }],
    });
    await db.sql(
      'insert into app.timer_combo_rules (business_id, combo_id, minutes) values ($1, $2, 60)',
      [biz.businessId, combo.id],
    );
    await waiter.call('item_add', { tabId: tab.id, productId: combo.id, quantity: 2 });
    const board = await waiter.call<{ credits: { id: string; minutes: number }[] }>('timer_board');
    expect(board.credits[0]?.minutes).toBe(120);
    await waiter.call('timer_add_block', {
      resourceId: resource.id,
      tabId: tab.id,
      creditId: board.credits[0]?.id,
    });
    expect((await waiter.call<Tab>('tab_get', { id: tab.id })).total).toBe('212.50');
  });

  it('terminar pasada la tolerancia marca para revisión del dueño, sin cobrar', async () => {
    const resource = await biz.owner.call<{ id: string }>('timer_resource_create', {
      name: 'Billar 2',
      tableId: null,
      hourlyRate: '35.00',
      blockMinutes: [30],
      graceMinutes: 10,
    });
    const tab = await waiter.call<Tab>('tab_open', {});
    const view = await waiter.call<{ session: { id: string } }>('timer_add_block', {
      resourceId: resource.id,
      tabId: tab.id,
      minutes: 30,
    });
    await db.sql(
      `update app.time_blocks set started_at = now() - interval '45 minutes' where session_id = $1`,
      [view.session.id],
    );
    const ended = await waiter.call<{ extraMinutes: number; needsReview: boolean }>('timer_end', {
      id: view.session.id,
    });
    expect(ended).toEqual({ id: view.session.id, extraMinutes: 15, needsReview: true });
    const review = await biz.owner.call<{ sessionId: string }[]>('timer_review_list');
    expect(review.map((r) => r.sessionId)).toContain(view.session.id);
    expect((await waiter.call<Tab>('tab_get', { id: tab.id })).total).toBe('17.50');
  });
});

describe('existencias', () => {
  it('compra con costo promedio y gasto; las ventas descuentan y la anulación corrige', async () => {
    const purchase = await cashier.call<{ totalCost: string }>('stock_purchase', {
      kind: 'product',
      id: beer,
      packs: 1,
      unitsPerPack: 24,
      packPrice: '240.00',
      categoryId: biz.categoryId,
      paidFromDrawer: true,
    });
    expect(purchase.totalCost).toBe('240.00');
    const expenses = await db.sql(
      `select amount::text from app.expenses where business_id = $1 and paid_from_drawer`,
      [biz.businessId],
    );
    expect(expenses).toEqual([{ amount: '240.00' }]);

    const tab = await waiter.call<Tab>('tab_open', {});
    const item = await waiter.call<{ id: string }>('item_add', {
      tabId: tab.id,
      productId: beer,
      quantity: 3,
    });
    const items =
      await biz.owner.call<
        { id: string; quantity: number; averageCost: string; unitMargin: string }[]
      >('stock_items');
    const gallo = items.find((i) => i.id === beer);
    // 24 comprados − 1 del test de cocina − 3 = 20; costo Q10, margen Q5.
    expect(gallo).toMatchObject({ quantity: 20, averageCost: '10.0000', unitMargin: '5.00' });
    await waiter.call('item_update', { id: item.id, quantity: 1 });
    await waiter.call('item_void', { id: item.id, reason: 'x' });
    const after =
      await cashier.call<{ id: string; quantity: number; averageCost: string | null }[]>(
        'stock_items',
      );
    expect(after.find((i) => i.id === beer)).toMatchObject({ quantity: 23, averageCost: null });
  });

  it('el conteo manda y el cierre semanal valúa lo usado de un insumo', async () => {
    const bacon = await biz.owner.call<{ id: string }>('supply_create', {
      name: 'Bacon',
      unit: 'tira',
      minQuantity: 10,
    });
    await biz.owner.call('stock_purchase', {
      kind: 'supply',
      id: bacon.id,
      packs: 1,
      unitsPerPack: 40,
      packPrice: '80.00',
      categoryId: biz.categoryId,
      paidFromDrawer: false,
    });
    const closure = await biz.owner.call<{
      lines: { used: number; cost: string }[];
      totalCost: string;
    }>('stock_close_week', {
      counts: [{ kind: 'supply', id: bacon.id, counted: 25 }],
    });
    expect(closure.lines[0]).toMatchObject({ used: 15, cost: '30.00' });
    expect(closure.totalCost).toBe('30.00');
    const report = await biz.owner.call<{
      items: { id: string; toBuy: number; value: string | null }[];
    }>('stock_report');
    expect(report.items.find((i) => i.id === bacon.id)).toMatchObject({ value: '50.00', toBuy: 0 });
  });

  it('anular la última compra saca lo comprado y desactiva su gasto; no si ya se contó', async () => {
    const hielo = await biz.owner.call<{ id: string }>('supply_create', {
      name: 'Hielo',
      unit: 'unidad',
      minQuantity: 0,
    });
    await biz.owner.call('stock_purchase', {
      kind: 'supply',
      id: hielo.id,
      packs: 2,
      unitsPerPack: 1,
      packPrice: '10.00',
      categoryId: biz.categoryId,
      paidFromDrawer: false,
    });
    const history = await biz.owner.call<{ id: string; voidable: boolean }[]>('stock_history', {
      kind: 'supply',
      id: hielo.id,
    });
    expect(history[0]?.voidable).toBe(true);
    await biz.owner.call('stock_void', {
      kind: 'supply',
      id: hielo.id,
      movementId: history[0]?.id,
    });
    const inactive = await db.sql(
      `select active from app.expenses where description like '%Hielo%'`,
    );
    expect(inactive).toEqual([{ active: false }]);
    expect(
      await biz.owner.rpc('stock_void', {
        kind: 'supply',
        id: hielo.id,
        movementId: history[0]?.id,
      }),
    ).toMatchObject({
      ok: false,
      error: { status: 409, code: 'purchase_voided' },
    });
  });

  it('la caja no ve costos ni cuenta', async () => {
    const items = await cashier.call<{ averageCost: string | null }[]>('stock_items');
    expect(items.every((i) => i.averageCost === null)).toBe(true);
    expect(await cashier.rpc('stock_report')).toMatchObject({ ok: false, error: { status: 403 } });
  });
});
