import type { ReactNode } from 'react';
import { PriceLine } from './PriceLine';
import { StatusChip, type ChipStatus } from './StatusChip';

export interface TabRowProps {
  label: ReactNode;
  /** Ya formateados por quien llama (hora, minutos, dinero). */
  openedFor: string;
  total: string;
  itemCount?: number | undefined;
  status: ChipStatus;
  statusLabel?: string | undefined;
}

/** Fila de una cuenta como línea del menú: etiqueta ····· total, y debajo tiempo y estado. */
export function TabRow({ label, openedFor, total, itemCount, status, statusLabel }: TabRowProps) {
  return (
    <div className="py-3">
      <PriceLine
        name={label}
        price={total}
        detail={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <span>{openedFor}</span>
            {itemCount !== undefined && (
              <span>
                {itemCount} {itemCount === 1 ? 'artículo' : 'artículos'}
              </span>
            )}
            <StatusChip status={status} {...(statusLabel ? { label: statusLabel } : {})} />
          </span>
        }
      />
    </div>
  );
}
