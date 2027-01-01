import type { OrderDetailView, PaymentMethod } from '@/contract/counter';
import {
  Button,
  Field,
  MenuHeading,
  PriceLine,
  StatusChip,
  ThumbBar,
  ThumbButton,
  formatMoney,
} from '@/ui';
import { useState } from 'react';
import { useParams } from 'react-router';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';
import { parseMoneyInput } from '../../screens/cash/money-input';
import { STATE_LABELS, deliveryLabel, mapsLink, whatsappLink } from './order-logic';
import { CHIP } from './orders-screen';

const METHOD_NAMES: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  card: 'Tarjeta',
};

function Contact({ order }: { order: OrderDetailView }) {
  const wa = whatsappLink(order.customer.phone);
  const map = mapsLink(order.customer.address);
  const when = deliveryLabel(order.deliverOn);
  if (!order.customer.phone && !order.customer.address && !when && !order.note) return null;
  return (
    <div className="flex flex-col gap-2 border-y border-sand py-3 text-sm">
      {order.customer.phone && (
        <p className="flex items-center justify-between gap-3">
          <span>{order.customer.phone}</span>
          {wa && (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-accent underline-offset-4 hover:underline"
            >
              Escribir por WhatsApp
            </a>
          )}
        </p>
      )}
      {order.customer.address && (
        <p className="flex items-center justify-between gap-3">
          <span>{order.customer.address}</span>
          {map && (
            <a
              href={map}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 font-bold text-accent underline-offset-4 hover:underline"
            >
              Ver en el mapa
            </a>
          )}
        </p>
      )}
      {when && <p className="font-bold">Entregar el {when}</p>}
      {order.note && <p className="text-ink-soft">{order.note}</p>}
    </div>
  );
}

/** Cobrar lo que falta (todo o una parte). */
function PayForm({ order, onDone }: { order: OrderDetailView; onDone: () => void }) {
  const { api } = useAuth();
  const [amount, setAmount] = useState(order.balance);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const parsed = parseMoneyInput(amount);
  const pay = useAction(async () => {
    await api.post(`/api/counter/orders/${order.id}/pay`, { amount: parsed, method });
    onDone();
  });
  return (
    <div className="flex flex-col gap-3 border-l-2 border-accent bg-sand/60 p-3">
      <Field
        label="Cobrar"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <div role="group" aria-label="Cómo pagó" className="grid grid-cols-2 gap-2">
        {(['cash', 'transfer'] as const).map((m) => (
          <Button
            key={m}
            variant={method === m ? 'primary' : 'secondary'}
            aria-pressed={method === m}
            onClick={() => setMethod(m)}
          >
            {METHOD_NAMES[m]}
          </Button>
        ))}
      </div>
      {pay.error && (
        <p role="alert" className="font-bold text-danger">
          {pay.error}
        </p>
      )}
      <Button disabled={!parsed || pay.pending} onClick={() => void pay.run()}>
        {pay.pending ? 'Guardando…' : 'Guardar pago'}
      </Button>
    </div>
  );
}

function CancelForm({ order, onDone }: { order: OrderDetailView; onDone: () => void }) {
  const { api } = useAuth();
  const [reason, setReason] = useState('');
  const cancel = useAction(async () => {
    await api.post(`/api/counter/orders/${order.id}/cancel`, { reason: reason.trim() });
    onDone();
  });
  return (
    <div className="flex flex-col gap-3 border-l-2 border-danger bg-danger-wash p-3">
      <p className="text-sm">
        Los productos vuelven al inventario
        {Number(order.paid) > 0 ? ' y lo cobrado queda como devuelto' : ''}.
      </p>
      <Field
        label="Motivo"
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {cancel.error && (
        <p role="alert" className="font-bold text-danger">
          {cancel.error}
        </p>
      )}
      <Button disabled={!reason.trim() || cancel.pending} onClick={() => void cancel.run()}>
        {cancel.pending ? 'Cancelando…' : 'Cancelar pedido'}
      </Button>
    </div>
  );
}

/** Un pedido: qué lleva, la clienta, lo pagado y lo que sigue (entregar, cobrar o cancelar). */
export function OrderDetail() {
  const { id = '' } = useParams();
  const { api } = useAuth();
  const { business } = useBusiness();
  const money = (v: string) => formatMoney(v, business.currency);
  const [panel, setPanel] = useState<'pay' | 'cancel' | null>(null);
  const {
    data: order,
    error,
    reload,
  } = useResource(`order:${id}`, (signal) =>
    api.get<OrderDetailView>(`/api/counter/orders/${encodeURIComponent(id)}`, { signal }),
  );
  const deliver = useAction(async () => {
    await api.post(`/api/counter/orders/${encodeURIComponent(id)}/deliver`);
    reload();
  });
  const done = () => {
    setPanel(null);
    reload();
  };
  if (error)
    return (
      <p role="alert" className="font-bold text-danger">
        {errorMessage(error)}
      </p>
    );
  if (!order) return <p className="text-ink-soft">Cargando…</p>;
  const open = order.state === 'reserved' || order.state === 'unpaid';

  return (
    <section
      aria-labelledby="order-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/pedidos" label="Pedidos" />
      <MenuHeading
        id="order-title"
        title={order.customer.name ?? 'Pedido'}
        note={<StatusChip status={CHIP[order.state]} label={STATE_LABELS[order.state]} />}
      />
      <Contact order={order} />
      <ul className="flex flex-col gap-2">
        {order.items.map((i) => (
          <li key={i.id}>
            <PriceLine
              name={`${i.quantity} × ${i.productName}`}
              price={money(i.lineTotal)}
              voided={i.status === 'voided'}
              {...(Number(i.discount) > 0 ? { detail: `Descuento ${money(i.discount)}` } : {})}
            />
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-1 border-t border-sand pt-2 tabular-nums">
        <div className="flex items-baseline justify-between">
          <dt className="font-brand text-2xl italic">Total</dt>
          <dd className="text-2xl font-bold">{money(order.total)}</dd>
        </div>
        {order.payments.map((p) => (
          <div
            key={p.id}
            className={`flex justify-between text-sm ${p.status === 'rejected' ? 'text-ink-soft line-through' : ''}`}
          >
            <dt>
              {METHOD_NAMES[p.method] ?? p.method}
              {p.status === 'rejected' ? ' (devuelto)' : ''}
            </dt>
            <dd>{money(p.amount)}</dd>
          </div>
        ))}
        {open && (
          <div className="flex justify-between font-bold">
            <dt>Falta</dt>
            <dd>{money(order.balance)}</dd>
          </div>
        )}
        {order.cancelReason && (
          <p className="text-sm text-ink-soft">Cancelado: {order.cancelReason}</p>
        )}
      </dl>
      {panel === 'pay' && <PayForm order={order} onDone={done} />}
      {panel === 'cancel' && <CancelForm order={order} onDone={done} />}
      {deliver.error && (
        <p role="alert" className="font-bold text-danger">
          {deliver.error}
        </p>
      )}
      {open && (
        <ThumbBar>
          <ThumbButton onClick={() => setPanel(panel === 'cancel' ? null : 'cancel')}>
            Cancelar
          </ThumbButton>
          {!order.delivered && (
            <ThumbButton disabled={deliver.pending} onClick={() => void deliver.run()}>
              Entregado
            </ThumbButton>
          )}
          {Number(order.balance) > 0 && (
            <ThumbButton strong onClick={() => setPanel(panel === 'pay' ? null : 'pay')}>
              Cobrar
            </ThumbButton>
          )}
        </ThumbBar>
      )}
    </section>
  );
}
