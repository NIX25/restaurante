import type {
  StockCountView,
  StockItemView,
  StockMovementType,
  StockMovementView,
} from '@/contract/stock';
import { withUnit } from '@/contract/stock-units';
import { Button, Field, formatMoney } from '@/ui';
import { useState } from 'react';
import { errorMessage } from '../../../api/error-messages';
import { useAction } from '../../../api/use-action';
import { useResource } from '../../../api/use-resource';
import { useAuth } from '../../../auth/auth-provider';
import { useBusiness } from '../../../boot/contexts';
import { PurchaseForm, Choice } from './purchase-form';
import { ItemSettings } from './supply-form';
import {
  labelsFor,
  amountText,
  countSummary,
  itemPath,
  parseUnits,
  type StockAction,
} from './stock-form';
import { useIsShop } from '../../../boot/business-kind';

/** Lo que se puede hacer con un artículo, según los permisos de quien mira. */
export type PanelTab = StockAction | 'history' | 'settings';

const tabLabelsFor = (shop: boolean): Record<PanelTab, string> => ({
  purchase: labelsFor(shop).purchase.tab,
  waste: labelsFor(shop).waste.tab,
  count: labelsFor(shop).count.tab,
  history: 'Movimientos',
  settings: 'Ajustes',
});

const movementLabels: Record<StockMovementType, string> = {
  purchase: 'Compra',
  sale: 'Venta',
  waste: 'Merma',
  count: 'Conteo',
  purchase_void: 'Compra anulada',
};

/** Merma o conteo: solo unidades y una nota. */
function UnitsForm({
  item,
  action,
  onDone,
}: {
  item: StockItemView;
  action: 'waste' | 'count';
  onDone: (message: string) => void;
}) {
  const { api } = useAuth();
  const [units, setUnits] = useState('');
  const [note, setNote] = useState('');
  const parsed = parseUnits(units, action);
  const shop = useIsShop();
  const labels = labelsFor(shop)[action];
  const save = useAction(async () => {
    if (parsed === null) return;
    const extra = note.trim() ? { note: note.trim() } : {};
    if (action === 'count') {
      const result = await api.post<StockCountView>(`${itemPath(item)}/count`, {
        counted: parsed,
        ...extra,
      });
      onDone(`${item.name}. ${countSummary(result.expected, result.counted)}`);
    } else {
      await api.post(`${itemPath(item)}/movements`, { type: 'waste', amount: parsed, ...extra });
      onDone(
        shop
          ? `${item.name}: ${amountText(parsed, item.unit)} como dañado o perdido.`
          : `${item.name}: merma de ${amountText(parsed, item.unit)} anotada.`,
      );
    }
  });

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save.run();
      }}
    >
      <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-3">
        <Field
          label={labels.field}
          inputMode="numeric"
          value={units}
          onChange={(e) => setUnits(e.target.value)}
          error={units && parsed === null ? 'Solo números enteros.' : undefined}
        />
        <Field
          label="Nota (opcional)"
          value={note}
          maxLength={200}
          placeholder={action === 'waste' ? 'Se quebró, se venció…' : ''}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {save.error && (
        <p role="alert" className="font-bold text-danger">
          {save.error}
        </p>
      )}
      <Button type="submit" disabled={save.pending || parsed === null}>
        {save.pending ? 'Guardando…' : labels.submit}
      </Button>
    </form>
  );
}

/** Confirma en la misma fila: sale lo que entró y su gasto deja de contar. */
function VoidPurchase({
  item,
  movement,
  onDone,
}: {
  item: StockItemView;
  movement: StockMovementView;
  onDone: (message: string) => void;
}) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const [asking, setAsking] = useState(false);
  const run = useAction(async () => {
    await api.post(`${itemPath(item)}/movements/${movement.id}/void`, {});
    onDone(`${item.name}: compra anulada.`);
  });
  if (!asking) {
    return (
      <Button variant="quiet" className="min-h-0 py-0 text-sm" onClick={() => setAsking(true)}>
        Anular
      </Button>
    );
  }
  const expense = movement.totalCost
    ? ` y su gasto de ${formatMoney(movement.totalCost, business.currency)}`
    : '';
  return (
    <div className="flex basis-full flex-col gap-2 bg-paper p-2">
      <p>
        ¿Anular esta compra? Se quitan {withUnit(movement.quantity, item.unit)}
        {expense}.
      </p>
      {run.error && (
        <p role="alert" className="font-bold text-danger">
          {run.error}
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={() => void run.run()} disabled={run.pending}>
          {run.pending ? 'Anulando…' : 'Sí, anular'}
        </Button>
        <Button variant="secondary" onClick={() => setAsking(false)} disabled={run.pending}>
          No
        </Button>
      </div>
    </div>
  );
}

/** Los últimos movimientos, el más reciente arriba. */
function History({ item, onDone }: { item: StockItemView; onDone: (message: string) => void }) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const shop = useIsShop();
  const { data, error } = useResource(`stock:history:${item.kind}:${item.id}`, (signal) =>
    api.get<StockMovementView[]>(`${itemPath(item)}/movements`, { signal }),
  );
  const when = (iso: string) =>
    new Intl.DateTimeFormat('es-GT', {
      timeZone: business.timezone,
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso));
  if (error !== undefined) {
    return (
      <p role="alert" className="font-bold text-danger">
        {errorMessage(error)}
      </p>
    );
  }
  if (!data) return <p className="text-ink-soft">Cargando…</p>;
  if (data.length === 0) return <p className="text-ink-soft">Todavía no hay movimientos.</p>;
  return (
    <ul className="flex flex-col divide-y divide-sand text-sm">
      {data.map((m) => (
        <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
          <span className="w-32 shrink-0 text-ink-soft tabular-nums">{when(m.occurredAt)}</span>
          <span className={`flex-1 ${m.voided ? 'text-ink-soft line-through' : ''}`}>
            {m.fromClosure
              ? 'Cierre de semana'
              : shop && m.type === 'waste'
                ? 'Dañado o perdido'
                : movementLabels[m.type]}
            {m.note ? <span className="text-ink-soft">: {m.note}</span> : null}
            {m.totalCost ? (
              <span className="text-ink-soft">
                {' '}
                por {formatMoney(m.totalCost, business.currency)}
              </span>
            ) : null}
          </span>
          {m.voided && <span className="text-xs font-bold uppercase text-ink-soft">Anulada</span>}
          <span
            className={`font-bold tabular-nums ${m.quantity < 0 ? 'text-danger' : ''} ${m.voided ? 'line-through' : ''}`}
          >
            {m.quantity > 0 ? '+' : ''}
            {m.quantity}
          </span>
          {m.voidable && <VoidPurchase item={item} movement={m} onDone={onDone} />}
        </li>
      ))}
    </ul>
  );
}

/** Se abre debajo de la fila del artículo. */
export function ItemPanel({
  item,
  tabs,
  onDone,
}: {
  item: StockItemView;
  tabs: readonly PanelTab[];
  onDone: (message: string | null) => void;
}) {
  const [tab, setTab] = useState<PanelTab>(tabs[0] ?? 'history');
  const tabLabels = tabLabelsFor(useIsShop());
  return (
    <div className="flex flex-col gap-3 border-l-2 border-accent bg-sand/60 p-3">
      <Choice
        label="Qué hacer"
        options={tabs.map((t) => ({ value: t, label: tabLabels[t] }))}
        value={tab}
        onChange={setTab}
      />
      {tab === 'purchase' && <PurchaseForm item={item} onDone={onDone} />}
      {(tab === 'waste' || tab === 'count') && (
        <UnitsForm key={tab} item={item} action={tab} onDone={onDone} />
      )}
      {tab === 'history' && <History item={item} onDone={onDone} />}
      {tab === 'settings' && <ItemSettings item={item} onDone={onDone} />}
    </div>
  );
}
