import type { ClosureView, StockItemView } from '@/contract/stock';
import { Button, Field, MenuHeading } from '@/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../../../api/error-messages';
import { useAction } from '../../../api/use-action';
import { useResource } from '../../../api/use-resource';
import { useAuth } from '../../../auth/auth-provider';
import { useSession } from '../../../boot/contexts';
import { BackLink } from '../../../layout/BackLink';
import { ClosureSummary } from './closure-summary';
import { amountText } from './stock-form';
import { closeWeekBody, weekCloseDay } from './week';

/**
 * Cierre de semana: se cuenta todo lo que se lleva. En los insumos, lo que falta frente a lo que
 * debería haber es lo que se usó; en las bebidas, un faltante. Lo que no se escribe no se cuenta.
 */
export function WeekClose() {
  const { api } = useAuth();
  const session = useSession();
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [closed, setClosed] = useState<ClosureView | null>(null);
  const { data, error } = useResource('stock:items', (signal) =>
    api.get<StockItemView[]>('/api/stock/items', { signal }),
  );
  const items = data ?? [];
  const body = closeWeekBody(items, counted, note);
  const filled = Object.values(counted).filter((v) => v.trim() !== '').length;
  const save = useAction(async () => {
    if (!body) return;
    setClosed(await api.post<ClosureView>('/api/stock/closures', body));
  });

  return (
    <section
      aria-labelledby="close-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio/existencias" label="Existencias" />
      <MenuHeading
        id="close-title"
        title="Cerrar la semana"
        note={`Tu semana cierra el ${weekCloseDay(session)}.`}
      />
      {closed ? (
        <>
          <p role="status" className="border-l-2 border-accent pl-3 font-bold">
            Semana cerrada.
          </p>
          <ClosureSummary closure={closed} />
          <Link
            to="/negocio/existencias/reporte"
            className="font-bold text-accent underline-offset-4 hover:underline"
          >
            Ver el reporte y la lista de compras
          </Link>
        </>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save.run();
          }}
        >
          <p className="text-sm text-ink-soft">
            Cuenta lo que hay de cada cosa. Lo que dejes vacío no se cuenta esta vez.
          </p>
          {error !== undefined && (
            <p role="alert" className="font-bold text-danger">
              {errorMessage(error)}
            </p>
          )}
          <ul className="flex flex-col divide-y divide-sand">
            {items.map((item) => {
              const key = `${item.kind}:${item.id}`;
              return (
                <li key={key} className="flex items-end gap-3 py-2">
                  <span className="flex flex-1 flex-col">
                    <span className="font-display text-lg">{item.name}</span>
                    <span className="text-sm text-ink-soft">
                      Debería haber {amountText(item.quantity, item.unit)}
                    </span>
                  </span>
                  <Field
                    label={`Hay de ${item.name}`}
                    className="w-28"
                    inputMode="numeric"
                    value={counted[key] ?? ''}
                    onChange={(e) => setCounted((c) => ({ ...c, [key]: e.target.value }))}
                  />
                </li>
              );
            })}
          </ul>
          <Field
            label="Nota (opcional)"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
          />
          {filled > 0 && !body && (
            <p className="text-sm font-bold text-danger">Escribe solo números enteros.</p>
          )}
          {save.error && (
            <p role="alert" className="font-bold text-danger">
              {save.error}
            </p>
          )}
          <Button type="submit" disabled={save.pending || !body}>
            {save.pending
              ? 'Cerrando…'
              : filled === 0
                ? 'Cuenta al menos una cosa'
                : `Cerrar la semana con ${filled} ${filled === 1 ? 'conteo' : 'conteos'}`}
          </Button>
        </form>
      )}
    </section>
  );
}
