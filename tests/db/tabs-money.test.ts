import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addStaff, seedBusiness, TestDb, type Caller, type SeededBusiness } from './harness';

interface Tab {
  id: string;
  total: string;
  paid: string;
  pending: string;
  balance: string;
  status: string;
}
interface Item {
  id: string;
  status: string;
  unitPrice: string;
  children: { productId: string; quantity: number; status: string; comboChoiceId: string | null }[];
}
interface Product {
  id: string;
}

let db: TestDb;
let biz: SeededBusiness;
let other: SeededBusiness;
let cashier: Caller;
let waiter: Caller & { staffId: string };
const products: Record<string, Product> = {};

async function product(name: string, price: string, extra: Record<string, unknown> = {}) {
  const created = await biz.owner.call<Product>('product_create', {
    name,
    price,
    categoryId: biz.categories.food,
    areaId: biz.areas.kitchen,
    isCombo: false,
    trackStock: false,
    ...extra,
  });
  products[name] = created;
  return created;
}

async function openTab(by: Caller = waiter): Promise<Tab> {
  return by.call<Tab>('tab_open', {});
}

beforeAll(async () => {
  db = await TestDb.create();
  biz = await seedBusiness(db, 'grillos');
  other = await seedBusiness(db, 'otro');
  cashier = await addStaff(db, biz, 'cashier', 'Caja');
  waiter = await addStaff(db, biz, 'waiter', 'Mesero');
  await product('Hamburguesa', '40.00');
  await product('Alitas', '45.00');
  await product('Gallo', '15.00', { categoryId: biz.categories.drinks, areaId: biz.areas.bar });
  await product('Cabro', '15.00', { categoryId: biz.categories.drinks, areaId: biz.areas.bar });
  await cashier.call('cash_open', { openingCash: '200.00' });
});
afterAll(() => db.close());

describe('cuentas y pedidos', () => {
  it('sin jornada abierta no se abre cuenta', async () => {
    const r = await other.owner.rpc('tab_open', {});
    expect(r).toMatchObject({ ok: false, error: { status: 409, code: 'no_open_cash_closure' } });
  });

  it('el total suma pedidos y el precio queda copiado en el pedido', async () => {
    const tab = await openTab();
    await waiter.call('item_add', {
      tabId: tab.id,
      productId: products['Hamburguesa']?.id,
      quantity: 2,
    });
    await biz.owner.call('product_update', { id: products['Hamburguesa']?.id, price: '50.00' });
    const detail = await waiter.call<Tab & { items: Item[] }>('tab_get', { id: tab.id });
    expect(detail.total).toBe('80.00');
    expect(detail.items[0]?.unitPrice).toBe('40.00');
    await biz.owner.call('product_update', { id: products['Hamburguesa']?.id, price: '40.00' });
  });

  it('un combo crea sus partes en cero, cada una con su reparto', async () => {
    const combo = await biz.owner.call<Product & { comboChoices: { id: string }[] }>(
      'product_create',
      {
        name: 'Cubetazo',
        price: '120.00',
        categoryId: biz.categories.drinks,
        areaId: null,
        isCombo: true,
        trackStock: false,
        comboItems: [{ productId: products['Alitas']?.id, quantity: 1 }],
        comboChoices: [
          {
            label: 'Cervezas',
            quantity: 5,
            productIds: [products['Gallo']?.id, products['Cabro']?.id],
          },
        ],
      },
    );
    const choiceId = combo.comboChoices[0]?.id;
    const tab = await openTab();
    const bad = await waiter.rpc('item_add', {
      tabId: tab.id,
      productId: combo.id,
      quantity: 1,
      choices: [{ choiceId, picks: [{ productId: products['Gallo']?.id, quantity: 4 }] }],
    });
    expect(bad).toMatchObject({ ok: false, error: { status: 422, code: 'invalid_combo_mix' } });
    const item = await waiter.call<Item>('item_add', {
      tabId: tab.id,
      productId: combo.id,
      quantity: 2,
      choices: [
        {
          choiceId,
          picks: [
            { productId: products['Gallo']?.id, quantity: 2 },
            { productId: products['Cabro']?.id, quantity: 3 },
          ],
        },
      ],
    });
    expect(item.children.map((c) => c.quantity).sort()).toEqual([2, 4, 6]);
    // Cambiar el reparto: Cabro sale (se anula), Gallo sube a 5 por combo.
    const edited = await waiter.call<Item>('item_update', {
      id: item.id,
      choices: [{ choiceId, picks: [{ productId: products['Gallo']?.id, quantity: 5 }] }],
    });
    const live = edited.children.filter((c) => c.status !== 'voided');
    expect(live.map((c) => c.quantity).sort((a, b) => a - b)).toEqual([2, 10]);
    const detail = await waiter.call<Tab>('tab_get', { id: tab.id });
    expect(detail.total).toBe('240.00');
  });

  it('el mesero edita solo en los primeros 5 minutos; la caja siempre', async () => {
    const tab = await openTab();
    const item = await waiter.call<Item>('item_add', {
      tabId: tab.id,
      productId: products['Alitas']?.id,
      quantity: 1,
    });
    await db.sql(
      `update app.order_items set created_at = now() - interval '5 minutes' where id = $1`,
      [item.id],
    );
    const late = await waiter.rpc('item_void', { id: item.id, reason: 'Error' });
    expect(late).toMatchObject({ ok: false, error: { status: 403, code: 'edit_window_expired' } });
    const voided = await cashier.call<Item>('item_void', { id: item.id, reason: 'Cliente cambió' });
    expect(voided.status).toBe('voided');
    expect((await waiter.call<Tab>('tab_get', { id: tab.id })).total).toBe('0.00');
  });

  it('cortesía solo del dueño: precio a cero y queda auditada', async () => {
    const tab = await openTab();
    const item = await waiter.call<Item>('item_add', {
      tabId: tab.id,
      productId: products['Alitas']?.id,
      quantity: 1,
    });
    expect(await cashier.rpc('item_comp', { id: item.id, reason: 'x' })).toMatchObject({
      ok: false,
      error: { status: 403 },
    });
    const comped = await biz.owner.call<Item>('item_comp', { id: item.id, reason: 'Cumpleaños' });
    expect(comped.unitPrice).toBe('0.00');
    const audit = await db.sql(
      `select 1 from app.audit_log where action = 'item.comped' and entity_id = $1`,
      [item.id],
    );
    expect(audit).toHaveLength(1);
  });

  it('la cuenta de otro negocio no existe para mí', async () => {
    const mine = await openTab();
    const r = await other.owner.rpc('tab_get', { id: mine.id });
    expect(r.ok).toBe(false);
    const r2 = await db.as(other.owner.userId).rpc('item_add', {
      tabId: mine.id,
      productId: products['Alitas']?.id,
      quantity: 1,
    });
    expect(r2.ok).toBe(false);
  });
});

describe('pagos', () => {
  it('tarjeta: Q40 cobra Q2 de recargo aparte; Q17.50 redondea hacia arriba a Q0.88', async () => {
    const tab = await openTab();
    await waiter.call('item_add', {
      tabId: tab.id,
      productId: products['Hamburguesa']?.id,
      quantity: 1,
    });
    const r = await cashier.call<{ payment: { surcharge: string; charged: string }; tab: Tab }>(
      'payment_create',
      {
        tabId: tab.id,
        amount: '40',
        method: 'card',
      },
    );
    expect(r.payment).toMatchObject({ surcharge: '2.00', charged: '42.00' });
    expect(r.tab.balance).toBe('0.00');

    const tab2 = await openTab();
    await db.sql(
      `insert into app.order_items (business_id, tab_id, product_id, quantity, unit_price, created_by, occurred_at)
       select business_id, id, $2, 1, 17.50, opened_by, now() from app.tabs where id = $1`,
      [tab2.id, products['Alitas']?.id],
    );
    const r2 = await cashier.call<{ payment: { surcharge: string } }>('payment_create', {
      tabId: tab2.id,
      amount: '17.50',
      method: 'card',
    });
    expect(r2.payment.surcharge).toBe('0.88');
  });

  it('no se cobra más que el saldo', async () => {
    const tab = await openTab();
    await waiter.call('item_add', {
      tabId: tab.id,
      productId: products['Alitas']?.id,
      quantity: 1,
    });
    const r = await cashier.rpc('payment_create', {
      tabId: tab.id,
      amount: '45.01',
      method: 'cash',
    });
    expect(r).toMatchObject({ ok: false, error: { status: 409, code: 'payment_exceeds_balance' } });
  });

  it('la caja solo deja pendiente una transferencia; cerrar exige saldo cero', async () => {
    const tab = await openTab();
    await waiter.call('item_add', {
      tabId: tab.id,
      productId: products['Alitas']?.id,
      quantity: 1,
    });
    const cash = await cashier.rpc('payment_create', {
      tabId: tab.id,
      amount: '45',
      method: 'cash',
      status: 'pending',
    });
    expect(cash).toMatchObject({ ok: false, error: { status: 422, code: 'pending_not_allowed' } });
    expect(await cashier.rpc('tab_close', { id: tab.id })).toMatchObject({
      ok: false,
      error: { code: 'balance_not_zero' },
    });
    await cashier.call('payment_create', {
      tabId: tab.id,
      amount: '45',
      method: 'transfer',
      status: 'pending',
    });
    const closed = await cashier.call<Tab>('tab_close', { id: tab.id });
    expect(closed).toMatchObject({ status: 'closed', pending: '45.00', balance: '0.00' });
  });

  it('rechazar una transferencia de una cuenta cerrada la reabre sin mesa', async () => {
    const tab = await openTab();
    await waiter.call('item_add', {
      tabId: tab.id,
      productId: products['Alitas']?.id,
      quantity: 1,
    });
    const { payment } = await cashier.call<{ payment: { id: string } }>('payment_create', {
      tabId: tab.id,
      amount: '45',
      method: 'transfer',
      status: 'pending',
    });
    await cashier.call('tab_close', { id: tab.id });
    await cashier.call('payment_reject', { id: payment.id, reason: 'No llegó' });
    const detail = await cashier.call<Tab>('tab_get', { id: tab.id });
    expect(detail).toMatchObject({ status: 'open', balance: '45.00' });
  });

  it('el mesero cobra solo si el negocio lo activó, y queda pendiente', async () => {
    const tab = await openTab();
    await waiter.call('item_add', {
      tabId: tab.id,
      productId: products['Alitas']?.id,
      quantity: 1,
    });
    expect(
      await waiter.rpc('payment_create', { tabId: tab.id, amount: '45', method: 'cash' }),
    ).toMatchObject({
      ok: false,
      error: { status: 403 },
    });
    await db.sql(
      `update app.businesses set settings = jsonb_set(settings, '{core,waiters_collect}', 'true') where id = $1`,
      [biz.businessId],
    );
    const r = await waiter.call<{ payment: { status: string }; tab: Tab }>('payment_create', {
      tabId: tab.id,
      amount: '45',
      method: 'cash',
    });
    expect(r.payment.status).toBe('pending');
    expect(await cashier.rpc('tab_close', { id: tab.id })).toMatchObject({
      ok: false,
      error: { code: 'pending_collections' },
    });
    const [row] = await db.sql<{ id: string }>(`select id from app.payments where tab_id = $1`, [
      tab.id,
    ]);
    await cashier.call('payment_confirm', { id: row?.id });
    expect((await cashier.call<Tab>('tab_close', { id: tab.id })).status).toBe('closed');
  });
});

describe('jornada', () => {
  it('el cierre calcula el esperado y exige nota si no cuadra', async () => {
    const solo = await seedBusiness(db, 'caja');
    const owner = solo.owner;
    const p = await owner.call<Product>('product_create', {
      name: 'Pupusa',
      price: '10.00',
      categoryId: solo.categories.food,
      areaId: solo.areas.kitchen,
      isCombo: false,
      trackStock: false,
    });
    const closure = await owner.call<{ id: string }>('cash_open', { openingCash: '100' });
    const tab = await owner.call<Tab>('tab_open', {});
    await owner.call('item_add', { tabId: tab.id, productId: p.id, quantity: 3 });
    await owner.call('payment_create', { tabId: tab.id, amount: '30', method: 'cash' });
    await owner.call('expense_create', {
      date: '2026-12-31',
      categoryId: solo.categoryId,
      description: 'Hielo',
      amount: '5',
      paidFromDrawer: true,
    });
    const current = await owner.call<{ expectedCash: string }>('cash_current');
    expect(current.expectedCash).toBe('125.00');
    expect(await owner.rpc('cash_close', { id: closure.id, countedCash: '120' })).toMatchObject({
      ok: false,
      error: { status: 422, code: 'note_required' },
    });
    const closed = await owner.call<{ difference: string; carriedOverTabs: number }>('cash_close', {
      id: closure.id,
      countedCash: '120',
      note: 'Faltan 5',
    });
    expect(closed).toMatchObject({ difference: '-5.00', carriedOverTabs: 1 });
    // Efectivo anotado después en una jornada ya cerrada: rechazado (decisión 0016).
    const lateCash = await owner.rpc('payment_create', {
      tabId: tab.id,
      amount: '1',
      method: 'cash',
      lateEntry: true,
      occurredAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(lateCash.ok).toBe(false);
  });
});
