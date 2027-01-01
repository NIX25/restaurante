import type { PrepItemView } from '@/contract/prep';

/** A partir de cuántos minutos esperando una comanda se marca como atrasada. */
export const LATE_MINUTES = 15;

export interface Ticket {
  tabId: string;
  label: string;
  /** El pedido más viejo de la comanda manda la espera. */
  waitingMinutes: number;
  late: boolean;
  items: PrepItemView[];
}

/** Comandas por cuenta, la que más espera primero (plan 08). */
export function tickets(items: readonly PrepItemView[], now: number): Ticket[] {
  const byTab = new Map<string, PrepItemView[]>();
  for (const item of items) byTab.set(item.tabId, [...(byTab.get(item.tabId) ?? []), item]);
  return [...byTab.values()]
    .map((list) => {
      const oldest = Math.min(...list.map((i) => new Date(i.createdAt).getTime()));
      const waitingMinutes = Math.max(0, Math.floor((now - oldest) / 60_000));
      const first = list[0] as PrepItemView;
      return {
        tabId: first.tabId,
        label: first.tabLabel ?? 'Cuenta sin mesa',
        waitingMinutes,
        late: waitingMinutes >= LATE_MINUTES,
        items: list,
      };
    })
    .sort((a, b) => b.waitingMinutes - a.waitingMinutes);
}
