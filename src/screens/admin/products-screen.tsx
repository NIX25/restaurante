import type { AreaView, ProductView } from '@/contract';
import {
  Button,
  Field,
  MenuHeading,
  PriceLine,
  SelectField,
  ThumbBar,
  ThumbButton,
  formatMoney,
} from '@/ui';
import { useMemo, useState, type ReactNode } from 'react';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';
import { activeWebModules } from '../../modules/registry';
import { parseMoneyInput } from '../cash/money-input';
import { productGroups } from '../tab/product-groups';
import { CategorySelect } from './category-select';
import { ComboChoicesEditor } from './combo-choices-editor';
import { changes, emptyDraft, validateDraft, type ProductDraft } from './product-form';
import { useIsShop } from '../../boot/business-kind';

/** Con cocina y barra (módulo prep) cada producto dice quién lo prepara; una tienda no lo pregunta. */
function useNeedsArea(): boolean {
  return useSession().modules.includes('prep');
}

const areaOptions = (areas: readonly AreaView[]) =>
  areas.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }));

/** Solo con el módulo Existencias: el conteo es para bebidas de reventa, no para lo que se cocina. */
function TrackStockToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const session = useSession();
  if (!session.modules.includes('stock')) return null;
  return (
    <label className="flex min-h-11 items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-5 accent-accent"
      />
      <span className="flex flex-col">
        <span className="font-bold">Llevar existencias</span>
        <span className="text-ink-soft">
          Cada venta lo descuenta; las compras se anotan aparte.
        </span>
      </span>
    </label>
  );
}

/** "1 × Alitas, 5 Cervezas (Gallo o Cabro)": lo que trae un combo, fijo y a elegir. */
function comboDetail(combo: ProductView, all: readonly ProductView[]): string {
  const name = (id: string) => all.find((x) => x.id === id)?.name ?? '';
  return [
    ...combo.comboItems.map((c) => `${c.quantity} × ${name(c.productId)}`),
    ...combo.comboChoices.map(
      (c) => `${c.quantity} ${c.label} (${c.productIds.map(name).join(' o ')})`,
    ),
  ].join(', ');
}

/** Editar un producto existente: nombre, precio, categoría, área; quitar o volver a ofrecer. */
function ProductEditor({
  product,
  areas,
  onDone,
}: {
  product: ProductView;
  areas: readonly AreaView[];
  onDone: () => void;
}) {
  const { api } = useAuth();
  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(product.price);
  const needsArea = useNeedsArea();
  const shop = useIsShop();
  const [categoryId, setCategoryId] = useState(product.categoryId);
  const [areaId, setAreaId] = useState(product.areaId ?? '');
  const [trackStock, setTrackStock] = useState(product.trackStock);
  const parsed = parseMoneyInput(price);
  const save = useAction(async () => {
    const body = changes(
      {
        name: product.name,
        price: product.price,
        categoryId: product.categoryId,
        areaId: product.areaId,
        trackStock: product.trackStock,
      },
      {
        name: name.trim(),
        price: parsed ?? product.price,
        categoryId,
        ...(product.isCombo ? {} : { trackStock, ...(needsArea ? { areaId } : {}) }),
      },
    );
    if (Object.keys(body).length > 0) await api.patch(`/api/core/products/${product.id}`, body);
    onDone();
  });
  const toggle = useAction(async () => {
    await api.patch(`/api/core/products/${product.id}`, { active: !product.active });
    onDone();
  });
  const busy = save.pending || toggle.pending;

  return (
    <div className="flex flex-col gap-3 border-l-2 border-accent bg-sand/60 p-3">
      <Field label="Nombre" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <Field
        label="Precio"
        inputMode="decimal"
        value={price}
        onChange={(e) => setPrice(e.target.value)}
        error={parsed ? undefined : 'Escribe un precio como 35 o 35.50.'}
        hint={
          shop
            ? 'Los pedidos ya hechos conservan su precio.'
            : 'Las cuentas ya abiertas conservan el precio con que se pidió.'
        }
      />
      <div className="grid grid-cols-2 gap-3">
        <CategorySelect value={categoryId} onChange={setCategoryId} />
        {!product.isCombo && needsArea && (
          <SelectField
            label="Lo prepara"
            options={areaOptions(areas)}
            value={areaId}
            onChange={(e) => setAreaId(e.target.value)}
          />
        )}
      </div>
      {!product.isCombo && <TrackStockToggle checked={trackStock} onChange={setTrackStock} />}
      {product.isCombo && (
        <p className="text-sm text-ink-soft">
          Lo que trae un combo no se cambia: si cambia, crea un combo nuevo y quita este.
        </p>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Button variant="quiet" disabled={busy} onClick={() => void toggle.run()}>
          {product.active
            ? shop
              ? 'Ya no se vende'
              : 'Quitar del menú'
            : shop
              ? 'Volver a vender'
              : 'Volver a ofrecer'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onDone}>
          Cerrar
        </Button>
        <Button disabled={busy || !parsed || !name.trim()} onClick={() => void save.run()}>
          {save.pending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
      {(save.error ?? toggle.error) && (
        <p role="alert" className="font-bold text-danger">
          {save.error ?? toggle.error}
        </p>
      )}
    </div>
  );
}

/** Producto nuevo o combo nuevo. */
function NewProduct({
  products,
  areas,
  onDone,
}: {
  products: readonly ProductView[];
  areas: readonly AreaView[];
  onDone: () => void;
}) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const needsArea = useNeedsArea();
  const shop = useIsShop();
  const stock = useSession().modules.includes('stock');
  // En una tienda (existencias sin cocina) todo se cuenta: el conteo viene marcado.
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft('', stock && !needsArea));
  const [pick, setPick] = useState('');
  const [tried, setTried] = useState(false);
  const { body, errors } = validateDraft(draft, { needsArea, shop });
  const shown = tried ? errors : {};
  const options = products.filter((p) => p.active && !p.isCombo);
  const set = (patch: Partial<ProductDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const create = useAction(async () => {
    await api.post('/api/core/products', body);
    onDone();
  });

  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-bark p-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (body) void create.run();
      }}
    >
      <h2 className="font-display text-2xl italic">
        {draft.isCombo ? 'Combo nuevo' : 'Producto nuevo'}
      </h2>
      {/* Una tienda no vende combos. */}
      {!shop && (
        <div role="group" aria-label="Tipo" className="grid grid-cols-2 gap-2">
          {[false, true].map((isCombo) => (
            <button
              key={String(isCombo)}
              type="button"
              aria-pressed={draft.isCombo === isCombo}
              onClick={() => set({ isCombo })}
              className={
                'min-h-11 rounded-md font-bold focus-visible:outline-2 focus-visible:outline-accent ' +
                (draft.isCombo === isCombo ? 'bg-ink text-paper' : 'border border-bark text-ink')
              }
            >
              {isCombo ? 'Combo' : 'Producto'}
            </button>
          ))}
        </div>
      )}
      <Field
        label="Nombre"
        value={draft.name}
        maxLength={80}
        onChange={(e) => set({ name: e.target.value })}
        error={shown.name}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Precio"
          inputMode="decimal"
          value={draft.price}
          onChange={(e) => set({ price: e.target.value })}
          error={shown.price}
        />
        <CategorySelect
          value={draft.categoryId}
          onChange={(categoryId) => set({ categoryId })}
          error={shown.categoryId}
        />
      </div>
      {draft.isCombo ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <SelectField
              className="flex-1"
              label="Agregar al combo"
              options={[
                { value: '', label: 'Elige un producto' },
                ...options.map((p) => ({ value: p.id, label: p.name })),
              ]}
              value={pick}
              onChange={(e) => setPick(e.target.value)}
            />
            <Button
              variant="secondary"
              disabled={!pick}
              onClick={() => {
                const existing = draft.components.find((c) => c.productId === pick);
                set({
                  components: existing
                    ? draft.components.map((c) =>
                        c.productId === pick ? { ...c, quantity: Math.min(20, c.quantity + 1) } : c,
                      )
                    : [...draft.components, { productId: pick, quantity: 1 }],
                });
                setPick('');
              }}
            >
              Agregar
            </Button>
          </div>
          <ul className="flex flex-col divide-y divide-sand">
            {draft.components.map((c) => {
              const p = products.find((x) => x.id === c.productId);
              return (
                <li key={c.productId} className="flex items-center justify-between gap-2 py-1">
                  <span>
                    {c.quantity} × {p?.name}{' '}
                    <span className="text-sm text-ink-soft">
                      ({p ? formatMoney(p.price, business.currency) : ''} en el menú)
                    </span>
                  </span>
                  <Button
                    variant="quiet"
                    onClick={() =>
                      set({
                        components: draft.components.filter((x) => x.productId !== c.productId),
                      })
                    }
                  >
                    Quitar
                  </Button>
                </li>
              );
            })}
          </ul>
          {shown.components && <p className="text-sm font-bold text-danger">{shown.components}</p>}
          <ComboChoicesEditor
            choices={draft.choices}
            products={products}
            error={shown.choices}
            onChange={(choices) => set({ choices })}
          />
          {needsArea && (
            <p className="text-sm text-ink-soft">
              Cada producto del combo va a su área (las alitas a cocina, la cerveza a barra).
            </p>
          )}
        </div>
      ) : (
        needsArea && (
          <SelectField
            label="Lo prepara"
            options={[{ value: '', label: 'Elige un área' }, ...areaOptions(areas)]}
            value={draft.areaId}
            onChange={(e) => set({ areaId: e.target.value })}
            error={shown.areaId}
          />
        )
      )}
      {!draft.isCombo && (
        <TrackStockToggle
          checked={draft.trackStock}
          onChange={(trackStock) => set({ trackStock })}
        />
      )}
      {create.error && (
        <p role="alert" className="font-bold text-danger">
          {create.error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onDone} disabled={create.pending}>
          Cancelar
        </Button>
        <Button type="submit" disabled={create.pending}>
          {create.pending ? 'Guardando…' : draft.isCombo ? 'Crear combo' : 'Crear producto'}
        </Button>
      </div>
    </form>
  );
}

/** Catálogo del dueño: precios, productos nuevos, quitar y volver a ofrecer (regla 6: nada se borra). */
export function ProductsScreen() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const modules = activeWebModules(useSession().modules);
  const shop = useIsShop();
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const products = useResource('admin:products', (signal) =>
    api.get<ProductView[]>('/api/core/products?active=all', { signal }),
  );
  const areas = useResource('admin:areas', (signal) =>
    api.get<AreaView[]>('/api/core/areas', { signal }),
  );
  const all = useMemo(() => products.data ?? [], [products.data]);
  const groups = productGroups(all, query, !showInactive);
  const activeCount = all.filter((p) => p.active).length;
  const reload = () => {
    setEditing(null);
    setCreating(false);
    products.reload();
  };

  return (
    <section
      aria-labelledby="products-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading
        id="products-title"
        title="Productos"
        note={products.data ? `${activeCount} ${shop ? 'a la venta' : 'en el menú'}` : 'Cargando…'}
      />

      {creating && areas.data && <NewProduct products={all} areas={areas.data} onDone={reload} />}

      <Field
        label="Buscar"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div role="group" aria-label="Mostrar" className="grid grid-cols-2 gap-2">
        {[false, true].map((inactive) => (
          <button
            key={String(inactive)}
            type="button"
            aria-pressed={showInactive === inactive}
            onClick={() => setShowInactive(inactive)}
            className={
              'min-h-11 rounded-md text-sm font-bold focus-visible:outline-2 focus-visible:outline-accent ' +
              (showInactive === inactive ? 'bg-ink text-paper' : 'border border-bark text-ink')
            }
          >
            {inactive
              ? shop
                ? 'Ya no se venden'
                : 'Quitados del menú'
              : shop
                ? 'A la venta'
                : 'En el menú'}
          </button>
        ))}
      </div>

      {products.error ? (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(products.error)}
        </p>
      ) : (
        modules.reduceRight<ReactNode>(
          (inner, m) =>
            m.ProductsProvider ? (
              <m.ProductsProvider key={m.id}>{inner}</m.ProductsProvider>
            ) : (
              inner
            ),
          groups.map((group) =>
            group.products.length === 0 ? null : (
              <section key={group.id} aria-labelledby={`g-${group.id}`} className="flex flex-col">
                <h2
                  id={`g-${group.id}`}
                  className="border-b border-sand pb-1 font-display text-2xl italic"
                >
                  {group.label}
                </h2>
                <ul className="flex flex-col">
                  {group.products.map((p) => (
                    <li key={p.id} className="flex flex-col gap-2 border-b border-sand py-2">
                      <button
                        type="button"
                        aria-expanded={editing === p.id}
                        onClick={() => setEditing(editing === p.id ? null : p.id)}
                        className="w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <PriceLine
                          name={p.name}
                          price={formatMoney(p.price, business.currency)}
                          voided={!p.active}
                          {...(p.isCombo
                            ? {
                                detail: comboDetail(p, all),
                              }
                            : {})}
                        />
                        {modules.map((m) =>
                          m.ProductSlot ? <m.ProductSlot key={m.id} productId={p.id} /> : null,
                        )}
                      </button>
                      {editing === p.id && areas.data && (
                        <ProductEditor product={p} areas={areas.data} onDone={reload} />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ),
          ),
        )
      )}

      {!creating && editing === null && (
        <ThumbBar>
          <ThumbButton strong onClick={() => setCreating(true)}>
            Producto nuevo
          </ThumbButton>
        </ThumbBar>
      )}
    </section>
  );
}
