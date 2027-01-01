import type { TabView } from '@/contract';
import { formatCents, toCents } from '@/domain/money';
import { formatMoney, type ChipStatus } from '@/ui';

export interface TabStanding {
  status: ChipStatus;
  label: string;
}

/**
 * Estado de una cuenta a partir de los montos del servidor (centavos enteros, nunca float).
 * Pendiente = cobrado por un mesero o transferencia que la caja aún no confirma (decisions/0022).
 */
export function tabStanding(
  tab: Pick<TabView, 'total' | 'paid' | 'pending' | 'balance'>,
  currency: string,
): TabStanding {
  const money = (cents: number) => formatMoney(formatCents(cents), currency);
  const total = toCents(tab.total);
  const paid = toCents(tab.paid);
  const pending = toCents(tab.pending);
  const balance = toCents(tab.balance);
  if (total === 0 && paid === 0) return { status: 'pending', label: 'Sin pedidos' };
  if (balance < 0) return { status: 'pending', label: `Saldo a favor ${money(-balance)}` };
  if (balance === 0) {
    return pending > 0
      ? { status: 'pending', label: `Pagada, falta confirmar ${money(pending)} en caja` }
      : { status: 'paid', label: 'Pagada' };
  }
  if (paid > 0) return { status: 'pending', label: `Pago parcial: faltan ${money(balance)}` };
  return { status: 'pending', label: `Por cobrar ${money(balance)}` };
}
