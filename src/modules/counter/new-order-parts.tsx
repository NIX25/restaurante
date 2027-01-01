import type { ProductView } from '@/contract';
import type { PaymentMethod } from '@/contract/counter';
import { Field, formatMoney } from '@/ui';
import { useMemo, useState } from 'react';
import { useBusiness } from '../../boot/contexts';
import { productGroups } from '../../screens/tab/product-groups';
import type { CartLine, OrderDraft, PayChoice } from './order-logic';

const pill = (on: boolean) =>
  'min-h-11 shrink-0 rounded-md px-4 text-sm font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-accent ' +
  (on ? 'bg-ink text-paper' : 'border border-bark text-ink');

export function SectionTitle({ children }: { children: string }) {
  return <h2 className="border-b border-sand pb-1 font-display text-xl">{children}</h2>;
}

/** Buscar o elegir por categoría; tocar suma uno. */
export function ProductPicker({
  products,
  lines,
  onAdd,
}: {
  products: readonly ProductView[];
  lines: readonly CartLine[];
  onAdd: (productId: string) => void;
}) {
  const { business } = useBusiness();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const groups = useMemo(() => productGroups(products, query), [products, query]);
  const active = groups.some((g) => g.id === group) ? group : (groups[0]?.id ?? '');
  const visible = query.trim()
    ? groups.flatMap((g) => g.products)
    : (groups.find((g) => g.id === active)?.products ?? []);
  const count = (id: string) => lines.find((l) => l.productId === id)?.quantity ?? 0;
  return (
    <div className="flex flex-col gap-3">
      <Field
        label="Buscar producto o tono"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!query.trim() && groups.length > 1 && (
        <div
          role="group"
          aria-label="Categoría"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0"
        >
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={g.id === active}
              onClick={() => setGroup(g.id)}
              className={pill(g.id === active)}
            >
              {g.label}
            </button>
          ))}
        </div>
      )}
      <ul className="flex flex-col">
        {visible.map((p) => (
          <li key={p.id} className="border-b border-sand">
            <button
              type="button"
              onClick={() => onAdd(p.id)}
              className={`flex min-h-14 w-full items-center gap-3 px-2 text-left focus-visible:outline-2 focus-visible:outline-accent ${count(p.id) ? 'bg-sand' : ''}`}
            >
              <span className="min-w-0 flex-1 font-bold">{p.name}</span>
              <span className="font-bold text-accent tabular-nums">
                {formatMoney(p.price, business.currency)}
              </span>
              <span
                aria-label={count(p.id) ? `${count(p.id)} en el pedido` : `Agregar ${p.name}`}
                className={`inline-flex size-11 items-center justify-center rounded-md font-bold ${count(p.id) ? 'bg-ink text-paper' : 'border border-bark'}`}
              >
                {count(p.id) || '+'}
              </span>
            </button>
          </li>
        ))}
        {visible.length === 0 && (
          <li className="py-4 text-center text-ink-soft">No hay productos con ese nombre.</li>
        )}
      </ul>
    </div>
  );
}

/** Lo que lleva: cantidad y, si puede, descuento por producto. */
export function CartLines({
  lines,
  products,
  canDiscount,
  onChange,
}: {
  lines: readonly CartLine[];
  products: readonly ProductView[];
  canDiscount: boolean;
  onChange: (lines: CartLine[]) => void;
}) {
  const { business } = useBusiness();
  const set = (id: string, patch: Partial<CartLine>) =>
    onChange(
      lines.map((l) => (l.productId === id ? { ...l, ...patch } : l)).filter((l) => l.quantity > 0),
    );
  return (
    <ul className="flex flex-col">
      {lines.map((l) => {
        const p = products.find((x) => x.id === l.productId);
        return (
          <li key={l.productId} className="flex flex-col gap-2 border-b border-sand py-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 font-bold">{p?.name}</span>
              <span className="text-sm text-ink-soft tabular-nums">
                {p ? formatMoney(p.price, business.currency) : ''}
              </span>
              <button
                type="button"
                aria-label={`Uno menos de ${p?.name}`}
                className="size-11 rounded-md border border-bark font-bold"
                onClick={() => set(l.productId, { quantity: l.quantity - 1 })}
              >
                −
              </button>
              <span className="w-6 text-center font-bold tabular-nums">{l.quantity}</span>
              <button
                type="button"
                aria-label={`Uno más de ${p?.name}`}
                className="size-11 rounded-md border border-bark font-bold"
                onClick={() => set(l.productId, { quantity: Math.min(99, l.quantity + 1) })}
              >
                +
              </button>
            </div>
            {canDiscount && (
              <Field
                label="Descuento (monto)"
                inputMode="decimal"
                placeholder="0"
                value={l.discount}
                onChange={(e) => set(l.productId, { discount: e.target.value })}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Nombre, teléfono, dirección, para cuándo y una nota: todo opcional. */
export function CustomerFields({
  draft,
  onChange,
}: {
  draft: OrderDraft;
  onChange: (patch: Partial<OrderDraft>) => void;
}) {
  const setCustomer = (patch: Partial<OrderDraft['customer']>) =>
    onChange({ customer: { ...draft.customer, ...patch } });
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Field
        label="Nombre"
        autoComplete="off"
        maxLength={60}
        value={draft.customer.name}
        onChange={(e) => setCustomer({ name: e.target.value })}
      />
      <Field
        label="Teléfono"
        type="tel"
        inputMode="tel"
        maxLength={30}
        value={draft.customer.phone}
        onChange={(e) => setCustomer({ phone: e.target.value })}
      />
      <Field
        className="md:col-span-2"
        label="Dirección de entrega"
        maxLength={200}
        value={draft.customer.address}
        onChange={(e) => setCustomer({ address: e.target.value })}
      />
      <Field
        label="Para cuándo"
        type="date"
        value={draft.deliverOn}
        onChange={(e) => onChange({ deliverOn: e.target.value })}
      />
      <Field
        label="Nota"
        maxLength={300}
        value={draft.note}
        onChange={(e) => onChange({ note: e.target.value })}
      />
    </div>
  );
}

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'transfer', label: 'Transferencia' },
];

/** ¿Se lo llevó? ¿Pagó todo, dio anticipo o aún no paga? */
export function Closing({
  draft,
  onChange,
}: {
  draft: OrderDraft;
  onChange: (patch: Partial<OrderDraft>) => void;
}) {
  const pays: { value: PayChoice; label: string }[] = [
    { value: 'full', label: 'Pagó todo' },
    { value: 'partial', label: 'Dio anticipo' },
    { value: 'none', label: draft.delivered ? 'Paga después' : 'Sin anticipo' },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Entrega" className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={draft.delivered}
          className={pill(draft.delivered)}
          onClick={() => onChange({ delivered: true })}
        >
          Entregado ahora
        </button>
        <button
          type="button"
          aria-pressed={!draft.delivered}
          className={pill(!draft.delivered)}
          onClick={() => onChange({ delivered: false })}
        >
          Apartado
        </button>
      </div>
      <div role="group" aria-label="Pago" className="grid grid-cols-3 gap-2">
        {pays.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={draft.pay === p.value}
            className={pill(draft.pay === p.value)}
            onClick={() => onChange({ pay: p.value })}
          >
            {p.label}
          </button>
        ))}
      </div>
      {draft.pay === 'partial' && (
        <Field
          label="Anticipo"
          inputMode="decimal"
          value={draft.amount}
          onChange={(e) => onChange({ amount: e.target.value })}
        />
      )}
      {draft.pay !== 'none' && (
        <div role="group" aria-label="Cómo pagó" className="grid grid-cols-2 gap-2">
          {METHODS.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={draft.method === m.value}
              className={pill(draft.method === m.value)}
              onClick={() => onChange({ method: m.value })}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
