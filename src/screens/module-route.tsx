import { MODULE_IDS, type ModuleId } from '@/contract';
import { useLocation } from 'react-router';
import { useSession } from '../boot/contexts';
import { ModuleInactive, NotFound } from '../boot/screens';

function moduleOf(pathname: string): ModuleId | null {
  const segment = pathname.split('/')[1] ?? '';
  return (MODULE_IDS as readonly string[]).includes(segment) ? (segment as ModuleId) : null;
}

/**
 * Rutas que no son del nucleo. Un modulo inactivo se oculta y, si se entra por URL, se avisa
 * (regla 5; el backend ademas responde 403). Las pantallas de cada modulo llegan con su tarea.
 */
export function ModuleRoute() {
  const session = useSession();
  const moduleId = moduleOf(useLocation().pathname);
  if (moduleId && !session.modules.includes(moduleId)) return <ModuleInactive />;
  return <NotFound />;
}
