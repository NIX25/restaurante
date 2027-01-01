import type { ProductSalesRow } from '@/contract';
import { describe, expect, it } from 'vitest';
import { rankingOf } from '../../src/screens/admin/ranking';

const row = (name: string, quantity: number): ProductSalesRow => ({
  productId: name,
  name,
  category: 'drinks',
  isCombo: false,
  quantity,
  amount: '0.00',
});

describe('rankingOf', () => {
  it('shows the five best sellers and the five that sell least, least first', () => {
    const rows = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'].map((n, i) =>
      row(n, 11 - i),
    );
    const { top, bottom } = rankingOf(rows);
    expect(top.map((r) => r.name)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(bottom.map((r) => r.name)).toEqual(['k', 'j', 'i', 'h', 'g']);
  });

  it('never repeats a product and leaves unsold ones out of the best sellers', () => {
    const { top, bottom } = rankingOf([row('a', 3), row('b', 1), row('c', 0)]);
    expect(top.map((r) => r.name)).toEqual(['a', 'b']);
    expect(bottom.map((r) => r.name)).toEqual(['c']);
  });

  it('is empty with nothing on the menu', () => {
    expect(rankingOf([])).toEqual({ top: [], bottom: [] });
  });
});
