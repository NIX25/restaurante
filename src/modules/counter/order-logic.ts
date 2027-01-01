import type { ProductView } from '@/contract';
import type { NewOrderBody, OrderState, PaymentMethod } from '@/contract/counter';
import { formatCents, toCents } from '@/domain/money';
import { parseMoneyInput } from '../../screens/cash/money-input';

// Pedido nuevo de la tienda, sin React: totales con descuentos y el cuerpo que se manda. La base
// vuelve a validar y calcula el dinero definitivo; esto es para que ella vea el total mientras arma.

export interface CartLine {
  productId: string;
  quantity: number;
  /** Descuento de la línea como lo escribe ella ("5", "5.50"); vacío = sin descuento. */
  discount: string;
}

export type PayChoice = 'full' | 'partial' | 'none';

export interface OrderDraft {
  lines: CartLine[];
  customer: { name: string; phone: string; address: string };
  deliverOn: string;
  note: string;
  /** Descuento a todo el pedido (monto). */
  discount: string;
  delivered: boolean;
  pay: PayChoice;
  amount: string;
  method: PaymentMethod;
}

export const emptyDraft = (): OrderDraft => ({
  lines: [],
  customer: { name: '', phone: '', address: '' },
  deliverOn: '',
  note: '',
  discount: '',
  delivered: true,
  pay: 'full',
  amount: '',
  method: 'cash',
});

const cents = (raw: string): number | null => {
  if (!raw.trim()) return 0;
  const parsed = parseMoneyInput(raw);
  return parsed === null ? null : toCents(parsed);
};

export interface Totals {
  gross: string;
  discount: string;
  total: string;
  /** Lo que no cuadra, en palabras para ella; null si todo está bien. */
  problem: string | null;
}

/** Suma de productos menos descuentos, en centavos enteros (nunca float). */
export function orderTotals(draft: OrderDraft, products: readonly ProductView[]): Totals {
  let gross = 0;
  let lineDiscounts = 0;
  let problem: string | null = null;
  for (const line of draft.lines) {
    const product = products.find((p) => p.id === line.productId);
    const lineGross = product ? toCents(product.price) * line.quantity : 0;
    const d = cents(line.discount);
    if (d === null) problem ??= 'Un descuento no es un monto válido (por ejemplo 5 o 5.50).';
    else if (d > lineGross)
      problem ??= `El descuento de ${product?.name ?? 'un producto'} es mayor que su precio.`;
    gross += lineGross;
    lineDiscounts += d ?? 0;
  }
  const orderDiscount = cents(draft.discount);
  if (orderDiscount === null) problem ??= 'El descuento del pedido no es un monto válido.';
  const discount = lineDiscounts + (orderDiscount ?? 0);
  if (discount > gross) problem ??= 'Los descuentos suman más que el pedido.';
  return {
    gross: formatCents(gross),
    discount: formatCents(discount),
    total: formatCents(Math.max(gross - discount, 0)),
    problem,
  };
}

/** El cuerpo para la base, o por qué todavía no se puede guardar. */
export function buildOrder(
  draft: OrderDraft,
  products: readonly ProductView[],
): { body?: NewOrderBody; error?: string } {
  if (draft.lines.length === 0) return { error: 'Agrega al menos un producto.' };
  const totals = orderTotals(draft, products);
  if (totals.problem) return { error: totals.problem };
  let payment: NewOrderBody['payment'];
  if (draft.pay === 'full' && toCents(totals.total) > 0) {
    payment = { amount: totals.total, method: draft.method };
  } else if (draft.pay === 'partial') {
    const amount = parseMoneyInput(draft.amount);
    if (!amount || toCents(amount) <= 0) return { error: 'Escribe cuánto dio de anticipo.' };
    if (toCents(amount) > toCents(totals.total))
      return { error: 'El anticipo es mayor que el total.' };
    payment = { amount, method: draft.method };
  }
  const name = draft.customer.name.trim();
  const phone = draft.customer.phone.trim();
  const address = draft.customer.address.trim();
  const customer = {
    ...(name ? { name } : {}),
    ...(phone ? { phone } : {}),
    ...(address ? { address } : {}),
  };
  const orderDiscount = cents(draft.discount) ?? 0;
  return {
    body: {
      items: draft.lines.map((l) => {
        const d = cents(l.discount) ?? 0;
        return {
          productId: l.productId,
          quantity: l.quantity,
          ...(d > 0 ? { discount: formatCents(d) } : {}),
        };
      }),
      delivered: draft.delivered,
      ...(Object.keys(customer).length > 0 ? { customer } : {}),
      ...(draft.deliverOn ? { deliverOn: draft.deliverOn } : {}),
      ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
      ...(orderDiscount > 0 ? { discount: formatCents(orderDiscount) } : {}),
      ...(payment ? { payment } : {}),
    },
  };
}

/** Agregar uno más (o el primero) de un producto. */
export function addProduct(lines: readonly CartLine[], productId: string): CartLine[] {
  const found = lines.find((l) => l.productId === productId);
  return found
    ? lines.map((l) =>
        l.productId === productId ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l,
      )
    : [...lines, { productId, quantity: 1, discount: '' }];
}

/** Uno menos; en cero sale del pedido. */
export function removeOne(lines: readonly CartLine[], productId: string): CartLine[] {
  return lines
    .map((l) => (l.productId === productId ? { ...l, quantity: l.quantity - 1 } : l))
    .filter((l) => l.quantity > 0);
}

export const STATE_LABELS: Record<OrderState, string> = {
  reserved: 'Apartado',
  unpaid: 'Por cobrar',
  done: 'Listo',
  cancelled: 'Cancelado',
};

/** WhatsApp con el número de la clienta; 8 dígitos = Guatemala (+502). null si no parece número. */
export function whatsappLink(phone: string | null): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  return `https://wa.me/${digits.length === 8 ? `502${digits}` : digits}`;
}

export function mapsLink(address: string | null): string | null {
  const value = (address ?? '').trim();
  return value
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(value)}`
    : null;
}

/** "vie 10 ene" a partir de `YYYY-MM-DD`, leído como fecha local (sin correr por zona horaria). */
export function deliveryLabel(date: string | null): string | null {
  if (!date) return null;
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('es-GT', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(y, m - 1, d));
}
