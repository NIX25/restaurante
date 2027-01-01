import type { ItemView, ProductView } from '@/contract';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/api/client';
import { errorMessage } from '../../src/api/error-messages';
import { coreSettings } from '../../src/boot/core-settings';
import {
  MAX_NOTE_LENGTH,
  MAX_QUANTITY,
  addOne,
  cartSize,
  itemPayload,
  noteOf,
  quantityOf,
  removeOne,
  setNote,
  withoutSent,
} from '../../src/screens/tab/cart';
import { productGroups } from '../../src/screens/tab/product-groups';
import { comboParts, editMinutesLeft, tabLines } from '../../src/screens/tab/tab-lines';

function item(over: Partial<ItemView>): ItemView {
  return {
    id: 'i',
    tabId: 't',
    productId: 'p',
    productName: 'Gallo',
    parentItemId: null,
    quantity: 1,
    unitPrice: '13.00',
    lineTotal: '13.00',
    note: null,
    status: 'pending',
    areaId: null,
    createdBy: 's',
    lateEntry: false,
    occurredAt: '2026-11-28T20:00:00.000Z',
    createdAt: '2026-11-28T20:00:00.000Z',
    void: null,
    children: [],
    ...over,
  } as ItemView;
}

function product(over: Partial<ProductView>): ProductView {
  return {
    id: 'p',
    name: 'Gallo',
    price: '13.00',
    categoryId: 'c-drinks',
    category: 'Bebidas',
    categorySort: 1,
    areaId: 'a',
    isCombo: false,
    trackStock: false,
    active: true,
    comboItems: [],
    comboChoices: [],
    ...over,
  };
}

describe('cart', () => {
  it('adds, counts and removes per product, keeping order', () => {
    let cart = addOne(addOne(addOne([], 'gallo'), 'asada'), 'gallo');
    expect(cart).toEqual([
      { productId: 'gallo', quantity: 2 },
      { productId: 'asada', quantity: 1 },
    ]);
    expect(cartSize(cart)).toBe(3);
    cart = removeOne(removeOne(cart, 'asada'), 'gallo');
    expect(cart).toEqual([{ productId: 'gallo', quantity: 1 }]);
    expect(quantityOf(cart, 'asada')).toBe(0);
  });

  it('never goes over the contract limit of 99', () => {
    const cart = [{ productId: 'x', quantity: MAX_QUANTITY }] as const;
    expect(addOne(cart, 'x')).toBe(cart);
  });

  it('keeps only what was not sent after a partial failure', () => {
    const cart = addOne(addOne([], 'a'), 'b');
    expect(withoutSent(cart, ['a'])).toEqual([{ productId: 'b', quantity: 1 }]);
  });

  it('keeps a note per product that survives adding and removing units', () => {
    let cart = setNote(addOne(addOne([], 'burger'), 'beer'), 'burger', 'Sin pepinillos');
    cart = addOne(cart, 'burger');
    expect(noteOf(cart, 'burger')).toBe('Sin pepinillos');
    expect(noteOf(cart, 'beer')).toBe('');
    cart = removeOne(cart, 'burger');
    expect(cart[0]).toEqual({ productId: 'burger', quantity: 1, note: 'Sin pepinillos' });
  });

  it('clears a blank note, ignores products not in the cart and caps the length', () => {
    const cart = setNote(addOne([], 'burger'), 'burger', 'Sin cebolla');
    expect(setNote(cart, 'burger', '   ')).toEqual([{ productId: 'burger', quantity: 1 }]);
    expect(setNote(cart, 'beer', 'Fría')).toBe(cart);
    expect(noteOf(setNote(cart, 'burger', 'x'.repeat(300)), 'burger')).toHaveLength(
      MAX_NOTE_LENGTH,
    );
  });

  it('sends the trimmed note only when it has text', () => {
    expect(itemPayload({ productId: 'a', quantity: 2, note: '  sin hielo ' })).toEqual({
      productId: 'a',
      quantity: 2,
      note: 'sin hielo',
    });
    expect(itemPayload({ productId: 'a', quantity: 1 })).toEqual({ productId: 'a', quantity: 1 });
  });
});

describe('tabLines', () => {
  it('orders by arrival and takes each combo children as the API nests them', () => {
    const child = item({
      id: 'k',
      parentItemId: 'c',
      productName: 'Gallo',
      createdAt: '2026-11-28T20:01:00.000Z',
    });
    const combo = item({
      id: 'c',
      productName: 'Combo Grillo',
      createdAt: '2026-11-28T20:01:00.000Z',
      children: [child],
    });
    const first = item({ id: 'g', createdAt: '2026-11-28T20:00:00.000Z' });
    expect(tabLines([combo, first])).toEqual([
      { item: first, children: [] },
      { item: combo, children: [child] },
    ]);
  });

  it('counts edit minutes left from created_at, never below zero', () => {
    const created = item({ createdAt: '2026-11-28T20:00:00.000Z' });
    const at = (iso: string) => new Date(iso).getTime();
    expect(editMinutesLeft(created, 5, at('2026-11-28T20:00:30.000Z'))).toBe(5);
    expect(editMinutesLeft(created, 5, at('2026-11-28T20:04:59.000Z'))).toBe(1);
    expect(editMinutesLeft(created, 5, at('2026-11-28T20:05:00.000Z'))).toBe(0);
    expect(editMinutesLeft(created, 5, at('2026-11-28T21:00:00.000Z'))).toBe(0);
  });
});

describe('productGroups', () => {
  const products = [
    product({
      id: '1',
      name: 'Combo Grillo',
      isCombo: true,
      categoryId: 'c-food',
      category: 'Comida',
      categorySort: 0,
      areaId: null,
    }),
    product({
      id: '2',
      name: 'Carne Asada',
      categoryId: 'c-food',
      category: 'Comida',
      categorySort: 0,
    }),
    product({
      id: '3',
      name: 'Café frío',
      categoryId: 'c-drinks',
      category: 'Bebidas',
      categorySort: 1,
    }),
    product({
      id: '4',
      name: 'Viejo',
      categoryId: 'c-drinks',
      category: 'Bebidas',
      categorySort: 1,
      active: false,
    }),
  ];

  it('combos primero y luego cada categoría del negocio en su orden', () => {
    expect(productGroups(products).map((g) => g.label)).toEqual(['Combos', 'Comida', 'Bebidas']);
    expect(productGroups(products).map((g) => g.products.map((p) => p.id))).toEqual([
      ['1'],
      ['2'],
      ['3'],
    ]);
  });

  it('una tienda sin combos no muestra el grupo de combos', () => {
    const shop = [
      product({
        id: 'l',
        name: 'Labial 05',
        categoryId: 'c-lab',
        category: 'Labiales',
        categorySort: 0,
      }),
    ];
    expect(productGroups(shop).map((g) => g.label)).toEqual(['Labiales']);
  });

  it('searches ignoring case and accents', () => {
    expect(productGroups(products, 'CAFE').flatMap((g) => g.products.map((p) => p.id))).toEqual([
      '3',
    ]);
    expect(productGroups(products, 'viejo').flatMap((g) => g.products)).toEqual([]);
  });
});

describe('coreSettings', () => {
  it('reads core settings and falls back to safe values when malformed', () => {
    expect(
      coreSettings({ settings: { core: { card_surcharge: 0.05, item_edit_window_minutes: 5 } } }),
    ).toEqual({
      cardSurcharge: 0.05,
      editWindowMinutes: 5,
      waitersCollect: false,
    });
    expect(coreSettings({ settings: { core: { card_surcharge: 'x' } } })).toEqual({
      cardSurcharge: 0,
      editWindowMinutes: 0,
      waitersCollect: false,
    });
  });
});

describe('errorMessage', () => {
  it('translates contract codes and falls back by status', () => {
    expect(errorMessage(new ApiError(409, 'no_open_cash_closure'))).toBe(
      'La caja no ha abierto la jornada.',
    );
    expect(errorMessage(new ApiError(403, 'edit_window_expired'))).toMatch(/Ya pasó el tiempo/);
    expect(errorMessage(new ApiError(502, 'http_502'))).toBe(
      'El servidor falló. Intenta otra vez.',
    );
    expect(errorMessage(new ApiError(418, 'teapot'))).toBe('No se pudo completar.');
    expect(errorMessage(new Error('x'))).toBe('No se pudo completar.');
  });
});

describe('comboParts', () => {
  const child = (name: string, quantity: number, voided = false) =>
    item({
      productName: name,
      quantity,
      parentItemId: 'combo',
      ...(voided ? { void: { reason: 'Cambio de mezcla del combo', by: 's', at: 'x' } } : {}),
    });

  it('lists what the combo brings with quantities, without parts taken out by a new split', () => {
    const line = {
      item: item({ id: 'combo' }),
      children: [child('Alitas', 1), child('Gallo', 2), child('Cabro', 3), child('Cabro', 5, true)],
    };
    expect(comboParts(line)).toBe('Incluye 1 × Alitas, 2 × Gallo, 3 × Cabro');
  });

  it('shows everything a voided combo brought, and nothing for a plain item', () => {
    const voided = item({ id: 'combo', void: { reason: 'x', by: 's', at: 'x' } });
    expect(comboParts({ item: voided, children: [child('Gallo', 5, true)] })).toBe(
      'Incluye 5 × Gallo',
    );
    expect(comboParts({ item: item({}), children: [] })).toBeNull();
  });
});
