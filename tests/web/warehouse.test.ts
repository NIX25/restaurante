import { describe, expect, it } from 'vitest';
import { searchItems, similarItems } from '../../src/screens/admin/stock/warehouse';

const items = ['Limón', 'Tomate', 'Pan de hamburguesa', 'Carne molida', 'Ron'].map((name) => ({
  name,
}));
const names = (found: { name: string }[]) => found.map((i) => i.name);

describe('searchItems', () => {
  it('ignores accents and case; an empty search keeps everything', () => {
    expect(names(searchItems(items, ' LIMON'))).toEqual(['Limón']);
    expect(searchItems(items, '')).toHaveLength(items.length);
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
