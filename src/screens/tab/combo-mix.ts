import type { ItemView, ProductView } from '@/contract';

// Reparto de las partes a elegir de un combo ("5 cervezas: 2 Gallo y 3 Cabro"), por UN combo.
// Siempre suma lo que pide cada parte: mover una unidad la pasa de una opción a otra.

/** Por parte a elegir, cuántas de cada opción (en el orden del combo, con ceros). */
export type MixCounts = Readonly<Record<string, Readonly<Record<string, number>>>>;

export type MixPayload = { choiceId: string; picks: { productId: string; quantity: number }[] }[];

export const hasChoices = (product: ProductView): boolean => product.comboChoices.length > 0;

/** Prellenada: toda la cantidad en la primera opción (5 Gallo). */
export function defaultMix(product: ProductView): MixCounts {
  return Object.fromEntries(
    product.comboChoices.map((choice) => [
      choice.id,
      Object.fromEntries(choice.productIds.map((id, i) => [id, i === 0 ? choice.quantity : 0])),
    ]),
  );
}

/** La mezcla vigente de un pedido, por combo, leída de sus partes activas. */
export function mixFromItem(product: ProductView, item: ItemView): MixCounts {
  const active = item.children.filter((c) => c.status !== 'voided');
  return Object.fromEntries(
    product.comboChoices.map((choice) => [
      choice.id,
      Object.fromEntries(
        choice.productIds.map((id) => [
          id,
          (active.find((c) => c.comboChoiceId === choice.id && c.productId === id)?.quantity ?? 0) /
            item.quantity,
        ]),
      ),
    ]),
  );
}

/**
 * +1 a una opción la toma de la primera otra opción que tenga; −1 la devuelve a la primera
 * otra opción. Así la suma nunca cambia y no hay estado inválido. Sin a dónde mover, no cambia.
 */
export function shiftPick(
  product: ProductView,
  mix: MixCounts,
  choiceId: string,
  productId: string,
  delta: 1 | -1,
): MixCounts {
  const choice = product.comboChoices.find((c) => c.id === choiceId);
  const counts = mix[choiceId];
  if (!choice || !counts) return mix;
  const others = choice.productIds.filter((id) => id !== productId);
  const from = delta === 1 ? others.find((id) => (counts[id] ?? 0) > 0) : productId;
  const to = delta === 1 ? productId : others[0];
  if (!from || !to || (counts[from] ?? 0) === 0) return mix;
  return {
    ...mix,
    [choiceId]: { ...counts, [from]: (counts[from] ?? 0) - 1, [to]: (counts[to] ?? 0) + 1 },
  };
}

/** Cuerpo para la API: sin las opciones en cero. */
export function mixPayload(mix: MixCounts): MixPayload {
  return Object.entries(mix).map(([choiceId, counts]) => ({
    choiceId,
    picks: Object.entries(counts)
      .filter(([, quantity]) => quantity > 0)
      .map(([productId, quantity]) => ({ productId, quantity })),
  }));
}

/** "2 Gallo, 3 Cabro" para mostrar debajo del combo. */
export function mixSummary(mix: MixCounts, names: ReadonlyMap<string, string>): string {
  return Object.values(mix)
    .flatMap((counts) =>
      Object.entries(counts)
        .filter(([, quantity]) => quantity > 0)
        .map(([id, quantity]) => `${quantity} ${names.get(id) ?? ''}`.trim()),
    )
    .join(', ');
}

export function sameMix(a: MixCounts, b: MixCounts): boolean {
  return JSON.stringify(mixPayload(a)) === JSON.stringify(mixPayload(b));
}
