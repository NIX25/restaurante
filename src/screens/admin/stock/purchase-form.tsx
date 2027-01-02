import type { ExpenseCategoryView } from '@/contract';
import type { StockItemRef } from '@/contract/stock';
import { unitName } from '@/contract/stock-units';
import { Button, Field, SelectField, formatMoney } from '@/ui';
import { useState } from 'react';
import { useAction } from '../../../api/use-action';
import { useResource } from '../../../api/use-resource';
import { useAuth } from '../../../auth/auth-provider';
import { useBusiness, useSession } from '../../../boot/contexts';
import { can } from '../../../layout/nav';
import {
  amountText,
  eachText,
  emptyPurchase,
  itemPath,
  purchasePreview,
  validatePurchase,
  type PurchaseDraft,
  type PurchaseMode,
} from './stock-form';
import { useIsShop } from '../../../boot/business-kind';

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const modes: { value: PurchaseMode; label: string }[] = [
  { value: 'pack', label: 'Por paquete' },
  { value: 'unit', label: 'Por unidad' },
];

/** Dos o más opciones excluyentes como botones (mismo trazo que Compra, Merma y Conteo). */
export function Choice<T extends string | boolean>({
  label,
  options,
  value,
  onChange,
  showLabel = false,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Muestra la etiqueta encima, como la de un campo (si no, solo la leen los lectores). */
  showLabel?: boolean;
}) {
  const group = (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={
            'min-h-11 min-w-24 flex-1 rounded-md px-2 font-bold focus-visible:outline-2 focus-visible:outline-accent ' +
            (o.value === value ? 'bg-ink text-paper' : 'border border-bark text-ink')
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
  if (!showLabel) return group;
  return (
    <div className="flex flex-col gap-1">
      <span aria-hidden="true" className="text-sm font-bold">
        {label}
      </span>
      {group}
    </div>
  );
}

/**
 * Compra con su precio: entra a existencias y queda como gasto en la categoría elegida. Con `request`
 * cierra esa solicitud de Bodega, y si llegó menos pregunta qué hacer con lo que faltó.
 */
export function PurchaseForm({
  item,
  request,
  onDone,
}: {
  item: StockItemRef;
  request?: { id: string; requestedQuantity: number };
  onDone: (message: string) => void;
}) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const session = useSession();
  const shop = useIsShop();
  const canUseStoredMoney = can(session, 'core.expenses.manage');
  const [draft, setDraft] = useState<PurchaseDraft>(() => ({
    ...emptyPurchase(!shop),
    ...(request ? { mode: 'unit', count: String(request.requestedQuantity) } : {}),
  }));
  const [keepRemaining, setKeepRemaining] = useState(true);
  const [tried, setTried] = useState(false);
  const { data: categories } = useResource('expense-categories', (signal) =>
    api.get<ExpenseCategoryView[]>('/api/core/expense-categories', { signal }),
  );
  const set = (patch: Partial<PurchaseDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const { body, errors } = validatePurchase(draft);
  const shown = tried ? errors : {};
  const preview = purchasePreview(draft);
  const missing = request && preview ? request.requestedQuantity - preview.units : 0;
  const money = (amount: string) => formatMoney(amount, business.currency);
  const save = useAction(async () => {
    if (!body || !preview) return;
    if (request) {
      await api.post(`/api/stock/requests/${request.id}/buy`, {
        ...body,
        keepRemaining: missing > 0 && keepRemaining,
      });
    } else {
      await api.post(`${itemPath(item)}/movements`, { type: 'purchase', ...body });
    }
    const amount = amountText(preview.units, item.unit);
    onDone(`${item.name}: compra de ${amount} por ${money(preview.total)} anotada.`);
  });
  const byPack = draft.mode === 'pack';

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (body) void save.run();
      }}
    >
      <Choice
        label="Cómo se compró"
        showLabel
        options={modes}
        value={draft.mode}
        onChange={(mode) => set({ mode })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={byPack ? 'Paquetes' : 'Unidades'}
          inputMode="numeric"
          value={draft.count}
          onChange={(e) => set({ count: e.target.value })}
          error={shown.count}
        />
        {byPack && (
          <Field
            label={
              item.unit === 'unidad'
                ? 'Trae cada uno'
                : `${capitalized(unitName(item.unit, 2))} en cada uno`
            }
            inputMode="numeric"
            placeholder="24"
            value={draft.unitsPerPack}
            onChange={(e) => set({ unitsPerPack: e.target.value })}
            error={shown.unitsPerPack}
          />
        )}
        <Field
          label={byPack ? 'Precio del paquete' : 'Precio de cada una'}
          className={byPack ? 'col-span-2' : ''}
          inputMode="decimal"
          value={draft.price}
          onChange={(e) => set({ price: e.target.value })}
          error={shown.price}
        />
      </div>
      {preview && (
        <p className="text-sm">
          Entran <strong>{amountText(preview.units, item.unit)}</strong> por{' '}
          <strong>{money(preview.total)}</strong>, {money(preview.perUnit)} {eachText(item.unit)}.
        </p>
      )}
      {missing > 0 && (
        <Choice
          label={`Pidieron ${amountText(request?.requestedQuantity ?? 0, item.unit)}: lo que falta (${missing})`}
          showLabel
          options={[
            { value: true, label: 'Sigue pendiente' },
            { value: false, label: 'Ya no hace falta' },
          ]}
          value={keepRemaining}
          onChange={setKeepRemaining}
        />
      )}
      <SelectField
        label="Gasto"
        options={[
          { value: '', label: 'Elige una categoría' },
          ...(categories ?? [])
            .filter((c) => c.active)
            .map((c) => ({ value: c.id, label: c.name })),
        ]}
        value={draft.categoryId}
        onChange={(e) => set({ categoryId: e.target.value })}
        error={shown.categoryId}
      />
      {shop ? null : canUseStoredMoney ? (
        <Choice
          label="Se pagó con"
          showLabel
          options={[
            { value: true, label: 'Caja de hoy' },
            { value: false, label: 'Dinero guardado' },
          ]}
          value={draft.paidFromDrawer}
          onChange={(paidFromDrawer) => set({ paidFromDrawer })}
        />
      ) : (
        <p className="text-sm text-ink-soft">Se paga con dinero de la caja de hoy.</p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Proveedor (opcional)"
          value={draft.supplier}
          maxLength={80}
          onChange={(e) => set({ supplier: e.target.value })}
        />
        <Field
          label="Nota (opcional)"
          value={draft.note}
          maxLength={200}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
      {save.error && (
        <p role="alert" className="font-bold text-danger">
          {save.error}
        </p>
      )}
      <Button type="submit" disabled={save.pending}>
        {save.pending ? 'Guardando…' : 'Anotar compra'}
      </Button>
    </form>
  );
}
