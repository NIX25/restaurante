import type { ProductView } from '@/contract';
import { shiftPick, type MixCounts } from './combo-mix';

const stepClass =
  'grid size-11 place-items-center rounded-sm border border-bark text-xl font-bold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40';

/**
 * Reparto de cada parte a elegir: "Cervezas (5)" y una fila por opción con − y +. Cada toque
 * mueve una unidad entre opciones, así siempre suma lo que pide el combo.
 */
export function MixEditor({
  combo,
  mix,
  names,
  onChange,
}: {
  combo: ProductView;
  mix: MixCounts;
  names: ReadonlyMap<string, string>;
  onChange: (mix: MixCounts) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {combo.comboChoices.map((choice) => {
        const counts = mix[choice.id] ?? {};
        return (
          <fieldset key={choice.id} className="flex flex-col gap-1">
            <legend className="text-sm font-bold">
              {choice.label} ({choice.quantity} por combo)
            </legend>
            {choice.productIds.map((productId) => {
              const name = names.get(productId) ?? 'Producto';
              const count = counts[productId] ?? 0;
              return (
                <div key={productId} className="flex items-center gap-3">
                  <span className="flex-1">{name}</span>
                  <button
                    type="button"
                    aria-label={`Una ${name} menos`}
                    disabled={count === 0}
                    onClick={() => onChange(shiftPick(combo, mix, choice.id, productId, -1))}
                    className={stepClass}
                  >
                    −
                  </button>
                  <output aria-live="polite" className="w-6 text-center font-bold tabular-nums">
                    {count}
                  </output>
                  <button
                    type="button"
                    aria-label={`Una ${name} más`}
                    disabled={count === choice.quantity}
                    onClick={() => onChange(shiftPick(combo, mix, choice.id, productId, 1))}
                    className={stepClass}
                  >
                    +
                  </button>
                </div>
              );
            })}
          </fieldset>
        );
      })}
    </div>
  );
}
