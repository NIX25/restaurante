import type { WarehouseView } from '@/contract/stock';
import { MenuHeading } from '@/ui';
import { useState } from 'react';
import { errorMessage } from '../../../api/error-messages';
import { useResource } from '../../../api/use-resource';
import { useAuth } from '../../../auth/auth-provider';
import { useSession } from '../../../boot/contexts';
import { BackLink } from '../../../layout/BackLink';
import { can } from '../../../layout/nav';
import { useOnChange } from '../../../realtime/realtime';
import { Choice } from './purchase-form';
import { WarehouseRequest } from './warehouse-request';
import { WarehouseToBuy } from './warehouse-to-buy';

type View = 'request' | 'buy';

/** Bodega: el personal anota lo que hace falta; dueño y caja marcan lo que se compró. */
export function WarehouseScreen() {
  const { api } = useAuth();
  const session = useSession();
  const [view, setView] = useState<View>(can(session, 'stock.record') ? 'buy' : 'request');
  const [message, setMessage] = useState<string | null>(null);
  const { data, error, reload } = useResource('stock:warehouse', (signal) =>
    api.get<WarehouseView>('/api/stock/warehouse', { signal }),
  );
  useOnChange(['stock', 'catalog'], reload);
  const done = (text: string) => {
    setMessage(text);
    reload();
  };
  const pending = data?.pending.length ?? 0;
  const stock = can(session, 'stock.read');

  return (
    <section
      aria-labelledby="warehouse-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink
        to={stock ? '/negocio/existencias' : '/'}
        label={stock ? 'Existencias' : 'Inicio'}
      />
      <MenuHeading
        id="warehouse-title"
        title="Bodega"
        note="Lo que hay que comprar. A existencias entra solo lo que de verdad se compró."
      />
      <Choice
        label="Qué ver"
        options={[
          { value: 'request', label: 'Pedir' },
          { value: 'buy', label: pending > 0 ? `Por comprar (${pending})` : 'Por comprar' },
        ]}
        value={view}
        onChange={(next) => {
          setMessage(null);
          setView(next);
        }}
      />
      {error !== undefined && (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(error)}
        </p>
      )}
      {message && (
        <p role="status" className="border-l-2 border-accent pl-3 font-bold">
          {message}
        </p>
      )}
      {!data && error === undefined && <p className="text-ink-soft">Cargando…</p>}
      {data &&
        (view === 'request' ? (
          <WarehouseRequest data={data} onDone={done} />
        ) : (
          <WarehouseToBuy data={data} onDone={done} />
        ))}
    </section>
  );
}
