import type { ProductSalesRow } from '@/contract';

const SHOWN = 5;

/**
 * Los 5 más vendidos (con al menos una venta) y los 5 que menos, sin repetir: si hay pocos
 * productos, "lo que menos se vende" solo muestra los que no entraron arriba. Llega ordenado de
 * más a menos.
 */
export function rankingOf(rows: readonly ProductSalesRow[]): {
  top: ProductSalesRow[];
  bottom: ProductSalesRow[];
} {
  const top = rows.filter((r) => r.quantity > 0).slice(0, SHOWN);
  const shown = new Set(top.map((r) => r.productId));
  const bottom = rows
    .filter((r) => !shown.has(r.productId))
    .slice(-SHOWN)
    .reverse();
  return { top, bottom };
}
