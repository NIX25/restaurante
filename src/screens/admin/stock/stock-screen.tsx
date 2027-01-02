import type { StockItemView } from '@/contract/stock';
import { unitName } from '@/contract/stock-units';
import { Button, MenuHeading } from '@/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../../../api/error-messages';
import { useResource } from '../../../api/use-resource';
import { useAuth } from '../../../auth/auth-provider';
import { useBusiness, useSession } from '../../../boot/contexts';
import { BackLink } from '../../../layout/BackLink';
import { REQUEST_PERMISSION, WAREHOUSE_PATH, can } from '../../../layout/nav';
import { ItemPanel, type PanelTab } from './item-panel';
import { CostLine } from './cost-line';
import { stockSections, type StockAction } from './stock-form';
import { NewSupplyForm } from './supply-form';
import { weekCloseDay } from './week';
import { useIsShop } from '../../../boot/business-kind';

const linkClass =
  'min-h-11 rounded-md border border-bark px-4 py-2 font-bold focus-visible:outline-2 focus-visible:outline-accent';

function ItemRow({
  item,
  open,
  tabs,
  onToggle,
  onDone,
}: {
  item: StockItemView;
  open: boolean;
  tabs: readonly PanelTab[];
  onToggle: () => void;
  onDone: (message: string | null) => void;
}) {
  const { business } = useBusiness();
  const day = (iso: string) =>
    new Intl.DateTimeFormat('es-GT', { timeZone: business.timezone, dateStyle: 'medium' }).format(
      new Date(iso),
    );
  const short = item.minQuantity > 0 && item.quantity < item.minQuantity;
  return (
    <li className="flex flex-col gap-2 py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex items-baseline gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex flex-1 flex-col">
          <span className="font-display text-xl">{item.name}</span>
          <span className="text-sm text-ink-soft">
            {item.lastCountAt ? `Contado el ${day(item.lastCountAt)}` : 'Sin contar todavía'}
            {short && <span className="text-danger">, bajo el mínimo de {item.minQuantity}</span>}
          </span>
          <CostLine item={item} />
        </span>
        <span className="flex flex-col items-end">
          <span
            className={`font-display text-3xl tabular-nums ${item.quantity < 0 ? 'text-danger' : ''}`}
          >
            {item.quantity}
          </span>
          {item.unit !== 'unidad' && (
            <span className="text-sm text-ink-soft">{unitName(item.unit, item.quantity)}</span>
          )}
        </span>
      </button>
      {item.quantity < 0 && (
        <p className="text-sm text-danger">
          Salió más de lo anotado como comprado: falta anotar una compra o contar.
        </p>
      )}
      {open && <ItemPanel item={item} tabs={tabs} onDone={onDone} />}
    </li>
  );
}

/** Existencias: bebidas de reventa e insumos; compras, mermas, conteos, cierre y reporte. */
export function StockScreen() {
  const { api } = useAuth();
  const session = useSession();
  const shop = useIsShop();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { data, error, reload } = useResource('stock:items', (signal) =>
    api.get<StockItemView[]>('/api/stock/items', { signal }),
  );
  const actions: StockAction[] = [
    ...(can(session, 'stock.record') ? (['purchase', 'waste'] as const) : []),
    ...(can(session, 'stock.count') ? (['count'] as const) : []),
  ];
  const tabs: PanelTab[] = [
    ...actions,
    'history',
    ...(can(session, 'stock.manage') ? (['settings'] as const) : []),
  ];
  const owner = can(session, 'core.catalog.manage');
  const done = (text: string | null) => {
    setOpen(null);
    setAdding(false);
    setMessage(text);
    if (text) reload();
  };

  return (
    <section
      aria-labelledby="stock-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to={owner ? '/negocio' : '/caja'} label={owner ? 'Negocio' : 'Caja'} />
      <MenuHeading
        id="stock-title"
        title={shop ? 'Inventario' : 'Existencias'}
        note={
          shop
            ? 'Cuánto hay de cada producto. Las cajas se anotan en Registrar caja.'
            : can(session, 'stock.count')
              ? `Tu semana cierra el ${weekCloseDay(session)}.`
              : 'Compras y mermas de bebidas e insumos.'
        }
      />
      {['stock.count', 'stock.costs', REQUEST_PERMISSION].some((p) => can(session, p)) && (
        <nav aria-label="Existencias" className="flex flex-wrap gap-2">
          {shop && can(session, 'stock.record') && (
            <Link to="/negocio/compras" className={linkClass}>
              Registrar caja
            </Link>
          )}
          {can(session, REQUEST_PERMISSION) && (
            <Link to={WAREHOUSE_PATH} className={linkClass}>
              Bodega
            </Link>
          )}
          {!shop && can(session, 'stock.count') && (
            <Link to="/negocio/existencias/cierre" className={linkClass}>
              Cerrar la semana
            </Link>
          )}
          {can(session, 'stock.costs') && (
            <Link to="/negocio/existencias/reporte" className={linkClass}>
              Reporte y lista de compras
            </Link>
          )}
        </nav>
      )}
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
      {data?.length === 0 && (
        <p className="text-ink-soft">
          {shop
            ? 'Todavía no hay productos con inventario. Registra una caja o marca Llevar existencias en un producto.'
            : 'Todavía no llevas nada. Marca Llevar existencias en un producto (Negocio, Productos) o agrega un insumo.'}
        </p>
      )}
      {stockSections(data ?? []).map(({ title, items }) => {
        return (
          <div key={title} className="flex flex-col">
            <h2 className="mt-2 border-b border-accent pb-1 font-display text-2xl text-accent">
              {title}
            </h2>
            <ul className="flex flex-col divide-y divide-sand">
              {items.map((item) => {
                const key = `${item.kind}:${item.id}`;
                return (
                  <ItemRow
                    key={key}
                    item={item}
                    open={open === key}
                    tabs={tabs}
                    onToggle={() => {
                      setMessage(null);
                      setOpen(open === key ? null : key);
                    }}
                    onDone={done}
                  />
                );
              })}
            </ul>
          </div>
        );
      })}
      {!shop &&
        can(session, 'stock.manage') &&
        (adding ? (
          <NewSupplyForm onDone={done} />
        ) : (
          <Button variant="secondary" className="w-fit" onClick={() => setAdding(true)}>
            Agregar insumo
          </Button>
        ))}
    </section>
  );
}
