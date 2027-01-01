import { localDateOf as localDate } from '@/domain/local-date';

/** Fecha local del negocio: la misma función que usa el servidor. */
export { localDate };

// Meses y rangos de fechas en la zona del negocio, para reportes y gastos (sin flotantes de dinero).

/** `YYYY-MM` del instante en la zona del negocio. */
export const currentMonth = (instant: Date, timeZone: string) =>
  localDate(instant, timeZone).slice(0, 7);

/** Primer y último día de un mes `YYYY-MM` (`to` nunca pasa de hoy). */
export function monthRange(month: string, today: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${month}-${String(last).padStart(2, '0')}`;
  return { from: `${month}-01`, to: end < today ? end : today };
}

/** Nombre del mes en español: "noviembre de 2026". */
export function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat('es-GT', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
