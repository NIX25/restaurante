import { describe, expect, it } from 'vitest';
import { can, canCharge, navEntries } from '../../src/layout/nav';

const menu = [{ moduleId: 'timer' as const, label: 'Billar', path: '/timer' }];

describe('navEntries', () => {
  it('puts active modules first (Mesas is the waiter home), then Cuentas with core.tabs.read', () => {
    expect(navEntries({ permissions: ['core.tabs.read'], menu })).toEqual([
      { href: '/timer', label: 'Billar' },
      { href: '/tabs', label: 'Cuentas' },
    ]);
    expect(navEntries({ permissions: ['core.catalog.read'], menu })).toEqual([
      { href: '/timer', label: 'Billar' },
    ]);
  });

  it('adds Caja for whoever manages the drawer (cashier)', () => {
    expect(navEntries({ permissions: ['core.tabs.read', 'core.cash.manage'], menu: [] })).toEqual([
      { href: '/tabs', label: 'Cuentas' },
      { href: '/caja', label: 'Caja' },
    ]);
  });

  it('shows Bodega only to who can request but has no access to Existencias', () => {
    const warehouse = { href: '/negocio/existencias/bodega', label: 'Bodega' };
    expect(navEntries({ permissions: ['stock.request'], menu: [] })).toEqual([warehouse]);
    expect(navEntries({ permissions: ['stock.request', 'stock.read'], menu: [] })).toEqual([]);
    expect(navEntries({ permissions: [], menu: [] })).toEqual([]);
  });

  it('caps the navigation at five entries', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...menu[0]!, path: `/m${i}` }));
    expect(navEntries({ permissions: ['core.tabs.read'], menu: many })).toHaveLength(5);
  });
});

describe('can', () => {
  it('can() matches exact permission keys only', () => {
    expect(can({ permissions: ['core.tabs.read'] }, 'core.tabs')).toBe(false);
  });
});

describe('canCharge', () => {
  const core = (waiters_collect: boolean) => ({
    core: { card_surcharge: 0.05, item_edit_window_minutes: 5, waiters_collect },
  });
  it('lets the desk charge always and a waiter only when the business turned it on', () => {
    expect(canCharge({ permissions: ['core.payments.manage'], settings: core(false) })).toBe(true);
    expect(canCharge({ permissions: ['core.payments.collect'], settings: core(true) })).toBe(true);
    expect(canCharge({ permissions: ['core.payments.collect'], settings: core(false) })).toBe(
      false,
    );
    expect(canCharge({ permissions: [], settings: core(true) })).toBe(false);
  });
});
