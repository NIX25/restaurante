import { mixPayload, type MixCounts, type MixPayload } from './combo-mix';

/** Contador de "agregar producto" (dirección C): tocar suma, sin cerrar la hoja. Inmutable. */
export interface CartLine {
  productId: string;
  quantity: number;
  /** Indicación para barra/cocina ("sin pepinillos"); vale para todas las unidades de la línea. */
  note?: string;
  /** Combo con partes a elegir: el reparto por combo; vale para todas las unidades de la línea. */
  mix?: MixCounts;
}

export type Cart = readonly CartLine[];

/** Límites del contrato: `quantity` 1..99 y `note` hasta 200 caracteres por pedido. */
export const MAX_QUANTITY = 99;
export const MAX_NOTE_LENGTH = 200;

/** `mix` es el reparto inicial (prellenado) si el producto entra por primera vez. */
export function addOne(cart: Cart, productId: string, mix?: MixCounts): Cart {
  const line = cart.find((l) => l.productId === productId);
  if (!line) return [...cart, { productId, quantity: 1, ...(mix ? { mix } : {}) }];
  if (line.quantity >= MAX_QUANTITY) return cart;
  return cart.map((l) => (l.productId === productId ? { ...l, quantity: l.quantity + 1 } : l));
}

export function removeOne(cart: Cart, productId: string): Cart {
  return cart
    .map((l) => (l.productId === productId ? { ...l, quantity: l.quantity - 1 } : l))
    .filter((l) => l.quantity > 0);
}

export function quantityOf(cart: Cart, productId: string): number {
  return cart.find((l) => l.productId === productId)?.quantity ?? 0;
}

export function cartSize(cart: Cart): number {
  return cart.reduce((sum, l) => sum + l.quantity, 0);
}

/** Quita del carrito las líneas ya enviadas (para reintentar solo lo que falta). */
export function withoutSent(cart: Cart, sent: readonly string[]): Cart {
  return cart.filter((l) => !sent.includes(l.productId));
}

/** Cambia la nota de un producto ya en espera; vacía la quita. Sin línea, no hace nada. */
export function setNote(cart: Cart, productId: string, note: string): Cart {
  if (!cart.some((l) => l.productId === productId)) return cart;
  const clean = note.slice(0, MAX_NOTE_LENGTH);
  return cart.map((l) =>
    l.productId !== productId
      ? l
      : clean.trim()
        ? { ...l, note: clean }
        : { productId: l.productId, quantity: l.quantity, ...(l.mix ? { mix: l.mix } : {}) },
  );
}

export function setMix(cart: Cart, productId: string, mix: MixCounts): Cart {
  return cart.map((l) => (l.productId === productId ? { ...l, mix } : l));
}

export function mixOfLine(cart: Cart, productId: string): MixCounts | undefined {
  return cart.find((l) => l.productId === productId)?.mix;
}

export function noteOf(cart: Cart, productId: string): string {
  return cart.find((l) => l.productId === productId)?.note ?? '';
}

/** Cuerpo del POST de una línea: la nota va recortada y solo si tiene texto. */
export function itemPayload(line: CartLine): {
  productId: string;
  quantity: number;
  note?: string;
  choices?: MixPayload;
} {
  const note = line.note?.trim();
  return {
    productId: line.productId,
    quantity: line.quantity,
    ...(note ? { note } : {}),
    ...(line.mix ? { choices: mixPayload(line.mix) } : {}),
  };
}
