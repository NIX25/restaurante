import { describe, expect, it } from 'vitest';
import {
  costToMoney,
  countSummary,
  emptyPurchase,
  parseUnits,
  purchasePreview,
  validatePurchase,
} from '../../src/screens/admin/stock/stock-form';

describe('parseUnits', () => {
  it('accepts whole units, at least one for purchases and waste', () => {
    expect(parseUnits('24', 'purchase')).toBe(24);
    expect(parseUnits(' 2 ', 'waste')).toBe(2);
    expect(parseUnits('0', 'purchase')).toBeNull();
  });

  it('lets a count be zero', () => {
    expect(parseUnits('0', 'count')).toBe(0);
  });

  it('rejects decimals, signs, text and absurd amounts', () => {
    for (const bad of ['1.5', '-3', 'doce', '', '10001']) {
      expect(parseUnits(bad, 'purchase')).toBeNull();
    }
  });
});

describe('countSummary', () => {
  it('says what is missing, extra or matching', () => {
    expect(countSummary(12, 9)).toBe('Faltan 3 unidades: se esperaban 12 y hay 9.');
    expect(countSummary(5, 6)).toBe('Sobran 1 unidad: se esperaban 5 y hay 6.');
    expect(countSummary(7, 7)).toBe('Cuadra: hay 7, como se esperaba.');
  });
});

describe('validatePurchase', () => {
  const box = {
    ...emptyPurchase(true),
    count: '1',
    unitsPerPack: '24',
    price: '300',
    categoryId: 'c',
  };

  it('builds a pack purchase; the server computes the total', () => {
    expect(validatePurchase(box).body).toEqual({
      type: 'purchase',
      packs: 1,
      unitsPerPack: 24,
      packPrice: '300.00',
      categoryId: 'c',
      paidFromDrawer: true,
    });
  });

  it('treats a unit purchase as packs of one', () => {
    const body = validatePurchase({ ...box, mode: 'unit', count: '6', price: '12.5' }).body;
    expect(body).toMatchObject({ packs: 6, unitsPerPack: 1, packPrice: '12.50' });
  });

  it('asks for what is missing and keeps supplier and note only when written', () => {
    expect(validatePurchase(emptyPurchase(false)).errors).toEqual({
      unitsPerPack: 'Cuántas trae: 12, 24…',
      price: 'Escribe lo que costó, como 300 o 12.50.',
      categoryId: 'Elige en qué gasto entra.',
    });
    const body = validatePurchase({ ...box, supplier: ' Distribuidora ', note: ' ' }).body;
    expect(body?.supplier).toBe('Distribuidora');
    expect(body).not.toHaveProperty('note');
  });

  it('refuses more than 10 000 units in one purchase', () => {
    expect(validatePurchase({ ...box, count: '500', unitsPerPack: '24' }).errors.count).toBe(
      'Máximo 10 000 unidades por compra.',
    );
  });
});

describe('purchasePreview', () => {
  it('shows units, total and price per unit before the expense is chosen', () => {
    const draft = { ...emptyPurchase(true), count: '2', unitsPerPack: '24', price: '300' };
    expect(purchasePreview(draft)).toEqual({ units: 48, total: '600.00', perUnit: '12.50' });
  });

  it('waits until amount and price make sense', () => {
    expect(purchasePreview({ ...emptyPurchase(true), unitsPerPack: '24' })).toBeNull();
  });
});

describe('costToMoney', () => {
  it('rounds a four-decimal unit cost to cents', () => {
    expect(costToMoney('14.2857')).toBe('14.29');
    expect(costToMoney('12.5000')).toBe('12.50');
    expect(costToMoney('0.0049')).toBe('0.00');
  });
});
