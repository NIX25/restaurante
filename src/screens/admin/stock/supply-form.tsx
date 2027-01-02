import type { StockItemView, SupplyUnit } from '@/contract/stock';
import { SUPPLY_UNITS, unitName } from '@/contract/stock-units';
import { Button, Field, SelectField } from '@/ui';
import { useState } from 'react';
import { useAction } from '../../../api/use-action';
import { useAuth } from '../../../auth/auth-provider';
import { parseUnits } from './stock-form';

export const unitOptions = SUPPLY_UNITS.map((unit) => ({ value: unit, label: unitName(unit, 1) }));

/** Insumo nuevo: nombre, en qué se cuenta y desde cuánto pedir más. */
export function NewSupplyForm({ onDone }: { onDone: (message: string | null) => void }) {
  const { api } = useAuth();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<SupplyUnit>('unidad');
  const [minimum, setMinimum] = useState('0');
  const min = parseUnits(minimum, 'count');
  const save = useAction(async () => {
    await api.post('/api/stock/supplies', { name: name.trim(), unit, minQuantity: min });
    onDone(`${name.trim()} agregado a insumos.`);
  });
  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-bark p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && min !== null) void save.run();
      }}
    >
      <h2 className="font-display text-2xl italic">Insumo nuevo</h2>
      <p className="text-sm text-ink-soft">
        Lo que se usa en cocina o barra y no se vende solo: bacon, pan, ron para los cócteles. Se
        compra con su precio y se cuenta al cerrar la semana.
      </p>
      <Field
        label="Nombre"
        value={name}
        maxLength={60}
        placeholder="Bacon"
        onChange={(e) => setName(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Se cuenta por"
          options={unitOptions}
          value={unit}
          onChange={(e) => setUnit(e.target.value as SupplyUnit)}
        />
        <Field
          label="Mínimo"
          inputMode="numeric"
          value={minimum}
          hint="Menos que esto entra a la lista de compras."
          onChange={(e) => setMinimum(e.target.value)}
          error={min === null ? 'Solo números enteros.' : undefined}
        />
      </div>
      {save.error && (
        <p role="alert" className="font-bold text-danger">
          {save.error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => onDone(null)} disabled={save.pending}>
          Cancelar
        </Button>
        <Button type="submit" disabled={save.pending || !name.trim() || min === null}>
          {save.pending ? 'Guardando…' : 'Agregar insumo'}
        </Button>
      </div>
    </form>
  );
}

/** Mínimo de cualquier artículo; en un insumo también nombre, unidad y quitarlo. */
export function ItemSettings({
  item,
  onDone,
}: {
  item: StockItemView;
  onDone: (message: string | null) => void;
}) {
  const { api } = useAuth();
  const supply = item.kind === 'supply';
  const [name, setName] = useState(item.name);
  const [unit, setUnit] = useState<SupplyUnit>(item.unit);
  const [minimum, setMinimum] = useState(String(item.minQuantity));
  const min = parseUnits(minimum, 'count');
  const save = useAction(async () => {
    if (min === null) return;
    if (supply) {
      await api.patch(`/api/stock/supplies/${item.id}`, {
        name: name.trim(),
        unit,
        minQuantity: min,
      });
    } else {
      await api.patch(`/api/stock/products/${item.id}/minimum`, { minQuantity: min });
    }
    onDone(`${supply ? name.trim() : item.name}: cambios guardados.`);
  });
  const remove = useAction(async () => {
    await api.patch(`/api/stock/supplies/${item.id}`, { active: false });
    onDone(`${item.name} ya no se lleva en insumos.`);
  });
  const busy = save.pending || remove.pending;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save.run();
      }}
    >
      {supply && (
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
      )}
      <Field
        label="Mínimo"
        inputMode="numeric"
        value={minimum}
        hint="Menos que esto entra a la lista de compras; 0 es sin mínimo."
        onChange={(e) => setMinimum(e.target.value)}
        error={min === null ? 'Solo números enteros.' : undefined}
      />
      {(save.error ?? remove.error) && (
        <p role="alert" className="font-bold text-danger">
          {save.error ?? remove.error}
        </p>
      )}
      <div className={`grid gap-2 ${supply ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {supply && (
          <Button variant="quiet" disabled={busy} onClick={() => void remove.run()}>
            Dejar de llevarlo
          </Button>
        )}
        <Button type="submit" disabled={busy || min === null || (supply && !name.trim())}>
          {save.pending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </form>
  );
}
