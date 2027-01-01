import { Button } from '@/ui';
import type { ReactNode } from 'react';

interface StateScreenProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** Logo o nombre del negocio, si ya se conoce. */
  brand?: ReactNode;
}

/** Marco comun de las pantallas de arranque: mismo alto y filetes que la app, sin saltos. */
export function StateScreen({ title, children, action, brand }: StateScreenProps) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-10">
      {brand && (
        <div className="flex flex-col items-center gap-3">
          <hr className="w-full border-ink" />
          {brand}
          <hr className="w-full border-ink" />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl leading-tight">{title}</h1>
        {children && <div className="text-ink-soft">{children}</div>}
      </div>
      {action}
    </main>
  );
}

export function Loading({ brand }: { brand?: ReactNode }) {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-4 px-6"
    >
      {brand ?? <span className="font-display text-2xl italic text-ink-soft">Cargando…</span>}
      <span className="sr-only">Cargando</span>
    </main>
  );
}

export function Unavailable({ onRetry, brand }: { onRetry: () => void; brand?: ReactNode }) {
  return (
    <StateScreen
      title="No hay conexión con el servidor"
      brand={brand}
      action={<Button onClick={onRetry}>Reintentar</Button>}
    >
      Puede ser la red o el servidor. Lo que ya estaba guardado no se pierde.
    </StateScreen>
  );
}

/** Cuenta sin puesto activo en este negocio (la desactivaron o cambió de negocio). */
export function NoRole({ brand, onSignOut }: { brand?: ReactNode; onSignOut: () => void }) {
  return (
    <StateScreen
      title="Tu usuario aún no tiene puesto aquí"
      brand={brand}
      action={
        <Button variant="secondary" onClick={onSignOut}>
          Salir
        </Button>
      }
    >
      Pide a quien administra el negocio que revise tu puesto o te dé un código nuevo.
    </StateScreen>
  );
}

export function ModuleInactive() {
  return (
    <StateScreen title="Esta sección no está activa">
      El negocio no tiene activo este módulo.
    </StateScreen>
  );
}

export function NotFound() {
  return <StateScreen title="Aquí no hay nada">Esta página no existe.</StateScreen>;
}

export function NoScreensYet() {
  return (
    <StateScreen title="Aún no hay pantallas para tu rol">
      Tu puesto todavía no tiene pestañas. Pide al dueño que revise tus permisos.
    </StateScreen>
  );
}

export function ScreenCrashed() {
  return (
    <StateScreen
      title="Algo salió mal en esta pantalla"
      action={<Button onClick={() => window.location.reload()}>Recargar</Button>}
    >
      Recarga la página. Si vuelve a pasar, avisa al dueño.
    </StateScreen>
  );
}
