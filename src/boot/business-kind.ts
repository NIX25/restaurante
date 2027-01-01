import type { SessionView } from '@/contract';
import { useSession } from './contexts';

/**
 * Una tienda (módulo Pedidos) vende por pedidos, no por cuentas de mesa: sin menú, combos, caja del
 * día, merma ni cierre de semana. Las pantallas comunes usan esto para sus textos y lo que muestran;
 * el restaurante queda exactamente como estaba.
 */
export function isShop(session: Pick<SessionView, 'modules'>): boolean {
  return session.modules.includes('counter');
}

export function useIsShop(): boolean {
  return isShop(useSession());
}
