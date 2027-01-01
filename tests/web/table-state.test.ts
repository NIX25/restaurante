import type { TabView } from '@/contract';
import type { TableView } from '@/contract/orders';
import { describe, expect, it } from 'vitest';
import { tableBadge, zonesOf } from '../../src/modules/orders/table-state';

const tab = (total: string, paid: string, pending: string, balance: string) =>
  ({ total, paid, pending, balance }) as TabView;
const table = (label: string, zone: string, t: TabView | null = null) =>
  ({ id: label, number: 1, label, zone, sort: 0, tab: t }) as TableView;

describe('tableBadge', () => {
  it.each([
    [null, 'free', 'Libre'],
    [tab('0.00', '0.00', '0.00', '0.00'), 'open', 'Recién abierta'],
    [tab('119.00', '0.00', '0.00', '119.00'), 'open', 'Ocupada'],
    [tab('85.00', '50.00', '0.00', '35.00'), 'partial', 'Pago parcial'],
    [tab('85.00', '85.00', '40.00', '0.00'), 'to_confirm', 'Falta confirmar'],
    [tab('85.00', '85.00', '0.00', '0.00'), 'paid', 'Pagada'],
    [tab('35.00', '40.00', '0.00', '-5.00'), 'paid', 'Pagada'],
  ])('%o -> %s', (t, state, label) => {
    expect(tableBadge({ tab: t })).toEqual({ state, label });
  });
});

describe('zonesOf', () => {
  it('keeps the server order of zones and counts free tables', () => {
    const zones = zonesOf([
      table('Mesa 1', 'Adentro'),
      table('Mesa 2', 'Adentro', tab('10.00', '0.00', '0.00', '10.00')),
      table('Mesa 7', 'Afuera'),
      table('Billar 1', 'Billar'),
    ]);
    expect(zones.map((z) => [z.name, z.tables.length, z.free])).toEqual([
      ['Adentro', 2, 1],
      ['Afuera', 1, 1],
      ['Billar', 1, 1],
    ]);
  });
});
