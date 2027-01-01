export type ChipStatus = 'pending' | 'paid' | 'voided' | 'overdue' | 'error';

interface ChipStyle {
  label: string;
  className: string;
  /** Forma propia de cada estado: nunca se distingue solo por color. */
  glyph: 'ring' | 'dot' | 'dash' | 'triangle' | 'cross';
}

const styles: Record<ChipStatus, ChipStyle> = {
  pending: { label: 'Pendiente', className: 'bg-accent-soft text-ink', glyph: 'ring' },
  paid: { label: 'Pagado', className: 'bg-ok text-paper', glyph: 'dot' },
  voided: { label: 'Anulado', className: 'bg-sand text-ink-soft line-through', glyph: 'dash' },
  overdue: { label: 'Vencido', className: 'bg-danger text-paper', glyph: 'triangle' },
  error: { label: 'Error', className: 'bg-danger-wash text-danger', glyph: 'cross' },
};

function Glyph({ shape }: { shape: ChipStyle['glyph'] }) {
  return (
    <svg aria-hidden viewBox="0 0 10 10" className="size-2.5 shrink-0" fill="none">
      {shape === 'ring' && <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1.5" />}
      {shape === 'dot' && <circle cx="5" cy="5" r="4" fill="currentColor" />}
      {shape === 'dash' && <path d="M1 5h8" stroke="currentColor" strokeWidth="1.5" />}
      {shape === 'triangle' && <path d="M5 1l4.5 8h-9z" fill="currentColor" />}
      {shape === 'cross' && <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.5" />}
    </svg>
  );
}

export interface StatusChipProps {
  status: ChipStatus;
  /** Texto propio (p. ej. "Vence en 5 min"); por defecto el nombre del estado. */
  label?: string;
}

export function StatusChip({ status, label }: StatusChipProps) {
  const style = styles[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs font-bold ${style.className}`}
    >
      <Glyph shape={style.glyph} />
      {label ?? style.label}
    </span>
  );
}
