import type { PurchaseRequestView, WarehouseView } from '@/contract/stock';
import { withUnit } from '@/contract/stock-units';
import { Button } from '@/ui';
import { useState } from 'react';
import { useAction } from '../../../api/use-action';
import { useAuth } from '../../../auth/auth-provider';
import { useBusiness, useSession } from '../../../boot/contexts';
import { can } from '../../../layout/nav';
import { PurchaseForm } from './purchase-form';

type Done = (message: string) => void;

function useDay() {
  const { business } = useBusiness();
  const format = new Intl.DateTimeFormat('es-GT', {
    timeZone: business.timezone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return (iso: string) => format.format(new Date(iso));
}

function PendingRow({ request, onDone }: { request: PurchaseRequestView; onDone: Done }) {
  const { api } = useAuth();
  const canBuy = can(useSession(), 'stock.record');
  const day = useDay();
  const [buying, setBuying] = useState(false);
  const cancel = useAction(async () => {
    await api.post(`/api/stock/requests/${request.id}/cancel`, {});
    onDone(`${request.name} ya no está en la lista.`);
  });
  const { itemId, kind, name, unit } = request;
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-baseline gap-3">
        <span className="flex flex-1 flex-col">
          <span className="font-display text-xl">{name}</span>
          {request.note && <span>{request.note}</span>}
          <span className="text-sm text-ink-soft">
            {request.requestedBy}, {day(request.requestedAt)}
          </span>
        </span>
        <span className="font-bold tabular-nums">{withUnit(request.requestedQuantity, unit)}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {canBuy && (
          <Button variant="secondary" aria-expanded={buying} onClick={() => setBuying(!buying)}>
            {buying ? 'Cerrar' : 'Marcar como comprado'}
          </Button>
        )}
        <Button variant="quiet" disabled={cancel.pending} onClick={() => void cancel.run()}>
          Quitar de la lista
        </Button>
      </div>
      {cancel.error && (
        <p role="alert" className="font-bold text-danger">
          {cancel.error}
        </p>
      )}
      {buying && (
        <div className="border-l-2 border-accent bg-sand/60 p-3">
          <PurchaseForm item={{ kind, id: itemId, name, unit }} request={request} onDone={onDone} />
        </div>
      )}
    </li>
  );
}

/** Vista Por comprar: lo pendiente y, debajo, lo último que entró. */
export function WarehouseToBuy({ data, onDone }: { data: WarehouseView; onDone: Done }) {
  const day = useDay();
  const canBuy = can(useSession(), 'stock.record');
  return (
    <>
      {data.pending.length > 0 && (
        <p className="text-sm text-ink-soft">
          {canBuy
            ? 'Al marcar algo como comprado anotas cuánto llegó y su precio.'
            : 'Lo comprado y su precio los anota la caja o el dueño, con su cuenta.'}
        </p>
      )}
      {data.pending.length === 0 ? (
        <p className="text-ink-soft">No hay nada por comprar.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-sand border-t border-accent">
          {data.pending.map((request) => (
            <PendingRow key={request.id} request={request} onDone={onDone} />
          ))}
        </ul>
      )}
      {data.recent.length > 0 && (
        <div className="flex flex-col">
          <h2 className="mt-4 border-b border-accent pb-1 font-display text-2xl text-accent">
            Lo último que se compró
          </h2>
          <ul className="flex flex-col divide-y divide-sand">
            {data.recent.map((r) => (
              <li key={r.id} className="flex items-baseline gap-3 py-2">
                <span className="flex-1">{r.name}</span>
                <span className="text-sm text-ink-soft">
                  {r.resolvedAt && day(r.resolvedAt)}
                  {r.boughtQuantity !== r.requestedQuantity && `, pidieron ${r.requestedQuantity}`}
                </span>
                <span className="font-bold tabular-nums">
                  {withUnit(r.boughtQuantity ?? 0, r.unit)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
