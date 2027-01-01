import type { TabView } from '@/contract';
import type { TableView } from '@/contract/orders';
import { Button, MenuHeading, ThumbBar, ThumbButton, formatMoney } from '@/ui';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { can } from '../../layout/nav';
import { activeWebModules } from '../registry';
import { useNow } from '../../screens/use-now';
import { tableBadge, zonesOf, type TableState } from './table-state';
import { useOnChange } from '../../realtime/realtime';

/** Respaldo si el tiempo real se cae; los avisos llegan por Socket.IO. */
const REFRESH_MS = 30_000;

/** Glifo propio de cada estado (forma + texto, nunca solo color). */
function StateGlyph({ state }: { state: TableState }) {
  return (
    <svg aria-hidden viewBox="0 0 10 10" className="size-2.5 shrink-0" fill="none">
      {state === 'free' && <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1.5" />}
      {state === 'open' && <circle cx="5" cy="5" r="4" fill="currentColor" />}
      {state === 'partial' && (
        <>
          <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5 1.5a3.5 3.5 0 0 1 0 7z" fill="currentColor" />
        </>
      )}
      {state === 'to_confirm' && <path d="M5 1l4 4-4 4-4-4z" fill="currentColor" />}
      {state === 'paid' && (
        <path d="M2 5.2l2 2 4-4.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      )}
    </svg>
  );
}

function minutesSince(iso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

function TableSquare({
  table,
  selected,
  now,
  onPick,
}: {
  table: TableView;
  selected: boolean;
  now: number;
  onPick: () => void;
}) {
  const { business } = useBusiness();
  const slots = activeWebModules(useSession().modules);
  const badge = tableBadge(table);
  const free = badge.state === 'free';
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={free ? selected : undefined}
      aria-label={`${table.label}: ${badge.label}${table.tab ? `, saldo ${formatMoney(table.tab.balance, business.currency)}` : ''}`}
      className={
        'relative flex aspect-square w-full flex-col justify-between rounded-md p-2.5 text-left transition-colors ' +
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ' +
        (free
          ? selected
            ? 'border-2 border-accent bg-accent-wash/50 text-ink'
            : 'border border-bark bg-paper text-ink hover:bg-sand'
          : 'bg-ink text-paper hover:bg-bark')
      }
    >
      <span className="font-display text-4xl leading-none tabular-nums">{table.number}</span>
      <span className="flex flex-col gap-0.5">
        {table.tab && (
          <span className="text-sm font-bold tabular-nums text-accent-soft">
            {formatMoney(table.tab.balance.replace(/^-/, ''), business.currency)}
          </span>
        )}
        <span className={`flex items-center gap-1 text-xs ${free ? 'text-ink-soft' : 'text-sand'}`}>
          <StateGlyph state={badge.state} />
          {badge.label}
        </span>
        {table.tab && (
          <span className="text-xs text-sand">{minutesSince(table.tab.openedAt, now)}</span>
        )}
        {slots.map((m) => (m.TableSlot ? <m.TableSlot key={m.id} tableId={table.id} /> : null))}
      </span>
    </button>
  );
}

/** Sin jornada abierta no se ocupan mesas: se dice arriba, antes de intentarlo. */
function ShiftClosedNotice({ canOpenShift }: { canOpenShift: boolean }) {
  return (
    <div role="status" className="flex flex-col items-start gap-2 bg-danger-wash p-4">
      <p className="font-bold text-danger">La caja no ha abierto la jornada.</p>
      <p className="text-sm text-ink">Hasta que la abra no se pueden ocupar mesas.</p>
      {canOpenShift && (
        <Link to="/caja" className="font-bold text-accent underline underline-offset-4">
          Abrir la jornada en Caja
        </Link>
      )}
    </div>
  );
}

/** Pantalla de inicio del mesero (plan 06): cada mesa como un cuadro con su estado. */
export function TablesScreen() {
  const { api } = useAuth();
  const session = useSession();
  const navigate = useNavigate();
  const now = useNow(REFRESH_MS);
  const [selected, setSelected] = useState<TableView | null>(null);
  const { data, error, reload } = useResource('orders:tables', (signal) =>
    api.get<TableView[]>('/api/orders/tables', { signal }),
  );
  const shift = useResource('orders:shift', (signal) =>
    api.get<{ open: boolean }>('/api/core/cash-closures/status', { signal }),
  );
  const reloadShift = shift.reload;
  useOnChange(['tables', 'tabs', 'timer'], reload);
  useOnChange(['cash'], reloadShift);
  useEffect(() => {
    const id = setInterval(reload, REFRESH_MS);
    return () => clearInterval(id);
  }, [reload]);

  const occupy = useAction(async (table: TableView) => {
    try {
      const tab = await api.post<TabView>(`/api/orders/tables/${table.id}/open`);
      navigate(`/tabs/${tab.id}/agregar`, { state: { label: table.label } });
    } finally {
      // Si falló porque la jornada se cerró o la mesa se ocupó, la pantalla se pone al día.
      reload();
      reloadShift();
    }
  });
  const shiftClosed = shift.data?.open === false;
  const canOpen = can(session, 'core.tabs.open') && !shiftClosed;
  const zones = zonesOf(data ?? []);
  const free = zones.reduce((n, z) => n + z.free, 0);
  const total = data?.length ?? 0;

  function pick(table: TableView) {
    occupy.clearError();
    if (table.tab) {
      navigate(`/tabs/${table.tab.id}`, { state: { label: table.label } });
      return;
    }
    setSelected(selected?.id === table.id || !canOpen ? null : table);
  }

  return (
    <section
      aria-labelledby="tables-title"
      className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5"
    >
      <MenuHeading
        id="tables-title"
        title="Mesas"
        note={data ? `${free} de ${total} libres` : 'Cargando mesas…'}
      />

      {shiftClosed && <ShiftClosedNotice canOpenShift={can(session, 'core.cash.manage')} />}

      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3 bg-danger-wash p-4">
          <p className="font-bold text-danger">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Reintentar
          </Button>
        </div>
      ) : data && data.length === 0 ? (
        <p className="py-8 text-center font-display text-xl italic text-ink-soft">
          Este negocio aún no tiene mesas. El dueño las agrega desde su panel.
        </p>
      ) : (
        zones.map((zone) => (
          <section
            key={zone.name}
            aria-labelledby={`zone-${zone.name}`}
            className="flex flex-col gap-2"
          >
            <div className="flex items-baseline justify-between border-b border-sand pb-1">
              <h2 id={`zone-${zone.name}`} className="font-display text-2xl italic">
                {zone.name}
              </h2>
              <span className="text-sm text-ink-soft">
                {zone.free === zone.tables.length ? 'Todas libres' : `${zone.free} libres`}
              </span>
            </div>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
              {zone.tables.map((table) => (
                <li key={table.id}>
                  <TableSquare
                    table={table}
                    now={now}
                    selected={selected?.id === table.id}
                    onPick={() => pick(table)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {selected && (
        <ThumbBar notice={occupy.error}>
          <ThumbButton onClick={() => setSelected(null)} disabled={occupy.pending}>
            Cancelar
          </ThumbButton>
          <ThumbButton strong onClick={() => void occupy.run(selected)} disabled={occupy.pending}>
            {occupy.pending ? 'Abriendo…' : `Ocupar ${selected.label}`}
          </ThumbButton>
        </ThumbBar>
      )}
    </section>
  );
}
