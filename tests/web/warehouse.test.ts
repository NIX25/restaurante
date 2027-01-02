import { describe, expect, it } from 'vitest';
import { closestItems, similarItems } from '../../src/screens/admin/stock/warehouse';

const items = ['Limón', 'Tomate', 'Pan de hamburguesa', 'Carne molida', 'Ron'].map((name) => ({
  name,
}));
const names = (found: { name: string }[]) => found.map((i) => i.name);

describe('closestItems', () => {
  const found = (query: string) => names(closestItems(items, query));

  it('ignores accents, case and plurals, and matches while typing', () => {
    expect(found(' LIMON')).toEqual(['Limón']);
    expect(found('limones')).toEqual(['Limón']);
    expect(found('tom')).toEqual(['Tomate']);
    expect(found('hambur')).toEqual(['Pan de hamburguesa']);
  });

  it('forgives typos in long words, never in short ones', () => {
    expect(found('tomste')).toEqual(['Tomate']);
    expect(found('hanburgesa')).toEqual(['Pan de hamburguesa']);
    expect(found('rum')).toEqual([]);
    expect(found('servilletas')).toEqual([]);
  });

  it('puts the closest first and limits the list', () => {
    const breads = ['Empanada', 'Pan de hot dog', 'Pan', 'Panela'].map((name) => ({ name }));
    expect(names(closestItems(breads, 'pan'))).toEqual([
      'Pan',
      'Pan de hot dog',
      'Panela',
      'Empanada',
    ]);
    expect(closestItems(breads, 'pan', 2)).toHaveLength(2);
  });
});

describe('similarItems', () => {
  it('finds the same item written another way', () => {
    expect(names(similarItems(items, 'limones'))).toEqual(['Limón']);
    expect(names(similarItems(items, 'tomates'))).toEqual(['Tomate']);
    expect(names(similarItems(items, 'Carne'))).toEqual(['Carne molida']);
    expect(names(similarItems(items, 'pan'))).toEqual(['Pan de hamburguesa']);
  });

  it('does not warn about unrelated names or an empty one', () => {
    expect(similarItems(items, 'Servilletas')).toEqual([]);
    expect(similarItems(items, 'Jamón')).toEqual([]);
    expect(similarItems(items, '')).toEqual([]);
  });
});
