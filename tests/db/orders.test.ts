import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addStaff, seedBusiness, TestDb, type SeededBusiness } from './harness';

interface Order {
  id: string;
  state: string;
  delivered: boolean;
  total: string;
  paid: string;
  balance: string;
  discount: string;
  customer: { name: string | null; phone: string | null; address: string | null };
  items: { productId: string; discount: string; lineTotal: string }[];
  payments: { status: string }[];
}

let db: TestDb;
let shop: SeededBusiness;
let lipstick: string;
let gloss: string;

async function stockOf(product: string): Promise<number> {
  const items = await shop.owner.call<{ id: string; quantity: number }[]>('stock_items');
  return items.find((i) => i.id === product)?.quantity ?? NaN;
}

beforeAll(async () => {
  db = await TestDb.create();
  shop = await seedBusiness(db, 'mala', ['stock', 'counter']);
  const create = (name: string, price: string) =>
    shop.owner.call<{ id: string }>('product_create', {
      name,
      price,
      categoryId: shop.categories.food,
      isCombo: false,
      trackStock: true,
    });
  lipstick = (await create('Labial Rouge 05', '85.00')).id;
  gloss = (await create('Gloss cereza', '55.00')).id;
  for (const id of [lipstick, gloss]) {
    await shop.owner.call('stock_purchase', {
      kind: 'product',
      id,
      packs: 1,
      unitsPerPack: 10,
      packPrice: '300.00',
      categoryId: shop.categoryId,
      paidFromDrawer: false,
    });
  }
});
afterAll(() => db.close());

describe('pedidos', () => {
  it('venta normal: entregada y pagada queda lista y descuenta existencias', async () => {
    const order = await shop.owner.call<Order>('order_create', {
      customer: { name: 'Ana', phone: '5555-1234', address: 'Zona 1, casa 4' },
      items: [{ productId: lipstick, quantity: 2 }],
      delivered: true,
      payment: { amount: '170.00', method: 'cash' },
    });
    expect(order).toMatchObject({ state: 'done', total: '170.00', balance: '0.00' });
    expect(order.customer).toEqual({ name: 'Ana', phone: '5555-1234', address: 'Zona 1, casa 4' });
    expect(await stockOf(lipstick)).toBe(8);
  });

  it('contra entrega: entregada sin pago queda por cobrar; al cobrar, lista', async () => {
    const order = await shop.owner.call<Order>('order_create', {
      items: [{ productId: gloss, quantity: 1 }],
      delivered: true,
    });
    expect(order.state).toBe('unpaid');
    const paid = await shop.owner.call<Order>('order_pay', {
      id: order.id,
      amount: '55',
      method: 'transfer',
    });
    expect(paid.state).toBe('done');
  });

  it('apartado con anticipo: separado del inventario; se entrega y se cobra el resto', async () => {
    const order = await shop.owner.call<Order>('order_create', {
      customer: { name: 'Beti' },
      deliverOn: '2027-01-10',
      items: [{ productId: gloss, quantity: 2 }],
      delivered: false,
      payment: { amount: '50', method: 'cash' },
    });
    expect(order).toMatchObject({ state: 'reserved', paid: '50.00', balance: '60.00' });
    expect(await stockOf(gloss)).toBe(7);
    const pending = await shop.owner.call<{ id: string }[]>('orders_list', { state: 'reserved' });
    expect(pending.map((o) => o.id)).toContain(order.id);
    const delivered = await shop.owner.call<Order>('order_deliver', { id: order.id });
    expect(delivered.state).toBe('unpaid');
    expect(
      await shop.owner.rpc('order_pay', { id: order.id, amount: '60.01', method: 'cash' }),
    ).toMatchObject({ ok: false, error: { status: 409, code: 'payment_exceeds_balance' } });
    expect(
      (await shop.owner.call<Order>('order_pay', { id: order.id, amount: '60', method: 'cash' }))
        .state,
    ).toBe('done');
  });

  it('descuentos: por producto y al pedido, repartido al centavo entre las líneas', async () => {
    const order = await shop.owner.call<Order>('order_create', {
      items: [
        { productId: lipstick, quantity: 1, discount: '5.00' },
        { productId: gloss, quantity: 1 },
      ],
      discount: '10.00',
      delivered: true,
    });
    // 85 + 55 = 140 − 5 − 10 = 125; los descuentos suman exactamente 15.
    expect(order).toMatchObject({ total: '125.00', discount: '15.00' });
    const sum = order.items.reduce((s, i) => s + Number(i.discount), 0);
    expect(sum).toBeCloseTo(15, 2);
    const audit = await db.sql(
      `select 1 from app.audit_log where action = 'order.discount' and entity_id = $1`,
      [order.id],
    );
    expect(audit).toHaveLength(1);
  });

  it('solo la dueña da descuentos; caja vende sin descuento', async () => {
    const cashier = await addStaff(db, shop, 'cashier');
    expect(
      await cashier.rpc('order_create', {
        items: [{ productId: gloss, quantity: 1, discount: '1.00' }],
        delivered: true,
      }),
    ).toMatchObject({ ok: false, error: { status: 403 } });
    expect(
      (
        await cashier.call<Order>('order_create', {
          items: [{ productId: gloss, quantity: 1 }],
          delivered: true,
        })
      ).state,
    ).toBe('unpaid');
  });

  it('cancelar un apartado devuelve el producto y marca devuelto el anticipo', async () => {
    const before = await stockOf(lipstick);
    const order = await shop.owner.call<Order>('order_create', {
      items: [{ productId: lipstick, quantity: 1 }],
      delivered: false,
      payment: { amount: '20', method: 'cash' },
    });
    expect(await stockOf(lipstick)).toBe(before - 1);
    const cancelled = await shop.owner.call<Order>('order_cancel', {
      id: order.id,
      reason: 'Ya no lo quiso',
    });
    expect(cancelled.state).toBe('cancelled');
    expect(cancelled.payments[0]?.status).toBe('rejected');
    expect(await stockOf(lipstick)).toBe(before);
    expect(
      await shop.owner.rpc('order_pay', { id: order.id, amount: '1', method: 'cash' }),
    ).toMatchObject({
      ok: false,
      error: { status: 409, code: 'order_closed' },
    });
  });

  it('el reporte del mes de una tienda cuenta los pagos por fecha, sin jornadas', async () => {
    const month = (
      await db.sql<{ m: string }>(
        `select to_char(now() at time zone 'America/Guatemala', 'YYYY-MM') as m`,
      )
    )[0]?.m;
    const report = await shop.owner.call<{ payments: { status: string; amount: string }[] }>(
      'report_monthly',
      { month },
    );
    const counted = report.payments
      .filter((p) => p.status !== 'rejected')
      .reduce((s, p) => s + Number(p.amount), 0);
    // 170 + 55 + 50 + 60 = 335 (el anticipo devuelto no cuenta).
    expect(counted).toBe(335);
  });

  it('los pedidos no aparecen como cuentas del restaurante', async () => {
    expect(await shop.owner.call<unknown[]>('tabs_list', {})).toEqual([]);
  });

  it('un negocio sin el módulo no crea pedidos', async () => {
    const restaurant = await seedBusiness(db, 'resto2');
    expect(await restaurant.owner.rpc('orders_list', { state: 'reserved' })).toMatchObject({
      ok: false,
      error: { status: 403, code: 'module_inactive' },
    });
  });

  it('caja mixta: crea productos nuevos, reparte el costo por valor de venta y deja un solo gasto', async () => {
    const before = await stockOf(lipstick);
    const box = await shop.owner.call<{
      total: string;
      lines: { name: string; lineCost: string; unitCost: string }[];
    }>('stock_box_purchase', {
      supplier: 'Distribuidora X',
      total: '300.00',
      categoryId: shop.categoryId,
      lines: [
        { productId: lipstick, quantity: 2 },
        {
          newProduct: {
            name: 'Base líquida 02',
            price: '170.00',
            categoryId: shop.categories.food,
          },
          quantity: 1,
        },
      ],
    });
    // Valor de venta: 2 × 85 = 170 y 1 × 170 = 170 → mitad y mitad.
    expect(box.lines.map((l) => l.lineCost)).toEqual(['150.00', '150.00']);
    expect(box.lines[0]?.unitCost).toBe('75.00');
    expect(await stockOf(lipstick)).toBe(before + 2);
    const expenses = await db.sql<{ n: number }>(
      `select count(*)::int as n from app.expenses where business_id = $1 and description like 'Caja de Distribuidora X%'`,
      [shop.businessId],
    );
    expect(expenses[0]?.n).toBe(1);
    const created = await shop.owner.call<{ name: string; trackStock: boolean }[]>('products_list');
    expect(created.find((p) => p.name === 'Base líquida 02')?.trackStock).toBe(true);
  });

  it('caja mixta: una línea de la caja no se anula sola', async () => {
    const history = await shop.owner.call<{ id: string; type: string }[]>('stock_history', {
      kind: 'product',
      id: lipstick,
    });
    const purchase = history.find((m) => m.type === 'purchase');
    expect(
      await shop.owner.rpc('stock_void', {
        kind: 'product',
        id: lipstick,
        movementId: purchase?.id,
      }),
    ).toMatchObject({
      ok: false,
      error: { status: 409, code: 'purchase_in_box' },
    });
  });

  it('caja mixta: caja no crea productos nuevos y el costo conocido no puede pasar del total', async () => {
    const cashier = await addStaff(db, shop, 'cashier', 'Caja 2');
    expect(
      await cashier.rpc('stock_box_purchase', {
        total: '10',
        categoryId: shop.categoryId,
        lines: [
          { newProduct: { name: 'X', price: '1', categoryId: shop.categories.food }, quantity: 1 },
        ],
      }),
    ).toMatchObject({ ok: false, error: { status: 403 } });
    expect(
      await shop.owner.rpc('stock_box_purchase', {
        total: '10',
        categoryId: shop.categoryId,
        lines: [{ productId: gloss, quantity: 2, unitCost: '6' }],
      }),
    ).toMatchObject({ ok: false, error: { status: 422, code: 'box_known_exceeds_total' } });
  });
});
