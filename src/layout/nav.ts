import type { SessionView } from '@/contract';
import { coreSettings } from '../boot/core-settings';

export interface NavEntry {
  href: string;
  label: string;
}

export const TABS_PERMISSION = 'core.tabs.read';
export const CASH_PERMISSION = 'core.cash.manage';
/** Administrar el catálogo marca al dueño (y a quien él le dé ese poder en el futuro). */
export const OWNER_PERMISSION = 'core.catalog.manage';

export const WAREHOUSE_PATH = '/negocio/existencias/bodega';
export const REQUEST_PERMISSION = 'stock.request';

export function can(session: Pick<SessionView, 'permissions'>, permission: string): boolean {
  return session.permissions.includes(permission);
}

/**
 * Entradas visibles para la sesión: Cuentas con `core.tabs.read` (cocina y barra no la tienen), Caja con
 * `core.cash.manage` y las del menú de la sesión (el servidor ya filtra módulos activos). Máximo 5.
 * Bodega solo para quien no entra a Existencias (cocina, barra, meseros): dueño y caja la abren desde ahí.
 */
export function navEntries(
  session: Pick<SessionView, 'permissions' | 'menu'> & { modules?: readonly string[] },
): NavEntry[] {
  // Una tienda (módulo Pedidos) no trabaja con cuentas de mesa ni jornada de caja.
  const shop = session.modules?.includes('counter') ?? false;
  // Los módulos activos van primero: son la actividad principal del negocio (orders: Mesas).
  const warehouseOnly = can(session, REQUEST_PERMISSION) && !can(session, 'stock.read');
  return [
    ...session.menu.map((m) => ({ href: m.path, label: m.label })),
    ...(!shop && can(session, TABS_PERMISSION) ? [{ href: '/tabs', label: 'Cuentas' }] : []),
    ...(!shop && can(session, CASH_PERMISSION) ? [{ href: '/caja', label: 'Caja' }] : []),
    ...(warehouseOnly ? [{ href: WAREHOUSE_PATH, label: 'Bodega' }] : []),
    ...(can(session, OWNER_PERMISSION) ? [{ href: '/negocio', label: 'Negocio' }] : []),
  ].slice(0, 5);
}

/** La caja siempre; el mesero solo si el negocio activó `waiters_collect`. */
export function canCharge(session: Pick<SessionView, 'permissions' | 'settings'>): boolean {
  return (
    can(session, 'core.payments.manage') ||
    (can(session, 'core.payments.collect') && coreSettings(session).waitersCollect)
  );
}
