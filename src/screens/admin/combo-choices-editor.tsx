import type { ProductView } from '@/contract';
import { Button, Field, SelectField } from '@/ui';
import { useState } from 'react';
import { emptyChoice, type ChoiceDraft } from './product-form';

const MAX_CHOICES = 5;
const MAX_OPTIONS = 10;

/** Una parte a elegir: nombre, cuántas trae el combo y qué productos se permiten. */
function ChoiceFields({
  index,
  choice,
  options,
  names,
  onChange,
  onRemove,
}: {
  index: number;
  choice: ChoiceDraft;
  options: readonly ProductView[];
  names: ReadonlyMap<string, string>;
  onChange: (choice: ChoiceDraft) => void;
  onRemove: () => void;
}) {
  const [pick, setPick] = useState('');
  const available = options.filter((p) => !choice.productIds.includes(p.id));
  return (
    <fieldset className="flex flex-col gap-2 border-l-2 border-bark pl-3">
      <legend className="sr-only">Parte a elegir {index + 1}</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <Field
          label="Qué se elige"
          placeholder="Cervezas"
          value={choice.label}
          maxLength={40}
          onChange={(e) => onChange({ ...choice, label: e.target.value })}
        />
        <SelectField
          label="Cuántas"
          options={Array.from({ length: 20 }, (_, i) => ({
            value: String(i + 1),
            label: String(i + 1),
          }))}
          value={String(choice.quantity)}
          onChange={(e) => onChange({ ...choice, quantity: Number(e.target.value) })}
        />
      </div>
      <div className="flex items-end gap-2">
        <SelectField
          className="flex-1"
          label="Opción"
          options={[
            { value: '', label: 'Elige un producto' },
            ...available.map((p) => ({ value: p.id, label: p.name })),
          ]}
          value={pick}
          onChange={(e) => setPick(e.target.value)}
        />
        <Button
          variant="secondary"
          disabled={!pick || choice.productIds.length >= MAX_OPTIONS}
          onClick={() => {
            onChange({ ...choice, productIds: [...choice.productIds, pick] });
            setPick('');
          }}
        >
          Agregar
        </Button>
      </div>
      <ul className="flex flex-col divide-y divide-sand">
        {choice.productIds.map((id, i) => (
          <li key={id} className="flex items-center justify-between gap-2 py-1">
            <span>
              {names.get(id)}
              {i === 0 && <span className="text-sm text-ink-soft"> (viene marcada al pedir)</span>}
            </span>
            <Button
              variant="quiet"
              onClick={() =>
                onChange({ ...choice, productIds: choice.productIds.filter((x) => x !== id) })
              }
            >
              Quitar
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="quiet" className="w-fit" onClick={onRemove}>
        Quitar esta parte
      </Button>
    </fieldset>
  );
}

/**
 * Partes a elegir de un combo nuevo ("5 Cervezas: Gallo o Cabro"). Al pedir, el mesero reparte
 * la cantidad entre las opciones; la primera viene prellenada.
 */
export function ComboChoicesEditor({
  choices,
  products,
  error,
  onChange,
}: {
  choices: readonly ChoiceDraft[];
  products: readonly ProductView[];
  error?: string | undefined;
  onChange: (choices: ChoiceDraft[]) => void;
}) {
  const options = products.filter((p) => p.active && !p.isCombo);
  const names = new Map(products.map((p) => [p.id, p.name]));
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-soft">
        Partes a elegir: el cliente decide al pedir, como las cervezas de un cubetazo (2 Gallo y 3
        Cabro).
      </p>
      {choices.map((choice, index) => (
        <ChoiceFields
          key={index}
          index={index}
          choice={choice}
          options={options}
          names={names}
          onChange={(next) => onChange(choices.map((c, i) => (i === index ? next : c)))}
          onRemove={() => onChange(choices.filter((_, i) => i !== index))}
        />
      ))}
      {error && <p className="text-sm font-bold text-danger">{error}</p>}
      <Button
        variant="secondary"
        className="w-fit"
        disabled={choices.length >= MAX_CHOICES}
        onClick={() => onChange([...choices, emptyChoice()])}
      >
        Agregar parte a elegir
      </Button>
    </div>
  );
}
