import type { ModuleId } from '@/contract';
import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useSession } from '../boot/contexts';
import { ModuleInactive } from '../boot/screens';
import { can, canCharge } from '../layout/nav';

/**
 * Lo que el rol no ve vuelve al inicio: pasa al cambiar de perfil con la URL del anterior. La pestaña
 * ya no está en su barra y el backend igual responde 403.
 */
function ToHome() {
  return <Navigate to="/" replace />;
}

/** Un módulo inactivo se oculta y, si se entra por URL, se avisa (regla 5). */
export function RequireModule({ module, children }: { module: ModuleId; children: ReactNode }) {
  return useSession().modules.includes(module) ? children : <ModuleInactive />;
}

/** Cobrar: la caja, o el mesero si el negocio activó `waiters_collect`. */
export function RequireCharge({ children }: { children: ReactNode }) {
  return canCharge(useSession()) ? children : <ToHome />;
}

/** La UI oculta lo que el rol no puede ver; el backend igual responde 403. */
export function RequirePermission({
  permission,
  children,
}: {
  /** Varias = basta con una. */
  permission: string | readonly string[];
  children: ReactNode;
}) {
  const session = useSession();
  const any = typeof permission === 'string' ? [permission] : permission;
  return any.some((p) => can(session, p)) ? children : <ToHome />;
}
