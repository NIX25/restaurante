import type { CashClosureView, SummaryView, VoidsCompsRow } from '@/contract';
import { Button, MenuHeading, PriceLine, formatMoney } from '@/ui';
import { useState } from 'react';
import { errorMessage } from '../../api/error-messages';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';
import { activeWebModules } from '../../modules/registry';
import { currentMonth, localDate, monthName, monthRange, shiftMonth } from './month';
import { Block } from './report-block';
import { ProductRanking, TopExpenses } from './reports-ranking';
import { useIsShop } from '../../boot/business-kind';

// Las categorías llegan con su nombre del negocio; solo los cargos de módulos traen una clave.
const categoryName: Record<string, string> = {
  billiards: 'Billar',
};
const methodName: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
};

/** Reportes del dueño (plan 09): el mes, sus jornadas y los anulados por persona. */
export function ReportsScreen() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const modules = activeWebModules(useSession().modules);
  const shop = useIsShop();
  const money = (a: string) => formatMoney(a, business.currency);
  const today = localDate(new Date(), business.timezone);
  const [month, setMonth] = useState(() => currentMonth(new Date(), business.timezone));
  const range = monthRange(month, today);
  const isCurrent = month === today.slice(0, 7);
  const summary = useResource(`report:${month}`, (signal) =>
    api.get<SummaryView>(`/api/core/reports/monthly?month=${month}`, { signal }),
  );
  const closures = useResource(`closures:${month}`, (signal) =>
    api.get<CashClosureView[]>(`/api/core/cash-closures?from=${range.from}&to=${range.to}`, {
      signal,
    }),
  );
  const voids = useResource(`voids:${month}`, (signal) =>
    api.get<VoidsCompsRow[]>(`/api/core/reports/voids-comps?from=${range.from}&to=${range.to}`, {
      signal,
    }),
  );
  const s = summary.data;
  const day = (iso: string) =>
    new Intl.DateTimeFormat('es-GT', { timeZone: business.timezone, dateStyle: 'medium' }).format(
      new Date(iso),
    );

  return (
    <section
      aria-labelledby="reports-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading id="reports-title" title="Reportes" note={monthName(month)} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, -1))}>
          Mes anterior
        </Button>
        <Button
          variant="secondary"
          disabled={isCurrent}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          Mes siguiente
        </Button>
      </div>

      {summary.error !== undefined && (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(summary.error)}
        </p>
      )}
      {s && (
        <>
          <dl className="flex flex-col gap-1">
            <div className="flex justify-between text-ink-soft">
              <dt>Ventas</dt>
              <dd className="tabular-nums">{money(s.sales.total)}</dd>
            </div>
            <div className="flex justify-between text-ink-soft">
              <dt>Gastos</dt>
              <dd className="tabular-nums">{money(s.expenses.total)}</dd>
            </div>
            <div className="flex items-baseline justify-between border-t-2 border-ink pt-2">
              <dt className="font-display text-2xl italic">Queda</dt>
              <dd
                className={`font-display text-3xl font-semibold tabular-nums ${s.net.startsWith('-') ? 'text-danger' : 'text-accent'}`}
              >
                {money(s.net)}
              </dd>
            </div>
          </dl>

          <Block title="Ventas por tipo">
            {s.sales.byCategory.map((c) => (
              <PriceLine
                key={c.category}
                name={categoryName[c.category] ?? c.category}
                price={money(c.amount)}
              />
            ))}
            {s.sales.byArea
              .filter((a) => a.areaId !== null)
              .map((a) => (
                <PriceLine
                  key={a.name}
                  name={`Preparado en ${a.name.toLowerCase()}`}
                  price={money(a.amount)}
                />
              ))}
          </Block>

          <Block title="Cómo pagaron">
            {s.paymentsByMethod.map((m) => (
              <PriceLine
                key={m.method}
                name={methodName[m.method] ?? m.method}
                price={money(m.confirmed)}
                {...(m.pending !== '0.00'
                  ? { detail: `Más ${money(m.pending)} por confirmar` }
                  : {})}
              />
            ))}
            <PriceLine
              name="Recargos de tarjeta"
              price={money(s.surcharges)}
              detail="Cobrados aparte, no son venta."
            />
          </Block>

          <ProductRanking month={month} />
          {modules.map((m) => (m.ReportsSlot ? <m.ReportsSlot key={m.id} month={month} /> : null))}

          {s.expenses.byCategory.length > 0 && (
            <Block title="Gastos por categoría">
              {s.expenses.byCategory.map((e) => (
                <PriceLine key={e.categoryId} name={e.name} price={money(e.amount)} />
              ))}
            </Block>
          )}
          <TopExpenses month={month} />
        </>
      )}

      {!shop && (
        <Block title="Jornadas">
          {(closures.data ?? []).length === 0 && (
            <p className="text-ink-soft">Sin jornadas este mes.</p>
          )}
          <ul className="flex flex-col divide-y divide-sand">
            {(closures.data ?? []).map((c) => (
              <li key={c.id} className="flex flex-col py-2">
                <span className="flex items-baseline justify-between">
                  <span className="font-bold">{day(c.openedAt)}</span>
                  <span className="text-sm text-ink-soft">
                    {c.status === 'open' ? 'Abierta' : `Debía haber ${money(c.expectedCash)}`}
                  </span>
                </span>
                {c.status === 'closed' && c.difference && (
                  <span
                    className={`text-sm ${c.difference === '0.00' ? 'text-ink-soft' : 'font-bold text-danger'}`}
                  >
                    {c.difference === '0.00'
                      ? 'Cuadró'
                      : c.difference.startsWith('-')
                        ? `Faltaron ${money(c.difference.slice(1))}`
                        : `Sobraron ${money(c.difference)}`}
                    {c.note ? `: ${c.note}` : ''}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {!shop && (
        <Block title="Anulados y cortesías por persona">
          {(voids.data ?? []).length === 0 && (
            <p className="text-ink-soft">Nada anulado este mes.</p>
          )}
          <ul className="flex flex-col divide-y divide-sand">
            {(voids.data ?? []).map((v) => (
              <li key={v.staffId} className="flex flex-col py-2">
                <span className="font-bold">{v.name}</span>
                <span className="text-sm text-ink-soft">
                  Anuló {v.voids.count} ({money(v.voids.amount)}), regaló {v.comps.count} (
                  {money(v.comps.amount)}). De lo que pidió: {v.ordered.voided} anulados,{' '}
                  {v.ordered.comped} regalados.
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </section>
  );
}
