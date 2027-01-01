import type { PaymentView } from '@/contract';
import { Button, Field, PriceLine, formatMoney } from '@/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import { useOnChange } from '../../realtime/realtime';

const methodLabel: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
};

function PendingRow({ payment, onDone }: { payment: PaymentView; onDone: () => void }) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const confirm = useAction(async () => {
    await api.post(`/api/core/payments/${payment.id}/confirm`);
    onDone();
  });
  const reject = useAction(async () => {
    await api.post(`/api/core/payments/${payment.id}/reject`, { reason: reason.trim() });
    onDone();
  });
  const time = new Intl.DateTimeFormat('es-GT', {
    timeZone: business.timezone,
    timeStyle: 'short',
  }).format(new Date(payment.occurredAt));
  const busy = confirm.pending || reject.pending;
  const charged = payment.surcharge !== '0.00' ? payment.charged : payment.amount;

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <PriceLine
            name={
              <Link to={`/tabs/${payment.tabId}`} className="underline-offset-4 hover:underline">
                {methodLabel[payment.method] ?? payment.method}
              </Link>
            }
            price={formatMoney(charged, business.currency)}
            detail={`Cobrado a las ${time}${payment.reference ? `, referencia ${payment.reference}` : ''}`}
          />
        </div>
      </div>
      {rejecting ? (
        <div className="flex flex-col gap-2">
          <Field
            label="¿Qué pasó? (motivo)"
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setRejecting(false)} disabled={busy}>
              Volver
            </Button>
            <Button onClick={() => void reject.run()} disabled={busy || reason.trim() === ''}>
              {reject.pending ? 'Rechazando…' : 'Rechazar cobro'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setRejecting(true)} disabled={busy}>
            No llegó
          </Button>
          <Button onClick={() => void confirm.run()} disabled={busy}>
            {confirm.pending ? 'Confirmando…' : 'Llegó'}
          </Button>
        </div>
      )}
      {(confirm.error ?? reject.error) && (
        <p role="alert" className="font-bold text-danger">
          {confirm.error ?? reject.error}
        </p>
      )}
    </li>
  );
}

/**
 * Cobros por confirmar (decisions/0022): lo que cobraron los meseros y las transferencias que
 * aún no llegan. La jornada no cierra mientras quede efectivo o tarjeta aquí.
 */
export function PendingPayments({ onChange }: { onChange: () => void }) {
  const { api } = useAuth();
  const { data, error, reload } = useResource('payments:pending', (signal) =>
    api.get<PaymentView[]>('/api/core/payments?status=pending', { signal }),
  );

  useOnChange(['tabs'], reload);
  return (
    <section
      aria-labelledby="pending-title"
      className="flex flex-col gap-1 border-t border-sand pt-4"
    >
      <h2 id="pending-title" className="font-display text-2xl italic">
        Por confirmar
      </h2>
      {error ? (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(error)}
        </p>
      ) : !data ? (
        <p className="text-ink-soft">Cargando…</p>
      ) : data.length === 0 ? (
        <p className="text-ink-soft">Nada por confirmar: todo lo cobrado ya está en caja.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-sand">
          {data.map((p) => (
            <PendingRow
              key={p.id}
              payment={p}
              onDone={() => {
                reload();
                onChange();
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
