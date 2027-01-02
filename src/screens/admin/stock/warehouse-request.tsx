import type {
  PurchaseRequestView,
  SupplyUnit,
  WarehouseItemView,
  WarehouseView,
} from '@/contract/stock';
import { withUnit } from '@/contract/stock-units';
import { Button, Field, SelectField } from '@/ui';
import { useRef, useState } from 'react';
import { useAction } from '../../../api/use-action';
import { useAuth } from '../../../auth/auth-provider';
import { parseUnits, stockSections } from './stock-form';
import { unitOptions } from './supply-form';
import { closestItems, similarItems } from './warehouse';

type Done = (message: string) => void;

const fieldGrid = 'grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-3';

/** Cantidad y nota de lo que se pide; el cuerpo sale de `target` (artículo de la lista o nuevo). */
function RequestForm({
  target,
  name,
  unit,
  quantity: initial,
  note: initialNote = '',
  submit,
  onDone,
}: {
  target: { kind: string; id: string } | { newSupply: { name: string; unit: SupplyUnit } };
  name: string;
  unit: SupplyUnit;
  quantity: number;
  note?: string;
  submit: string;
  onDone: Done;
}) {
  const { api } = useAuth();
  const [quantity, setQuantity] = useState(initial > 0 ? String(initial) : '');
  const [note, setNote] = useState(initialNote);
  const parsed = parseUnits(quantity, 'purchase');
  const save = useAction(async () => {
    if (parsed === null) return;
    await api.post('/api/stock/requests', {
      ...target,
      quantity: parsed,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    onDone(`${name}: ${withUnit(parsed, unit)} en la lista de compras.`);
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save.run();
      }}
    >
      <div className={fieldGrid}>
        <Field
          label="Cuánto hace falta"
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          error={quantity && parsed === null ? 'Un número entero, de 1 a 10 000.' : undefined}
        />
        <Field
          label="Nota (opcional)"
          value={note}
          maxLength={200}
          placeholder="Marca, tamaño…"
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {save.error && (
        <p role="alert" className="font-bold text-danger">
          {save.error}
        </p>
      )}
      <Button type="submit" disabled={save.pending || parsed === null || !name}>
        {save.pending ? 'Guardando…' : submit}
      </Button>
    </form>
  );
}

function ItemRow({
  item,
  request,
  open,
  onToggle,
  onDone,
}: {
  item: WarehouseItemView;
  request: PurchaseRequestView | undefined;
  open: boolean;
  onToggle: () => void;
  onDone: Done;
}) {
  return (
    <li className="flex flex-col gap-2 py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-11 items-baseline gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex flex-1 flex-col">
          <span className="font-display text-xl">{item.name}</span>
          <span className="text-sm text-ink-soft">
            Hay {withUnit(item.quantity, item.unit)}
            {item.suggested > 0 && (
              <span className="text-danger">, faltan {item.suggested} para el mínimo</span>
            )}
          </span>
        </span>
        <span className={`font-bold ${request ? 'tabular-nums' : 'text-accent'}`}>
          {request ? `Pedido: ${request.requestedQuantity}` : 'Pedir'}
        </span>
      </button>
      {open && (
        <div className="border-l-2 border-accent bg-sand/60 p-3">
          <RequestForm
            target={{ kind: item.kind, id: item.id }}
            name={item.name}
            unit={item.unit}
            quantity={request?.requestedQuantity ?? item.suggested}
            note={request?.note ?? ''}
            submit={request ? 'Cambiar pedido' : 'Pedir'}
            onDone={onDone}
          />
        </div>
      )}
    </li>
  );
}

/** Lo que nadie ha agregado todavía: nace como insumo con existencia 0. */
function NewItem({
  items,
  initialName,
  onPick,
  onDone,
}: {
  items: readonly WarehouseItemView[];
  initialName: string;
  /** Era uno que ya existía: se pide ese. */
  onPick: (item: WarehouseItemView) => void;
  onDone: Done;
}) {
  const [name, setName] = useState(initialName);
  const [unit, setUnit] = useState<SupplyUnit>('unidad');
  const similar = similarItems(items, name);
  return (
    <div className="flex flex-col gap-3 rounded-md border border-bark p-4">
      <h2 className="font-display text-2xl italic">No está en la lista</h2>
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Nombre"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
        <SelectField
          label="Se cuenta por"
          options={unitOptions}
          value={unit}
          onChange={(e) => setUnit(e.target.value as SupplyUnit)}
        />
      </div>
      {similar.length > 0 && (
        <div role="status" className="flex flex-col gap-2 border-l-2 border-danger pl-3">
          <p className="text-sm">Ya hay algo parecido. Si es lo mismo, tócalo para pedirlo:</p>
          <div className="flex flex-wrap gap-2">
            {similar.map((i) => (
              <Button key={i.id} variant="secondary" onClick={() => onPick(i)}>
                {i.name}
              </Button>
            ))}
          </div>
        </div>
      )}
      <RequestForm
        target={{ newSupply: { name: name.trim(), unit } }}
        name={name.trim()}
        unit={unit}
        quantity={0}
        submit="Agregar y pedir"
        onDone={onDone}
      />
    </div>
  );
}

/** Vista Pedir: buscar en el catálogo, pedir, o agregar lo que falta. */
export function WarehouseRequest({ data, onDone }: { data: WarehouseView; onDone: Done }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const searchBox = useRef<HTMLFormElement>(null);
  const text = query.trim();
  // Buscando: una sola lista con lo más parecido arriba. Sin buscar: todo, por secciones.
  const sections = text
    ? [{ title: 'Lo más parecido', items: closestItems(data.items, text) }]
    : stockSections(data.items);
  const found = sections.flatMap((s) => s.items);
  const search = (next: string) => {
    setQuery(next);
    setOpen(null);
    setAdding(false);
  };
  const pick = (item: WarehouseItemView) => {
    search(item.name);
    setOpen(item.id);
  };
  const done: Done = (message) => {
    search('');
    // Listo para escribir lo siguiente sin volver a buscar el campo.
    searchBox.current?.querySelector('input')?.focus();
    onDone(message);
  };
  return (
    <>
      <form
        ref={searchBox}
        role="search"
        className="sticky top-16 z-[5] bg-paper py-2 md:top-18"
        onSubmit={(e) => {
          e.preventDefault();
          const first = found[0];
          if (text && first) setOpen(first.id);
        }}
      >
        <Field
          label="¿Qué hace falta?"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Escribe el nombre: tocino, pan…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </form>
      {found.length === 0 && (
        <p className="text-ink-soft">
          {text
            ? `No hay nada parecido a «${text}».`
            : 'La lista está vacía: agrega lo primero que haga falta.'}
        </p>
      )}
      {sections
        .filter((s) => s.items.length > 0)
        .map(({ title, items }) => (
          <div key={title} className="flex flex-col">
            <h2 className="mt-2 border-b border-accent pb-1 font-display text-2xl text-accent">
              {title}
            </h2>
            <ul className="flex flex-col divide-y divide-sand">
              {items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  request={data.pending.find((r) => r.itemId === item.id)}
                  open={open === item.id}
                  onToggle={() => setOpen(open === item.id ? null : item.id)}
                  onDone={done}
                />
              ))}
            </ul>
          </div>
        ))}
      {adding ? (
        <NewItem items={data.items} initialName={text} onPick={pick} onDone={done} />
      ) : (
        <Button variant="secondary" className="w-fit" onClick={() => setAdding(true)}>
          {text ? `Agregar «${text}» como nuevo` : 'Agregar algo que no está'}
        </Button>
      )}
    </>
  );
}
