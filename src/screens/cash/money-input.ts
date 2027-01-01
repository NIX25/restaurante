import { formatCents, surchargeCents, toCents } from '@/domain/money';

// Campos de dinero de la caja. Todo en centavos enteros (nunca float); el servidor manda.

const INPUT = /^\d{1,10}([.,]\d{1,2})?$/;

/** "50", "50.5" o "50,50" → "50.50"; cualquier otra cosa → null. */
export function parseMoneyInput(raw: string): string | null {
  const value = raw.trim();
  return INPUT.test(value) ? formatCents(toCents(value.replace(',', '.'))) : null;
}

export function isPositive(amount: string): boolean {
  return toCents(amount) > 0;
}

/** Vista previa del recargo de tarjeta (mismo redondeo hacia arriba que el servidor, decisión 0012). */
export function surchargePreview(amount: string, rate: number): string {
  return formatCents(surchargeCents(toCents(amount), rate));
}

export function plus(a: string, b: string): string {
  return formatCents(toCents(a) + toCents(b));
}

/** Vuelto del efectivo: null si lo recibido no alcanza. */
export function changeDue(received: string, amount: string): string | null {
  const cents = toCents(received) - toCents(amount);
  return cents >= 0 ? formatCents(cents) : null;
}

/** Contado − esperado, con signo ("-5.00" = falta). */
export function difference(counted: string, expected: string): string {
  return formatCents(toCents(counted) - toCents(expected));
}

export function exceeds(amount: string, limit: string): boolean {
  return toCents(amount) > toCents(limit);
}
