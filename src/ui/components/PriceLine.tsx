import type { ReactNode } from 'react';

export interface PriceLineProps {
  name: ReactNode;
  /** Monto ya formateado (`formatMoney`). */
  price: string;
  detail?: ReactNode;
  voided?: boolean;
}

/** Nombre ···· precio, como en el menu impreso. Anulado: tachado sobre `sand`. */
export function PriceLine({ name, price, detail, voided = false }: PriceLineProps) {
  return (
    <span
      className={`flex flex-col ${voided ? 'rounded-sm bg-sand px-2 text-ink-soft line-through' : ''}`}
    >
      <span className="flex items-baseline gap-2">
        <span className="font-display text-lg leading-tight">{name}</span>
        <span aria-hidden className="min-w-4 flex-1 border-b-2 border-dotted border-ink-soft/60" />
        <span className={`font-bold tabular-nums ${voided ? '' : 'text-accent'}`}>{price}</span>
      </span>
      {detail && <span className="text-sm text-ink-soft">{detail}</span>}
    </span>
  );
}
