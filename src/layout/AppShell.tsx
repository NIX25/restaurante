import type { ReactNode } from 'react';
import { BottomNav, type NavItem, type NavLinkProps } from '@/ui';
import { Link, Outlet, useLocation } from 'react-router';
import { BusinessBrand } from '../boot/BootGate';
import { useAuth } from '../auth/auth-provider';
import { useSession } from '../boot/contexts';
import { activeWebModules } from '../modules/registry';
import { RealtimeProvider } from '../realtime/realtime';
import { navEntries } from './nav';

function RouterLink({ href, ...props }: NavLinkProps) {
  return <Link to={href} {...props} />;
}

function useNavItems(): NavItem[] {
  const session = useSession();
  const { pathname } = useLocation();
  return navEntries(session).map((e) => ({ ...e, active: pathname.startsWith(e.href) }));
}

/** Datos de los módulos activos (timer: tablero del billar) para todas las pantallas. */
function ModuleProviders({ children }: { children: ReactNode }) {
  const session = useSession();
  return (
    <RealtimeProvider>
      {activeWebModules(session.modules).reduceRight<ReactNode>(
        (inner, m) => (m.Provider ? <m.Provider key={m.id}>{inner}</m.Provider> : inner),
        children,
      )}
    </RealtimeProvider>
  );
}

/** Salir: borra el token; SessionGate lleva al login (dev) o pide iniciar sesión (prod). */
function SignOut() {
  const { auth } = useAuth();
  return (
    <button
      type="button"
      onClick={() => void auth.signOut()}
      className="min-h-11 px-2 font-bold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-accent"
    >
      Salir
    </button>
  );
}

/**
 * Movil: encabezado + contenido + barra inferior. Desde 768 px: las pestañas van en el encabezado fijo
 * (caja, cocina, dueño), así cambiar de pantalla nunca pide desplazarse; solo se desplaza el contenido.
 */
export function AppShell() {
  const session = useSession();
  const items = useNavItems();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-6 border-b border-bark bg-paper px-4 py-2 md:py-0 md:pl-10 md:pr-6">
        <BusinessBrand className="h-12 shrink-0 md:my-2 md:h-14" />
        <div className="hidden min-w-0 flex-1 self-stretch md:flex">
          <BottomNav items={items} link={RouterLink} layout="top" />
        </div>
        <span className="flex shrink-0 items-center gap-1 text-sm text-ink-soft">
          {session.staff.name}
          <SignOut />
        </span>
      </header>

      <main className="flex flex-1 flex-col px-4 pb-24 pt-4 md:px-10 md:pb-10 md:pt-8">
        <ModuleProviders>
          <Outlet />
        </ModuleProviders>
      </main>

      <div className="fixed inset-x-0 bottom-0 pb-[env(safe-area-inset-bottom)] md:hidden">
        <BottomNav items={items} link={RouterLink} />
      </div>
    </div>
  );
}
