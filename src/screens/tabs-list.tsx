import type { TabView } from '@/contract';
import { Button, MenuHeading, TabRow, ThumbBar, ThumbButton, formatMoney } from '@/ui';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAction } from '../api/use-action';
import { useResource } from '../api/use-resource';
import { useAuth } from '../auth/auth-provider';
import { useBusiness, useSession } from '../boot/contexts';
import { can } from '../layout/nav';
import { tabStanding } from './tab-standing';
import { useNow } from './use-now';
import { useOnChange } from '../realtime/realtime';

function openedFor(openedAt: string, timeZone: string, now: number): string {
  const opened = new Date(openedAt);
  const minutes = Math.max(0, Math.floor((now - opened.getTime()) / 60_000));
  const time = new Intl.DateTimeFormat('es-GT', { timeZone, timeStyle: 'short' }).format(opened);
  const span =
    minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `Abierta a las ${time}, hace ${span}`;
}

/**
 * Solo lectura: cuentas abiertas. `Tab` aun no tiene nombre ni mesa (llegan con `orders`):
 * la etiqueta es "Cuenta #n" por orden de apertura (plan 04 §5, provisional).
 */
export function TabsList() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const { data, error, loading, reload } = useResource('tabs:open', (signal) =>
    api.get<TabView[]>('/api/core/tabs?status=open', { signal }),
  );
  useOnChange(['tabs', 'tables'], reload);
  const tabs = useMemo(
    () => [...(data ?? [])].sort((a, b) => a.openedAt.localeCompare(b.openedAt)),
    [data],
  );
  const now = useNow();
  const session = useSession();
  const navigate = useNavigate();
  const openTab = useAction(async () => {
    const tab = await api.post<TabView>('/api/core/tabs');
    navigate(`/tabs/${tab.id}/agregar`, { state: { label: `Cuenta #${tabs.length + 1}` } });
  });

  return (
    <section
      aria-labelledby="tabs-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <MenuHeading
        id="tabs-title"
        title="Cuentas abiertas"
        note={data ? `${tabs.length} ${tabs.length === 1 ? 'abierta' : 'abiertas'}` : 'Esta noche'}
      />

      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3 bg-danger-wash p-4">
          <p className="font-bold text-danger">No se pudieron cargar las cuentas.</p>
          <Button variant="secondary" onClick={reload}>
            Reintentar
          </Button>
        </div>
      ) : loading && !data ? (
        <p aria-busy="true" className="text-ink-soft">
          Cargando cuentas…
        </p>
      ) : tabs.length === 0 ? (
        <p className="py-8 text-center font-display text-xl italic text-ink-soft">
          No hay cuentas abiertas.
        </p>
      ) : (
        <ul className="divide-y divide-sand border-b border-sand">
          {tabs.map((tab, index) => {
            const standing = tabStanding(tab, business.currency);
            const label = tab.label ?? `Cuenta #${index + 1}`;
            return (
              <li key={tab.id}>
                <Link
                  to={`/tabs/${tab.id}`}
                  state={{ label }}
                  className="block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <TabRow
                    label={label}
                    openedFor={openedFor(tab.openedAt, business.timezone, now)}
                    total={formatMoney(tab.total, business.currency)}
                    status={standing.status}
                    statusLabel={standing.label}
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {openTab.error && (
        <p role="alert" className="font-bold text-danger">
          {openTab.error}
        </p>
      )}
      {can(session, 'core.tabs.open') && (
        <ThumbBar>
          <ThumbButton strong onClick={() => void openTab.run()} disabled={openTab.pending}>
            {openTab.pending ? 'Abriendo…' : 'Abrir cuenta'}
          </ThumbButton>
        </ThumbBar>
      )}
    </section>
  );
}
