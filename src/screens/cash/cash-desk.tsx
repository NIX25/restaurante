import type { CashClosureView, ClosedClosureView } from '@/contract';
import { Button, Field, MenuHeading, formatMoney } from '@/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { can } from '../../layout/nav';
import { difference, parseMoneyInput } from './money-input';
import { DrawerExpenses } from './drawer-expenses';
import { PendingPayments } from './pending-payments';
import { useOnChange } from '../../realtime/realtime';

const ZERO = '0.00';

function OpenClosure({ onOpened }: { onOpened: () => void }) {
  const { api } = useAuth();
  const [raw, setRaw] = useState('');
  const amount = parseMoneyInput(raw);
  const open = useAction(async (openingCash: string) => {
    await api.post('/api/core/cash-closures', { openingCash });
    onOpened();
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount) void open.run(amount);
      }}
    >
      <p className="text-ink-soft">
        No hay jornada abierta: no se pueden abrir cuentas ni cobrar en efectivo.
      </p>
      <Field
        label="Fondo de caja"
        inputMode="decimal"
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        error={raw.trim() && !amount ? 'Escribe un monto como 200 o 200.50.' : undefined}
      />
      {open.error && (
        <p role="alert" className="font-bold text-danger">
          {open.error}
        </p>
      )}
      <Button type="submit" disabled={!amount || open.pending}>
        {open.pending ? 'Abriendo…' : 'Abrir jornada'}
      </Button>
    </form>
  );
}

function CloseClosure({
  closure,
  onClosed,
}: {
  closure: CashClosureView;
  onClosed: (closed: ClosedClosureView) => void;
}) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const money = (amount: string) => formatMoney(amount, business.currency);
  const [raw, setRaw] = useState('');
  const [note, setNote] = useState('');
  const counted = parseMoneyInput(raw);
  const diff = counted ? difference(counted, closure.expectedCash) : null;
  const needsNote = diff !== null && diff !== ZERO;
  const close = useAction(async (countedCash: string) => {
    const closed = await api.post<ClosedClosureView>(
      `/api/core/cash-closures/${closure.id}/close`,
      {
        countedCash,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
    );
    onClosed(closed);
  });

  return (
    <form
      className="flex flex-col gap-3 border-t border-sand pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (counted && (!needsNote || note.trim())) void close.run(counted);
      }}
    >
      <h2 className="font-display text-2xl italic">Cerrar jornada</h2>
      <Field
        label="Efectivo contado"
        inputMode="decimal"
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        error={raw.trim() && !counted ? 'Escribe un monto como 350 o 350.50.' : undefined}
        hint={
          diff === null
            ? undefined
            : diff === ZERO
              ? 'Cuadra con lo esperado.'
              : diff.startsWith('-')
                ? `Faltan ${money(diff.slice(1))}.`
                : `Sobran ${money(diff)}.`
        }
      />
      {needsNote && (
        <Field
          label="Nota de la diferencia (obligatoria)"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      {close.error && (
        <p role="alert" className="font-bold text-danger">
          {close.error}
        </p>
      )}
      <Button type="submit" disabled={!counted || (needsNote && !note.trim()) || close.pending}>
        {close.pending ? 'Cerrando…' : 'Cerrar jornada'}
      </Button>
    </form>
  );
}

/** Caja (plan 05 8b): jornada y cobros por confirmar (decisions/0022). */
export function CashDesk() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const session = useSession();
  const money = (amount: string) => formatMoney(amount, business.currency);
  const [closed, setClosed] = useState<ClosedClosureView | null>(null);
  const {
    data: closure,
    error,
    loading,
    reload,
  } = useResource('cash:current', (signal) =>
    api.get<CashClosureView | null>('/api/core/cash-closures/current', { signal }),
  );

  useOnChange(['cash', 'tabs'], reload);
  return (
    <section
      aria-labelledby="cash-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <MenuHeading
        id="cash-title"
        title="Caja"
        note={closure ? 'Jornada abierta' : 'Sin jornada'}
      />

      {closed && (
        <div role="status" className="flex flex-col gap-1 border-l-2 border-ok bg-sand/60 p-3">
          <p className="font-bold">Jornada cerrada.</p>
          <p>
            Debía haber {money(closed.expectedCash)} y se contaron{' '}
            {money(closed.countedCash ?? ZERO)}.
          </p>
          {closed.carriedOverTabs > 0 && (
            <p>
              {closed.carriedOverTabs}{' '}
              {closed.carriedOverTabs === 1 ? 'cuenta pasa' : 'cuentas pasan'} abiertas a la
              siguiente jornada.
            </p>
          )}
        </div>
      )}

      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3 bg-danger-wash p-4">
          <p className="font-bold text-danger">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Reintentar
          </Button>
        </div>
      ) : loading && closure === undefined ? (
        <p aria-busy="true" className="text-ink-soft">
          Cargando jornada…
        </p>
      ) : closure ? (
        <>
          <dl className="flex flex-col gap-1">
            {(
              [
                ['Fondo inicial', closure.openingCash],
                ['Cobros en efectivo', closure.cashPayments],
                ['Gastos pagados de caja (se restan)', closure.drawerExpenses],
              ] as const
            ).map(([label, amount]) => (
              <div key={label} className="flex justify-between text-ink-soft">
                <dt>{label}</dt>
                <dd className="tabular-nums">{money(amount)}</dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between border-t-2 border-ink pt-2">
              <dt className="font-display text-2xl italic">Debe haber</dt>
              <dd className="font-display text-3xl font-semibold tabular-nums text-accent">
                {money(closure.expectedCash)}
              </dd>
            </div>
          </dl>
          {(can(session, 'core.expenses.drawer') || can(session, 'core.expenses.manage')) && (
            <DrawerExpenses closure={closure} onChange={reload} />
          )}
          {can(session, 'core.cash.manage') && (
            <CloseClosure
              closure={closure}
              onClosed={(c) => {
                setClosed(c);
                reload();
              }}
            />
          )}
        </>
      ) : (
        can(session, 'core.cash.manage') && (
          <OpenClosure
            onOpened={() => {
              setClosed(null);
              reload();
            }}
          />
        )
      )}

      {can(session, 'core.payments.manage') && <PendingPayments onChange={reload} />}

      {session.modules.includes('stock') && can(session, 'stock.record') && (
        <Link
          to="/negocio/existencias"
          className="flex flex-col gap-1 border-t border-sand pt-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span className="font-display text-2xl">Existencias</span>
          <span className="text-sm text-ink-soft">Anotar compras y mermas de bebidas.</span>
        </Link>
      )}
    </section>
  );
}
