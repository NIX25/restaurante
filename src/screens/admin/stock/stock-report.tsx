import type { StockReportView } from '@/contract/stock';
import { MenuHeading, formatMoney } from '@/ui';
import { errorMessage } from '../../../api/error-messages';
import { useResource } from '../../../api/use-resource';
import { useAuth } from '../../../auth/auth-provider';
import { useBusiness } from '../../../boot/contexts';
import { BackLink } from '../../../layout/BackLink';
import { ClosureSummary } from './closure-summary';
import { amountText } from './stock-form';

/**
 * Reporte de existencias (solo el dueño): qué comprar para volver al mínimo, cuánto vale lo que
 * hay a costo y lo que dejó cada cierre de semana.
 */
export function StockReport() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const money = (amount: string) => formatMoney(amount, business.currency);
  const { data, error } = useResource('stock:report', (signal) =>
    api.get<StockReportView>('/api/stock/report', { signal }),
  );
  const day = (iso: string) =>
    new Intl.DateTimeFormat('es-GT', { timeZone: business.timezone, dateStyle: 'full' }).format(
      new Date(iso),
    );
  const shopping = (data?.items ?? []).filter((i) => i.toBuy > 0);

  return (
    <section
      aria-labelledby="report-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6"
    >
      <BackLink to="/negocio/existencias" label="Existencias" />
      <MenuHeading
        id="report-title"
        title="Reporte de existencias"
        note={data ? `Lo que hay vale ${money(data.totalValue)} a costo` : 'Cargando…'}
      />
      {error !== undefined && (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(error)}
        </p>
      )}

      <div aria-labelledby="shopping-title" className="flex flex-col gap-2">
        <h2 id="shopping-title" className="font-display text-2xl italic">
          Lista de compras
        </h2>
        {data && shopping.length === 0 ? (
          <p className="text-ink-soft">
            Nada bajo el mínimo. Pon un mínimo en Ajustes de cada artículo para que aparezca aquí.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-sand">
            {shopping.map((item) => (
              <li key={`${item.kind}:${item.id}`} className="flex items-baseline gap-3 py-1.5">
                <span className="flex-1 font-bold">{item.name}</span>
                <span className="text-sm text-ink-soft">
                  hay {amountText(Math.max(item.quantity, 0), item.unit)}, mínimo {item.minQuantity}
                </span>
                <span className="font-display text-xl tabular-nums">
                  {amountText(item.toBuy, item.unit)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div aria-labelledby="value-title" className="flex flex-col gap-2">
        <h2 id="value-title" className="font-display text-2xl italic">
          Lo que hay
        </h2>
        <ul className="flex flex-col divide-y divide-sand">
          {(data?.items ?? []).map((item) => (
            <li key={`${item.kind}:${item.id}`} className="flex items-baseline gap-3 py-1.5">
              <span className="flex-1">{item.name}</span>
              <span className="text-sm text-ink-soft tabular-nums">
                {amountText(item.quantity, item.unit)}
              </span>
              <span className="w-24 text-right tabular-nums">
                {item.value === null ? 'Sin costo' : money(item.value)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div aria-labelledby="closures-title" className="flex flex-col gap-4">
        <h2 id="closures-title" className="font-display text-2xl italic">
          Cierres de semana
        </h2>
        {data && data.closures.length === 0 && (
          <p className="text-ink-soft">Todavía no cierras ninguna semana.</p>
        )}
        {(data?.closures ?? []).map((closure) => (
          <article key={closure.id} className="flex flex-col gap-1">
            <h3 className="font-bold first-letter:uppercase">
              {day(closure.closedAt)}
              {closure.note && <span className="font-normal text-ink-soft">: {closure.note}</span>}
            </h3>
            <ClosureSummary closure={closure} />
          </article>
        ))}
      </div>
    </section>
  );
}
