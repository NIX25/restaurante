const DAY_MS = 86_400_000;

function offsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wallAsUtc = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  return wallAsUtc - Math.floor(at.getTime() / 1000) * 1000;
}

function utcMidnight(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Instant at which the local day `date` (`YYYY-MM-DD`) starts in `timeZone`. */
export function startOfLocalDay(date: string, timeZone: string): Date {
  const wall = utcMidnight(date);
  const first = wall - offsetMs(new Date(wall), timeZone);
  return new Date(wall - offsetMs(new Date(first), timeZone));
}

/** Instant at which the day after `date` starts: exclusive upper bound of a local day. */
export function endOfLocalDay(date: string, timeZone: string): Date {
  const next = new Date(utcMidnight(date) + DAY_MS).toISOString().slice(0, 10);
  return startOfLocalDay(next, timeZone);
}

/** Half-open instant range `[from, to)` covering local days `from`..`to` (both included). */
export function localDayRange(
  from: string,
  to: string,
  timeZone: string,
): { from: Date; to: Date } {
  return { from: startOfLocalDay(from, timeZone), to: endOfLocalDay(to, timeZone) };
}

/** `YYYY-MM-01` and the last day of the month `YYYY-MM`. */
export function monthDays(month: string): { first: string; last: string } {
  const [year = 0, mon = 1] = month.split('-').map(Number);
  return {
    first: `${month}-01`,
    last: new Date(Date.UTC(year, mon, 0)).toISOString().slice(0, 10),
  };
}

/** Half-open instant range `[from, to)` covering the local month `YYYY-MM`. */
export function localMonthRange(month: string, timeZone: string): { from: Date; to: Date } {
  const { first, last } = monthDays(month);
  return localDayRange(first, last, timeZone);
}

/** Number of days from `from` to `to`, both included. */
export function inclusiveDays(from: string, to: string): number {
  return (utcMidnight(to) - utcMidnight(from)) / DAY_MS + 1;
}

/** Fecha local `YYYY-MM-DD` de un instante en la zona del negocio. */
export function localDateOf(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}
