import type { ClosureLineView, StockItemView } from '@/contract/stock';
import { describe, expect, it } from 'vitest';
import { lineText } from '../../src/screens/admin/stock/closure-summary';
import { amountText, eachText, itemPath } from '../../src/screens/admin/stock/stock-form';
import { closeWeekBody, weekCloseDay } from '../../src/screens/admin/stock/week';

const item = (over: Partial<StockItemView>): StockItemView => ({
  kind: 'supply',
  id: 'bacon',
  name: 'Bacon',
  category: null,
  unit: 'tira',
  price: null,
  quantity: 38,
  minQuantity: 20,
  averageCost: null,
  unitMargin: null,
  lastCountAt: null,
  ...over,
});

describe('stock texts', () => {
  it('speaks in the unit of each item', () => {
    expect(amountText(24, 'unidad')).toBe('24');
    expect(amountText(40, 'tira')).toBe('40 tiras');
    expect(eachText('unidad')).toBe('cada una');
    expect(eachText('onza')).toBe('cada onza');
  });

  it('points to products or supplies in the API', () => {
    expect(itemPath({ kind: 'product', id: 'g' })).toBe('/api/stock/products/g');
    expect(itemPath({ kind: 'supply', id: 'b' })).toBe('/api/stock/supplies/b');
  });
});

describe('week close', () => {
  const items = [item({}), item({ kind: 'product', id: 'gallo', name: 'Gallo', unit: 'unidad' })];

  it('sends only what was counted', () => {
    expect(closeWeekBody(items, { 'supply:bacon': ' 12 ', 'product:gallo': '' }, '')).toEqual({
      counts: [{ kind: 'supply', id: 'bacon', counted: 12 }],
    });
    expect(closeWeekBody(items, { 'product:gallo': '0' }, ' Domingo ')).toEqual({
      counts: [{ kind: 'product', id: 'gallo', counted: 0 }],
      note: 'Domingo',
    });
  });

  it('refuses nothing counted or a count that is not a whole number', () => {
    expect(closeWeekBody(items, {}, '')).toBeNull();
    expect(closeWeekBody(items, { 'supply:bacon': '1.5' }, '')).toBeNull();
  });

  it('names the closing day from the module setting, Sunday by default', () => {
    expect(weekCloseDay({ settings: {} })).toBe('domingo');
    expect(weekCloseDay({ settings: { stock: { week_closes_on: 6 } } })).toBe('sábado');
  });
});

describe('closure lines', () => {
  const line = (over: Partial<ClosureLineView>): ClosureLineView => ({
    kind: 'supply',
    id: 'b',
    name: 'Bacon',
    unit: 'tira',
    expected: 38,
    counted: 12,
    used: 26,
    difference: 0,
    cost: '52.00',
    ...over,
  });

  it('says what was used of a supply and what was missing of a product', () => {
    expect(lineText(line({}))).toBe('Se usaron 26 tiras');
    expect(lineText(line({ used: 1, unit: 'onza' }))).toBe('Se usó 1 onza');
    expect(lineText(line({ used: 0 }))).toBe('No se usó nada');
    expect(lineText(line({ kind: 'product', unit: 'unidad', difference: -1 }))).toBe('Faltó 1');
    expect(lineText(line({ kind: 'product', unit: 'unidad', difference: 2 }))).toBe('Sobraron 2');
    expect(lineText(line({ kind: 'product', unit: 'unidad', difference: 0 }))).toBe('Cuadró');
  });
});
