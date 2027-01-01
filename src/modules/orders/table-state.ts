import { toCents } from '@/domain/money';
import type { TableView } from '@/contract/orders';

export type TableState = 'free' | 'open' | 'partial' | 'to_confirm' | 'paid';

export interface TableBadge {
  state: TableState;
  /** Texto corto del cuadro; nunca solo color. */
  label: string;
}

/**
 * Estado del cuadro de una mesa (plan 06). Por confirmar gana a pagada: la caja aún no recibe
 * lo que cobró el mesero (decisions/0022).
 */
export function tableBadge(table: Pick<TableView, 'tab'>): TableBadge {
  const tab = table.tab;
  if (!tab) return { state: 'free', label: 'Libre' };
  const paid = toCents(tab.paid);
  const pending = toCents(tab.pending);
  const balance = toCents(tab.balance);
  if (balance <= 0 && paid > 0) {
    return pending > 0
      ? { state: 'to_confirm', label: 'Falta confirmar' }
      : { state: 'paid', label: 'Pagada' };
  }
  if (paid > 0) return { state: 'partial', label: 'Pago parcial' };
  return { state: 'open', label: toCents(tab.total) === 0 ? 'Recién abierta' : 'Ocupada' };
}

export interface Zone {
  name: string;
  tables: TableView[];
  free: number;
}

/** Zonas en el orden del local; dentro de cada una, el orden que da el servidor. */
export function zonesOf(tables: readonly TableView[]): Zone[] {
  const zones = new Map<string, TableView[]>();
  for (const table of tables) zones.set(table.zone, [...(zones.get(table.zone) ?? []), table]);
  return [...zones].map(([name, list]) => ({
    name,
    tables: list,
    free: list.filter((t) => t.tab === null).length,
  }));
}
