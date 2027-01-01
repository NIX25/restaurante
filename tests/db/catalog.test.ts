import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedBusiness, TestDb, type SeededBusiness } from './harness';

interface Category {
  id: string;
  name: string;
  active: boolean;
}

let db: TestDb;
let shop: SeededBusiness;
let other: SeededBusiness;

beforeAll(async () => {
  db = await TestDb.create();
  // Una tienda: solo existencias, sin mesas ni cocina.
  shop = await seedBusiness(db, 'tienda', ['stock']);
  other = await seedBusiness(db, 'otra', ['stock']);
});
afterAll(() => db.close());

describe('categorías propias', () => {
  it('la dueña crea las suyas; el nombre no se repite entre las activas (sin importar mayúsculas)', async () => {
    const lipsticks = await shop.owner.call<Category>('category_create', { name: 'Labiales' });
    expect(lipsticks).toMatchObject({ name: 'Labiales', active: true });
    expect(await shop.owner.rpc('category_create', { name: 'labiales' })).toMatchObject({
      ok: false,
      error: { status: 409, code: 'name_taken' },
    });
    const list = await shop.owner.call<Category[]>('categories_list');
    expect(list.map((c) => c.name)).toContain('Labiales');
  });

  it('un producto de tienda no necesita área; con su categoría en la vista', async () => {
    const [base] = await shop.owner.call<Category[]>('categories_list');
    const product = await shop.owner.call<{ category: string; areaId: null }>('product_create', {
      name: 'Labial mate Rouge 05',
      price: '85.00',
      categoryId: base?.id,
      isCombo: false,
      trackStock: true,
    });
    expect(product).toMatchObject({ category: base?.name, areaId: null });
  });

  it('una categoría con productos activos no se desactiva', async () => {
    const [base] = await shop.owner.call<Category[]>('categories_list');
    expect(await shop.owner.rpc('category_update', { id: base?.id, active: false })).toMatchObject({
      ok: false,
      error: { status: 409, code: 'category_in_use' },
    });
  });

  it('no se usa la categoría de otro negocio', async () => {
    const [foreign] = await other.owner.call<Category[]>('categories_list');
    const r = await shop.owner.rpc('product_create', {
      name: 'Ajeno',
      price: '1.00',
      categoryId: foreign?.id,
      isCombo: false,
      trackStock: true,
    });
    expect(r).toMatchObject({ ok: false, error: { status: 422, code: 'invalid_reference' } });
  });

  it('una tienda sin cocina no recibe áreas; el restaurante sí', async () => {
    expect(shop.areas).toEqual({ kitchen: '', bar: '' });
    const restaurant = await seedBusiness(db, 'resto');
    expect(restaurant.areas.kitchen).not.toBe('');
  });

  it('existencias muestran el nombre de la categoría', async () => {
    const items = await shop.owner.call<{ name: string; category: string }[]>('stock_items');
    expect(items[0]).toMatchObject({ name: 'Labial mate Rouge 05', category: 'Comida' });
  });
});
