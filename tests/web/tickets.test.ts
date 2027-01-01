import type { PrepItemView } from '@/contract/prep';
import { describe, expect, it } from 'vitest';
import { tickets } from '../../src/modules/prep/tickets';

const item = (id: string, tabId: string, label: string | null, createdAt: string) =>
  ({ id, tabId, tabLabel: label, createdAt, productName: id, quantity: 1 }) as PrepItemView;
const now = new Date('2026-11-28T21:00:00.000Z').getTime();

describe('tickets', () => {
  it('groups by tab, the longest waiting first, and marks late from 15 minutes', () => {
    const list = tickets(
      [
        item('a', 't1', 'Mesa 5', '2026-11-28T20:55:00.000Z'),
        item('b', 't2', null, '2026-11-28T20:44:00.000Z'),
        item('c', 't1', 'Mesa 5', '2026-11-28T20:50:00.000Z'),
      ],
      now,
    );
    expect(list.map((t) => [t.label, t.waitingMinutes, t.late, t.items.length])).toEqual([
      ['Cuenta sin mesa', 16, true, 1],
      ['Mesa 5', 10, false, 2],
    ]);
  });
});
