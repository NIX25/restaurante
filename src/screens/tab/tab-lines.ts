import type { ItemView } from '@/contract';

export interface TabLine {
  item: ItemView;
  /** Hijos de combo (precio cero), en el orden en que se crearon. */
  children: ItemView[];
}

/**
 * Pedidos de la cuenta en orden de llegada, con los hijos de cada combo debajo del combo. La API
 * los manda anidados (`item.children`), en el orden en que se crearon.
 */
export function tabLines(items: readonly ItemView[]): TabLine[] {
  return [...items]
    .filter((item) => item.parentItemId === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((item) => ({ item, children: item.children }));
}

export const isVoided = (item: ItemView) => item.void !== null;

/** Minutos que quedan para que el mesero cambie o anule; la verdad es el 403 de la API. */
export function editMinutesLeft(item: ItemView, windowMinutes: number, now: number): number {
  const elapsed = (now - new Date(item.createdAt).getTime()) / 60_000;
  return Math.max(0, Math.ceil(windowMinutes - elapsed));
}

/**
 * "Incluye 1 × Alitas, 2 × Gallo, 3 × Cabro". Sin las partes que salieron por un cambio de mezcla;
 * un combo anulado muestra todo lo que traía.
 */
export function comboParts(line: TabLine): string | null {
  const shown = isVoided(line.item) ? line.children : line.children.filter((c) => !isVoided(c));
  if (shown.length === 0) return null;
  return `Incluye ${shown.map((c) => `${c.quantity} × ${c.productName}`).join(', ')}`;
}
