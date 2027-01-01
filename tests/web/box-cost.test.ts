import { describe, expect, it } from 'vitest';
import { splitBoxCost } from '../../src/domain/box-cost';

describe('reparto del costo de una caja', () => {
  it('por valor de venta: 2 labiales de Q100 y 1 base de Q200 en una caja de Q200', () => {
    const r = splitBoxCost(20000, [
      { quantity: 2, priceCents: 10000, knownUnitCostCents: null },
      { quantity: 1, priceCents: 20000, knownUnitCostCents: null },
    ]);
    expect(r).toEqual({ ok: true, lineCostCents: [10000, 10000] });
  });

  it('el costo conocido se respeta y el resto se reparte; siempre suma el total al centavo', () => {
    const r = splitBoxCost(10000, [
      { quantity: 3, priceCents: 5500, knownUnitCostCents: null },
      { quantity: 1, priceCents: 8500, knownUnitCostCents: 2000 },
      { quantity: 7, priceCents: 1300, knownUnitCostCents: null },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.lineCostCents[1]).toBe(2000);
      expect(r.lineCostCents.reduce((a, b) => a + b, 0)).toBe(10000);
    }
  });

  it('sin precios de venta reparte por cantidad', () => {
    expect(
      splitBoxCost(900, [
        { quantity: 1, priceCents: 0, knownUnitCostCents: null },
        { quantity: 2, priceCents: 0, knownUnitCostCents: null },
      ]),
    ).toEqual({ ok: true, lineCostCents: [300, 600] });
  });

  it('avisa si lo conocido pasa del total o no lo completa', () => {
    expect(splitBoxCost(1000, [{ quantity: 2, priceCents: 0, knownUnitCostCents: 600 }])).toEqual({
      ok: false,
      reason: 'known_exceeds_total',
    });
    expect(splitBoxCost(1000, [{ quantity: 1, priceCents: 0, knownUnitCostCents: 600 }])).toEqual({
      ok: false,
      reason: 'known_not_total',
    });
  });
});
