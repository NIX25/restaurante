// Reglas de tiempo del billar (plan 07), puras: sin base ni reloj propio.

const MS_PER_MINUTE = 60_000;

/** Precio de un bloque en centavos: tarifa por hora × minutos / 60, medio centavo hacia arriba. */
export function blockAmountCents(hourlyRateCents: number, minutes: number): number {
  return Math.floor((hourlyRateCents * minutes + 30) / 60);
}

export interface StartedBlock {
  startedAt: Date;
  minutes: number;
}

/** Fin del tiempo pedido: el bloque que termina más tarde. null = sesión sin bloques. */
export function endsAt(blocks: readonly StartedBlock[]): Date | null {
  let end: number | null = null;
  for (const block of blocks) {
    const blockEnd = block.startedAt.getTime() + block.minutes * MS_PER_MINUTE;
    if (end === null || blockEnd > end) end = blockEnd;
  }
  return end === null ? null : new Date(end);
}

/** Los bloques van seguidos: uno nuevo empieza al terminar el anterior, o ahora si ya venció. */
export function nextBlockStart(now: Date, end: Date | null): Date {
  return end && end > now ? end : now;
}

/** Minutos completos pasados del fin (0 si aún no vence). */
export function extraMinutes(now: Date, end: Date | null): number {
  if (!end) return 0;
  return Math.max(0, Math.floor((now.getTime() - end.getTime()) / MS_PER_MINUTE));
}

/** Pasada la tolerancia sin otro bloque: el dueño lo revisa. Nunca se cobra solo. */
export function needsReview(extra: number, graceMinutes: number): boolean {
  return extra > graceMinutes;
}
