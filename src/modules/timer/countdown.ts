// Contador del billar (plan 07), puro: recibe la hora ya corregida con el reloj del servidor.

export type Countdown =
  | { state: 'idle' }
  | { state: 'running'; secondsLeft: number }
  | { state: 'overdue'; minutesOver: number; beyondGrace: boolean };

export function countdown(endsAt: string | null, now: number, graceMinutes: number): Countdown {
  if (!endsAt) return { state: 'idle' };
  const ms = new Date(endsAt).getTime() - now;
  if (ms > 0) return { state: 'running', secondsLeft: Math.ceil(ms / 1000) };
  const minutesOver = Math.max(0, Math.floor(-ms / 60_000));
  return { state: 'overdue', minutesOver, beyondGrace: minutesOver > graceMinutes };
}

/** 1:05:09, 34:12 o 0:45: horas solo cuando hacen falta. */
export function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
