import type { OrderState, OrderView } from '@/contract/counter';
import {
  Field,
  MenuHeading,
  StatusChip,
  ThumbBar,
  ThumbButton,
  formatMoney,
  type ChipStatus,
} from '@/ui';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { errorMessage } from '../../api/error-messages';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import { useOnChange } from '../../realtime/realtime';
import { STATE_LABELS, deliveryLabel } from './order-logic';

const TABS: { state: OrderState; label: string }[] = [
  { state: 'reserved', label: 'Por entregar' },
  { state: 'unpaid', label: 'Por cobrar' },
  { state: 'done', label: 'Listos' },
  { state: 'cancelled', label: 'Cancelados' },
];

export const CHIP: Record<OrderState, ChipStatus> = {
  reserved: 'pending',
  unpaid: 'error',
  done: 'paid',
  cancelled: 'voided',
};

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function OrderRow({ order }: { order: OrderView }) {
  const { business } = useBusiness();
  const when = deliveryLabel(order.deliverOn);
  const owes = order.state !== 'cancelled' && Number(order.balance) > 0;
  return (
    <li className="border-b border-sand">
      <Link
        to={`/pedidos/${order.id}`}
        className="flex min-h-16 items-start justify-between gap-3 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-lg leading-tight">
              {order.customer.name ?? 'Sin nombre'}
            </span>
            <StatusChip status={CHIP[order.state]} label={STATE_LABELS[order.state]} />
          </span>
          <span className="truncate text-sm text-ink-soft">{order.summary}</span>
          {when && order.state === 'reserved' && (
            <span className="text-sm font-bold text-ink">Entregar el {when}</span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
          <span className="font-bold text-accent">
            {formatMoney(order.total, business.currency)}
          </span>
          {owes && (
            <span className="text-sm text-ink-soft">
              Falta {formatMoney(order.balance, business.currency)}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

/** Pedidos de la tienda: lo que falta entregar, lo que falta cobrar y lo que ya está listo. */
export function OrdersScreen() {
  const { api } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<OrderState>('reserved');
  const [query, setQuery] = useState('');
  const { data, error, reload } = useResource(`orders:${state}`, (signal) =>
    api.get<OrderView[]>(`/api/counter/orders?state=${state}`, { signal }),
  );
  useOnChange(['tabs'], reload);
  const needle = fold(query.trim());
  const shown = (data ?? []).filter(
    (o) =>
      !needle ||
      fold(`${o.customer.name ?? ''} ${o.customer.phone ?? ''} ${o.summary}`).includes(needle),
  );

  return (
    <section
      aria-labelledby="orders-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <MenuHeading
        id="orders-title"
        title="Pedidos"
        note={
          data
            ? `${data.length} ${TABS.find((t) => t.state === state)?.label.toLowerCase()}`
            : 'Cargando…'
        }
      />
      <div
        role="group"
        aria-label="Estado"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0"
      >
        {TABS.map((t) => (
          <button
            key={t.state}
            type="button"
            aria-pressed={state === t.state}
            onClick={() => setState(t.state)}
            className={
              'min-h-11 shrink-0 rounded-md px-4 text-sm font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-accent ' +
              (state === t.state ? 'bg-ink text-paper' : 'border border-bark text-ink')
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      <Field
        label="Buscar clienta o producto"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error ? (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(error)}
        </p>
      ) : data && shown.length === 0 ? (
        <p className="py-8 text-center font-display text-xl italic text-ink-soft">
          {query ? 'Nada con esa búsqueda.' : 'No hay pedidos aquí.'}
        </p>
      ) : (
        <ul className="flex flex-col border-t border-sand">
          {shown.map((o) => (
            <OrderRow key={o.id} order={o} />
          ))}
        </ul>
      )}
      <ThumbBar>
        <ThumbButton strong onClick={() => navigate('/pedidos/nuevo')}>
          Pedido nuevo
        </ThumbButton>
      </ThumbBar>
    </section>
  );
}
