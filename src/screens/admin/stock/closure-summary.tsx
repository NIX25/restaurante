import type { ClosureLineView, ClosureView } from '@/contract/stock';
import { formatMoney } from '@/ui';
import { useBusiness } from '../../../boot/contexts';
import { amountText } from './stock-form';

/** "Se usaron 26 tiras", "Faltó 1", "Sobraron 2" o "Cuadró". */
export function lineText(line: ClosureLineView): string {
  if (line.kind === 'supply') {
    return line.used > 0
      ? `Se ${line.used === 1 ? 'usó' : 'usaron'} ${amountText(line.used, line.unit)}`
      : 'No se usó nada';
  }
  if (line.difference === 0) return 'Cuadró';
  const n = Math.abs(line.difference);
  return line.difference < 0
    ? `${n === 1 ? 'Faltó' : 'Faltaron'} ${n}`
    : `${n === 1 ? 'Sobró' : 'Sobraron'} ${n}`;
}

/** Lo que dejó un cierre: lo usado de cada insumo y lo que faltó o sobró de cada bebida. */
export function ClosureSummary({ closure }: { closure: ClosureView }) {
  const { business } = useBusiness();
  const money = (amount: string) => formatMoney(amount, business.currency);
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-sand">
        {closure.lines.map((line) => (
          <li key={`${line.kind}:${line.id}`} className="flex items-baseline gap-3 py-1.5">
            <span className="flex-1">
              <span className="font-bold">{line.name}</span>{' '}
              <span className="text-ink-soft">{lineText(line)}</span>
            </span>
            {line.cost !== null && line.cost !== '0.00' && (
              <span className="tabular-nums">{money(line.cost)}</span>
            )}
          </li>
        ))}
      </ul>
      <p className="flex items-baseline justify-between border-t-2 border-ink pt-2">
        <span className="font-display text-xl italic">Costo de lo usado y lo faltante</span>
        <span className="font-display text-2xl font-semibold tabular-nums text-accent">
          {money(closure.totalCost)}
        </span>
      </p>
    </div>
  );
}
