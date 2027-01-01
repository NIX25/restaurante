import type { PrepAreaView, PrepItemView, PrepQueueView } from '@/contract/prep';
import { Button, MenuHeading } from '@/ui';
import { useEffect, useState } from 'react';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useNow } from '../../screens/use-now';
import { tickets, type Ticket } from './tickets';
import { useOnChange } from '../../realtime/realtime';

/** Respaldo si el tiempo real se cae; los avisos llegan por Socket.IO. */
const REFRESH_MS = 20_000;
/** Preferencia del dispositivo (la tablet de cocina se queda en Cocina); no es dato sensible. */
const AREA_KEY = 'prep.area';

function ItemLine({ item }: { item: PrepItemView }) {
  return (
    <span className="flex flex-col">
      <span className="font-display text-xl leading-tight">
        <span className="tabular-nums">{item.quantity}</span> × {item.productName}
      </span>
      {item.comboName && <span className="text-sm text-ink-soft">Del {item.comboName}</span>}
      {item.note && <span className="text-sm font-bold text-accent">{item.note}</span>}
    </span>
  );
}

function TicketCard({ ticket, onChange }: { ticket: Ticket; onChange: () => void }) {
  const { api } = useAuth();
  const deliver = useAction(async (ids: readonly string[]) => {
    for (const id of ids) await api.post(`/api/prep/items/${id}/deliver`);
    onChange();
  });
  return (
    <li
      className={`flex flex-col rounded-md border bg-paper ${ticket.late ? 'border-2 border-danger' : 'border-bark'}`}
    >
      <div className="flex items-baseline justify-between gap-3 border-b border-sand px-4 py-3">
        <h2 className="font-display text-2xl italic">{ticket.label}</h2>
        <span
          className={`flex items-center gap-1 text-sm ${ticket.late ? 'font-bold text-danger' : 'text-ink-soft'}`}
        >
          {ticket.late && (
            <svg aria-hidden viewBox="0 0 10 10" className="size-2.5" fill="currentColor">
              <path d="M5 1l4.5 8h-9z" />
            </svg>
          )}
          Esperando {ticket.waitingMinutes} min
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-sand">
        {ticket.items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 px-4 py-2">
            <span className="flex-1">
              <ItemLine item={item} />
            </span>
            <Button
              variant="secondary"
              className="min-h-12"
              disabled={deliver.pending}
              onClick={() => void deliver.run([item.id])}
            >
              Listo
            </Button>
          </li>
        ))}
      </ul>
      {ticket.items.length > 1 && (
        <div className="border-t border-sand p-3">
          <Button
            className="min-h-12 w-full"
            disabled={deliver.pending}
            onClick={() => void deliver.run(ticket.items.map((i) => i.id))}
          >
            Todo listo
          </Button>
        </div>
      )}
      {deliver.error && (
        <p role="alert" className="px-4 pb-3 font-bold text-danger">
          {deliver.error}
        </p>
      )}
    </li>
  );
}

function RecentList({ items, onChange }: { items: PrepItemView[]; onChange: () => void }) {
  const { api } = useAuth();
  const undo = useAction(async (id: string) => {
    await api.post(`/api/prep/items/${id}/undo`);
    onChange();
  });
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="recent-title"
      className="flex flex-col gap-1 border-t border-sand pt-4"
    >
      <h2 id="recent-title" className="font-display text-xl italic text-ink-soft">
        Entregados hace poco
      </h2>
      <ul className="flex flex-col divide-y divide-sand">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 py-2 text-ink-soft">
            <span className="flex-1">
              {item.quantity} × {item.productName}
              <span className="text-sm"> para {item.tabLabel ?? 'cuenta sin mesa'}</span>
            </span>
            <Button variant="quiet" disabled={undo.pending} onClick={() => void undo.run(item.id)}>
              Deshacer
            </Button>
          </li>
        ))}
      </ul>
      {undo.error && (
        <p role="alert" className="font-bold text-danger">
          {undo.error}
        </p>
      )}
    </section>
  );
}

function Queue({ area }: { area: PrepAreaView }) {
  const { api } = useAuth();
  const now = useNow(30_000);
  const { data, error, reload } = useResource(`prep:${area.id}`, (signal) =>
    api.get<PrepQueueView>(`/api/prep/areas/${area.id}/queue`, { signal }),
  );
  useOnChange(['tabs', 'prep'], reload);
  useEffect(() => {
    const id = setInterval(reload, REFRESH_MS);
    return () => clearInterval(id);
  }, [reload]);

  if (error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 bg-danger-wash p-4">
        <p className="font-bold text-danger">{errorMessage(error)}</p>
        <Button variant="secondary" onClick={reload}>
          Reintentar
        </Button>
      </div>
    );
  }
  if (!data) return <p className="text-ink-soft">Cargando pedidos…</p>;
  const list = tickets(data.pending, now);
  return (
    <>
      {list.length === 0 ? (
        <p className="py-10 text-center font-display text-2xl italic text-ink-soft">
          Nada pendiente en {area.name.toLowerCase()}.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((ticket) => (
            <TicketCard key={ticket.tabId} ticket={ticket} onChange={reload} />
          ))}
        </ul>
      )}
      <RecentList items={data.recent} onChange={reload} />
    </>
  );
}

/** Pantalla de cocina y barra (plan 08): lo pendiente de un área, por comanda. */
export function PrepScreen() {
  const { api } = useAuth();
  const { data: areas, error } = useResource('prep:areas', (signal) =>
    api.get<PrepAreaView[]>('/api/prep/areas', { signal }),
  );
  const [chosen, setChosen] = useState<string | null>(() => localStorage.getItem(AREA_KEY));
  const area = areas?.find((a) => a.id === chosen) ?? areas?.[0];

  function choose(id: string) {
    localStorage.setItem(AREA_KEY, id);
    setChosen(id);
  }

  return (
    <section
      aria-labelledby="prep-title"
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4"
    >
      <MenuHeading
        id="prep-title"
        title={area?.name ?? 'Pedidos'}
        note="Los pedidos llegan solos"
      />
      {areas && areas.length > 1 && (
        <div role="group" aria-label="Área" className="flex justify-center gap-2">
          {areas.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={a.id === area?.id}
              onClick={() => choose(a.id)}
              className={
                'min-h-11 rounded-md px-4 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ' +
                (a.id === area?.id
                  ? 'bg-ink text-paper'
                  : 'border border-bark text-ink hover:bg-sand')
              }
            >
              {a.name}
            </button>
          ))}
        </div>
      )}
      {error ? (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(error)}
        </p>
      ) : area ? (
        <Queue key={area.id} area={area} />
      ) : areas ? (
        <p className="text-ink-soft">Este negocio aún no tiene áreas de preparación.</p>
      ) : (
        <p className="text-ink-soft">Cargando…</p>
      )}
    </section>
  );
}
