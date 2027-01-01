import type { ProductView } from '@/contract';
import type { OrderDetailView } from '@/contract/counter';
import { Field, MenuHeading, ThumbBar, ThumbButton, formatMoney } from '@/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';
import { can } from '../../layout/nav';
import { CartLines, Closing, CustomerFields, ProductPicker, SectionTitle } from './new-order-parts';
import { addProduct, buildOrder, emptyDraft, orderTotals, type OrderDraft } from './order-logic';

/** Pedido nuevo en una sola pantalla: productos, clienta y cómo queda (entregado o apartado, pago). */
export function NewOrder() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const session = useSession();
  const navigate = useNavigate();
  const canDiscount = can(session, 'counter.discount');
  const [draft, setDraft] = useState<OrderDraft>(emptyDraft());
  const [tried, setTried] = useState(false);
  const { data: products = [] } = useResource('products', (signal) =>
    api.get<ProductView[]>('/api/core/products', { signal }),
  );
  const set = (patch: Partial<OrderDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const totals = orderTotals(draft, products);
  const { body, error } = buildOrder(draft, products);
  const save = useAction(async () => {
    if (!body) return;
    const created = await api.post<OrderDetailView>('/api/counter/orders', body);
    navigate(`/pedidos/${created.id}`, { replace: true });
  });
  const money = (v: string) => formatMoney(v, business.currency);

  return (
    <section
      aria-labelledby="new-order-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5"
    >
      <BackLink to="/pedidos" label="Pedidos" />
      <MenuHeading id="new-order-title" title="Pedido nuevo" />

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <div className="flex flex-col gap-3">
          <SectionTitle>Productos</SectionTitle>
          <ProductPicker
            products={products}
            lines={draft.lines}
            onAdd={(id) => set({ lines: addProduct(draft.lines, id) })}
          />
        </div>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <SectionTitle>Lleva</SectionTitle>
            {draft.lines.length === 0 ? (
              <p className="text-ink-soft">Toca un producto para agregarlo.</p>
            ) : (
              <CartLines
                lines={draft.lines}
                products={products}
                canDiscount={canDiscount}
                onChange={(lines) => set({ lines })}
              />
            )}
            {canDiscount && draft.lines.length > 0 && (
              <Field
                label="Descuento a todo el pedido (monto)"
                inputMode="decimal"
                placeholder="0"
                value={draft.discount}
                onChange={(e) => set({ discount: e.target.value })}
              />
            )}
            <dl className="flex flex-col gap-1 pt-2 tabular-nums">
              {totals.discount !== '0.00' && (
                <div className="flex justify-between text-sm text-ink-soft">
                  <dt>Descuentos</dt>
                  <dd>− {money(totals.discount)}</dd>
                </div>
              )}
              <div className="flex items-baseline justify-between">
                <dt className="font-brand text-2xl italic">Total</dt>
                <dd className="text-2xl font-bold">{money(totals.total)}</dd>
              </div>
            </dl>
          </div>
          <div className="flex flex-col gap-3">
            <SectionTitle>Clienta</SectionTitle>
            <CustomerFields draft={draft} onChange={set} />
          </div>
          <div className="flex flex-col gap-3">
            <SectionTitle>Cómo queda</SectionTitle>
            <Closing draft={draft} onChange={set} />
          </div>
        </div>
      </div>

      {(save.error || (tried && error)) && (
        <p role="alert" className="font-bold text-danger">
          {save.error ?? error}
        </p>
      )}
      <ThumbBar>
        <ThumbButton
          strong
          disabled={save.pending}
          onClick={() => {
            setTried(true);
            if (body) void save.run();
          }}
        >
          {save.pending ? 'Guardando…' : `Guardar pedido · ${money(totals.total)}`}
        </ThumbButton>
      </ThumbBar>
    </section>
  );
}
