import type { SessionView } from '@/contract';
import type { StockItemView } from '@/contract/stock';
import { z } from 'zod';

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] as const;
const settingsSchema = z.object({ week_closes_on: z.number().int().min(0).max(6).default(0) });

/** El día en que el negocio cierra su semana (ajuste del módulo; domingo si no llega). */
export function weekCloseDay(session: Pick<SessionView, 'settings'>): string {
  const parsed = settingsSchema.safeParse(session.settings['stock'] ?? {});
  return DAYS[parsed.success ? parsed.data.week_closes_on : 0] ?? 'domingo';
}

export interface CloseWeekBody {
  counts: { kind: StockItemView['kind']; id: string; counted: number }[];
  note?: string;
}

/**
 * Lo que se manda al cerrar: solo lo que se contó (lo vacío no se cuenta). null si algo escrito no
 * es un número entero o si no se contó nada.
 */
export function closeWeekBody(
  items: readonly StockItemView[],
  counted: Readonly<Record<string, string>>,
  note: string,
): CloseWeekBody | null {
  const counts: CloseWeekBody['counts'] = [];
  for (const item of items) {
    const text = (counted[`${item.kind}:${item.id}`] ?? '').trim();
    if (text === '') continue;
    if (!/^\d{1,6}$/.test(text)) return null;
    counts.push({ kind: item.kind, id: item.id, counted: Number(text) });
  }
  if (counts.length === 0) return null;
  return { counts, ...(note.trim() ? { note: note.trim() } : {}) };
}
