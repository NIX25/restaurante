import type { ExpenseCategoryView, ProductView } from '@/contract';
import { Button, Field, MenuHeading, SelectField, ThumbBar, ThumbButton, formatMoney } from '@/ui';
import { useState } from 'react';
import { useAction } from '../../../api/use-action';
import { useResource } from '../../../api/use-resource';
import { useAuth } from '../../../auth/auth-provider';
import { useBusiness } from '../../../boot/contexts';
import { splitBoxCost } from '@/domain/box-cost';
import { formatCents, toCents } from '@/domain/money';
import { BackLink } from '../../../layout/BackLink';
import { parseMoneyInput } from '../../cash/money-input';
import { CategorySelect } from '../category-select';

interface BoxLine {
  key: number;
  mode: 'existing' | 'new';
  productId: string;
  name: string;
  price: string;
  categoryId: string;
  quantity: string;
  unitCost: string;
}

interface BoxResult {
  total: string;
  lines: { name: string; quantity: number; unitCost: string }[];
}

let nextKey = 1;
const newLine = (mode: BoxLine['mode']): BoxLine => ({
  key: nextKey++,
  mode,
  productId: '',
  name: '',
  price: '',
  categoryId: '',
  quantity: '1',
  unitCost: '',
});

const units = (raw: string) => (/^\d{1,5}$/.test(raw.trim()) ? Number(raw) : 0);

function LineEditor({
  line,
  products,
  preview,
  onChange,
  onRemove,
}: {
  line: BoxLine;
  products: readonly ProductView[];
  preview: { unitCost: string; margin: string | null } | null;
  onChange: (patch: Partial<BoxLine>) => void;
  onRemove: () => void;
}) {
  const { business } = useBusiness();
  return (
    <li className="flex flex-col gap-3 border-b border-sand py-3">
      {line.mode === 'existing' ? (
        <SelectField
          label="Producto"
          options={[
            { value: '', label: 'Elige un producto' },
            ...products
              .filter((p) => p.active && !p.isCombo)
              .map((p) => ({ value: p.id, label: p.name })),
          ]}
          value={line.productId}
          onChange={(e) => onChange({ productId: e.target.value })}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="Producto nuevo"
            maxLength={80}
            value={line.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          <Field
            label="Precio de venta"
            inputMode="decimal"
            value={line.price}
            onChange={(e) => onChange({ price: e.target.value })}
          />
          <div className="md:col-span-2">
            <CategorySelect
              value={line.categoryId}
              onChange={(categoryId) => onChange({ categoryId })}
            />
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Cuántas venían"
          inputMode="numeric"
          value={line.quantity}
          onChange={(e) => onChange({ quantity: e.target.value })}
        />
        <Field
          label="Costo por unidad"
          inputMode="decimal"
          placeholder="Si lo sabes"
          value={line.unitCost}
          onChange={(e) => onChange({ unitCost: e.target.value })}
        />
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-ink-soft">
          {preview
            ? `Te cuesta ${formatMoney(preview.unitCost, business.currency)} cada una${preview.margin ? `; ganas ${formatMoney(preview.margin, business.currency)}` : ''}.`
            : 'Completa el producto y la cantidad para ver su costo.'}
        </span>
        <Button variant="quiet" onClick={onRemove}>
          Quitar
        </Button>
      </div>
    </li>
  );
}

/** Registrar caja: lo que costó, lo que traía y, para cada producto, cuánto cuesta y cuánto se gana. */
export function BoxPurchase() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const [supplier, setSupplier] = useState('');
  const [total, setTotal] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lines, setLines] = useState<BoxLine[]>([newLine('existing')]);
  const [result, setResult] = useState<BoxResult | null>(null);
  const products = useResource('products', (signal) =>
    api.get<ProductView[]>('/api/core/products', { signal }),
  );
  const categories = useResource('expense-categories', (signal) =>
    api.get<ExpenseCategoryView[]>('/api/core/expense-categories', { signal }),
  );
  const active = (categories.data ?? []).filter((c) => c.active);
  const chosenCategory =
    categoryId || (active.find((c) => c.name === 'Mercadería') ?? active[0])?.id || '';
  const totalMoney = parseMoneyInput(total);
  const priceOf = (l: BoxLine) =>
    l.mode === 'new'
      ? parseMoneyInput(l.price)
      : (products.data?.find((p) => p.id === l.productId)?.price ?? null);
  const ready = (l: BoxLine) =>
    units(l.quantity) > 0 &&
    priceOf(l) !== null &&
    (l.mode === 'new' ? !!l.name.trim() && !!l.categoryId : !!l.productId);
  const split =
    totalMoney && lines.length > 0 && lines.every(ready)
      ? splitBoxCost(
          toCents(totalMoney),
          lines.map((l) => ({
            quantity: units(l.quantity),
            priceCents: toCents(priceOf(l) ?? '0'),
            knownUnitCostCents:
              l.unitCost.trim() && parseMoneyInput(l.unitCost)
                ? toCents(parseMoneyInput(l.unitCost) ?? '0')
                : null,
          })),
        )
      : null;
  const preview = (i: number) => {
    if (!split?.ok) return null;
    const l = lines[i] as BoxLine;
    const unitCents = Math.round((split.lineCostCents[i] ?? 0) / units(l.quantity));
    const price = toCents(priceOf(l) ?? '0');
    return {
      unitCost: formatCents(unitCents),
      margin: price > 0 ? formatCents(price - unitCents) : null,
    };
  };
  const save = useAction(async () => {
    const created = await api.post<BoxResult>('/api/stock/boxes', {
      ...(supplier.trim() ? { supplier: supplier.trim() } : {}),
      total: totalMoney,
      categoryId: chosenCategory,
      lines: lines.map((l) => ({
        ...(l.mode === 'existing'
          ? { productId: l.productId }
          : {
              newProduct: {
                name: l.name.trim(),
                price: parseMoneyInput(l.price),
                categoryId: l.categoryId,
              },
            }),
        quantity: units(l.quantity),
        ...(l.unitCost.trim() ? { unitCost: parseMoneyInput(l.unitCost) } : {}),
      })),
    });
    setResult(created);
    setLines([newLine('existing')]);
    setTotal('');
    setSupplier('');
    products.reload();
  });
  const setLine = (key: number, patch: Partial<BoxLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const problem =
    split && !split.ok
      ? split.reason === 'known_exceeds_total'
        ? 'Los costos que anotaste suman más que lo que pagaste por la caja.'
        : 'Si anotas el costo de todos, tienen que sumar lo que pagaste.'
      : null;

  return (
    <section
      aria-labelledby="box-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading
        id="box-title"
        title="Registrar caja"
        note="Lo que pagaste se reparte entre lo que traía, según su precio de venta."
      />
      {result && (
        <div
          role="status"
          className="flex flex-col gap-1 border-l-2 border-accent bg-sand/60 p-3 text-sm"
        >
          <span className="font-bold">
            Caja guardada: {formatMoney(result.total, business.currency)} en gastos y todo en el
            inventario.
          </span>
          {result.lines.map((l) => (
            <span key={l.name}>
              {l.quantity} × {l.name}: {formatMoney(l.unitCost, business.currency)} cada una
            </span>
          ))}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <Field
          label="Cuánto pagaste por la caja"
          inputMode="decimal"
          value={total}
          onChange={(e) => setTotal(e.target.value)}
        />
        <Field
          label="Proveedor (opcional)"
          maxLength={80}
          value={supplier}
          onChange={(e) => setSupplier(e.target.value)}
        />
        <SelectField
          className="md:col-span-2"
          label="Se anota en gastos como"
          options={active.map((c) => ({ value: c.id, label: c.name }))}
          value={chosenCategory}
          onChange={(e) => setCategoryId(e.target.value)}
        />
      </div>
      <h2 className="border-b border-sand pb-1 font-display text-xl">Lo que traía</h2>
      <ul className="flex flex-col">
        {lines.map((l, i) => (
          <LineEditor
            key={l.key}
            line={l}
            products={products.data ?? []}
            preview={preview(i)}
            onChange={(patch) => setLine(l.key, patch)}
            onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
          />
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => setLines((ls) => [...ls, newLine('existing')])}>
          + De mi catálogo
        </Button>
        <Button variant="secondary" onClick={() => setLines((ls) => [...ls, newLine('new')])}>
          + Producto nuevo
        </Button>
      </div>
      {(problem ?? save.error) && (
        <p role="alert" className="font-bold text-danger">
          {problem ?? save.error}
        </p>
      )}
      <ThumbBar>
        <ThumbButton
          strong
          disabled={!split?.ok || !chosenCategory || save.pending}
          onClick={() => void save.run()}
        >
          {save.pending
            ? 'Guardando…'
            : `Guardar caja${totalMoney ? ` · ${formatMoney(totalMoney, business.currency)}` : ''}`}
        </ThumbButton>
      </ThumbBar>
    </section>
  );
}
