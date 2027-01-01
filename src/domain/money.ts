const CENTS_PER_UNIT = 100;
const RATE_SCALE = 1_000_000;

/** Cents of a validated decimal string (`"40"`, `"40.5"`, `"-5.50"`). The sign applies to both parts. */
export function toCents(amount: string): number {
  const negative = amount.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? amount.slice(1) : amount).split('.');
  const cents = Number(whole) * CENTS_PER_UNIT + Number(fraction.padEnd(2, '0'));
  return negative ? -cents : cents;
}

/** Decimal string with exactly two decimals for integer cents. */
export function formatCents(cents: number): string {
  const absolute = Math.abs(cents);
  const whole = Math.trunc(absolute / CENTS_PER_UNIT);
  const fraction = String(absolute % CENTS_PER_UNIT).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}${whole}.${fraction}`;
}

/**
 * Card surcharge in cents: `amount x rate` rounded UP to the cent (decision 0012). Integer
 * arithmetic only, so 0.05 x 40.00 is exactly 2.00 and never 2.0000000000000004.
 */
export function surchargeCents(amountCents: number, rate: number): number {
  const scaled = BigInt(amountCents) * BigInt(Math.round(rate * RATE_SCALE));
  const scale = BigInt(RATE_SCALE);
  return Number((scaled + scale - 1n) / scale);
}

/** Zero money as a decimal string (combo children, comps, no surcharge). */
export const FREE = '0.00';
