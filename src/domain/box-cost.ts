import { allocateProportionally } from './allocation';

// Reparto del costo de una caja mixta (docs/plan-cosmeticos.md, fase 2). Igual que la base
// (0013_box_purchase.sql): las líneas con costo conocido se quedan con el suyo; el resto del precio
// de la caja se reparte entre las demás según su valor de venta (precio × cantidad), al centavo.
// Si ninguna tiene precio de venta, se reparte por cantidad.

export interface BoxLineInput {
  quantity: number;
  /** Precio de venta por unidad, en centavos. */
  priceCents: number;
  /** Costo por unidad que ella sabe, en centavos; null = que lo reparta la caja. */
  knownUnitCostCents: number | null;
}

export type BoxCostResult =
  | { ok: true; lineCostCents: number[] }
  | { ok: false; reason: 'known_exceeds_total' | 'known_not_total' };

export function splitBoxCost(totalCents: number, lines: readonly BoxLineInput[]): BoxCostResult {
  const known = lines.map((l) =>
    l.knownUnitCostCents === null ? null : l.knownUnitCostCents * l.quantity,
  );
  const knownSum = known.reduce<number>((sum, k) => sum + (k ?? 0), 0);
  const rest = totalCents - knownSum;
  if (rest < 0) return { ok: false, reason: 'known_exceeds_total' };
  const open = lines.map((l, i) => (known[i] === null ? i : -1)).filter((i) => i >= 0);
  // Todas con costo conocido: deben sumar exactamente lo que costó la caja.
  if (open.length === 0 && rest !== 0) return { ok: false, reason: 'known_not_total' };
  const bySale = open.map((i) => (lines[i]?.priceCents ?? 0) * (lines[i]?.quantity ?? 0));
  const weights = bySale.some((w) => w > 0) ? bySale : open.map((i) => lines[i]?.quantity ?? 0);
  const shares = allocateProportionally(rest, weights);
  const lineCostCents = lines.map((_, i) => known[i] ?? shares[open.indexOf(i)] ?? 0);
  return { ok: true, lineCostCents };
}
