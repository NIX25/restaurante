// Formulario de Existencias: qué se anota y con qué palabras. El servidor vuelve a validar todo.
import { formatCents, toCents } from '@/domain/money';
import { isPositive, parseMoneyInput } from '../../cash/money-input';
import type { StockItemView, SupplyUnit } from '@/contract/stock';
import { unitName, withUnit } from '@/contract/stock-units';

export type StockAction = 'purchase' | 'waste' | 'count';

export const actionLabels: Record<StockAction, { tab: string; field: string; submit: string }> = {
  purchase: { tab: 'Compra', field: 'Cuántas entraron', submit: 'Anotar compra' },
  waste: { tab: 'Merma', field: 'Cuántas se perdieron', submit: 'Anotar merma' },
  count: { tab: 'Conteo', field: 'Cuántas hay ahora', submit: 'Guardar conteo' },
};

/** En una tienda: sin "merma"; la compra de todos los días es la caja, esto es una compra suelta. */
const shopActionLabels: typeof actionLabels = {
  purchase: { tab: 'Compra suelta', field: 'Cuántas entraron', submit: 'Anotar compra' },
  waste: { tab: 'Dañado o perdido', field: 'Cuántas se dañaron o perdieron', submit: 'Anotar' },
  count: actionLabels.count,
};

export const labelsFor = (shop: boolean): typeof actionLabels =>
  shop ? shopActionLabels : actionLabels;

/** Unidades enteras: una compra o merma de al menos 1; un conteo puede ser 0. */
export function parseUnits(text: string, action: StockAction): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  const units = Number(trimmed);
  const max = action === 'count' ? 100_000 : 10_000;
  const min = action === 'count' ? 0 : 1;
  return units >= min && units <= max ? units : null;
}

/** Lo que el dueño lee después de contar. */
export function countSummary(expected: number, counted: number): string {
  const diff = counted - expected;
  if (diff === 0) return `Cuadra: hay ${counted}, como se esperaba.`;
  const units = (n: number) => (Math.abs(n) === 1 ? '1 unidad' : `${Math.abs(n)} unidades`);
  return diff < 0
    ? `Faltan ${units(diff)}: se esperaban ${expected} y hay ${counted}.`
    : `Sobran ${units(diff)}: se esperaban ${expected} y hay ${counted}.`;
}

/** Por unidad (6 a Q12.50) o por paquete (1 caja de 24 a Q300). */
export type PurchaseMode = 'unit' | 'pack';

export interface PurchaseDraft {
  mode: PurchaseMode;
  /** Unidades (por unidad) o paquetes (por paquete). */
  count: string;
  unitsPerPack: string;
  /** Precio de una unidad o de un paquete, según el modo. */
  price: string;
  categoryId: string;
  paidFromDrawer: boolean;
  supplier: string;
  note: string;
}

export interface PurchaseBody {
  type: 'purchase';
  packs: number;
  unitsPerPack: number;
  packPrice: string;
  categoryId: string;
  paidFromDrawer: boolean;
  supplier?: string;
  note?: string;
}

export type PurchaseErrors = Partial<
  Record<'count' | 'unitsPerPack' | 'price' | 'categoryId', string>
>;

export const emptyPurchase = (paidFromDrawer: boolean): PurchaseDraft => ({
  mode: 'pack',
  count: '1',
  unitsPerPack: '',
  price: '',
  categoryId: '',
  paidFromDrawer,
  supplier: '',
  note: '',
});

const wholeNumber = (text: string, max: number): number | null => {
  const trimmed = text.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= max ? n : null;
};

/** Valida antes de mandar y arma el cuerpo; el servidor calcula el total y vuelve a validar. */
export function validatePurchase(draft: PurchaseDraft): {
  body?: PurchaseBody;
  errors: PurchaseErrors;
} {
  const errors: PurchaseErrors = {};
  const count = wholeNumber(draft.count, 1_000);
  const unitsPerPack = draft.mode === 'unit' ? 1 : wholeNumber(draft.unitsPerPack, 1_000);
  const price = parseMoneyInput(draft.price);
  if (count === null) errors.count = 'Un número entero, de 1 a 1000.';
  if (unitsPerPack === null) errors.unitsPerPack = 'Cuántas trae: 12, 24…';
  if (!price || !isPositive(price)) errors.price = 'Escribe lo que costó, como 300 o 12.50.';
  if (!draft.categoryId) errors.categoryId = 'Elige en qué gasto entra.';
  if (count !== null && unitsPerPack !== null && count * unitsPerPack > 10_000) {
    errors.count = 'Máximo 10 000 unidades por compra.';
  }
  if (Object.keys(errors).length > 0 || count === null || unitsPerPack === null || !price) {
    return { errors };
  }
  const supplier = draft.supplier.trim();
  const note = draft.note.trim();
  return {
    errors,
    body: {
      type: 'purchase',
      packs: count,
      unitsPerPack,
      packPrice: price,
      categoryId: draft.categoryId,
      paidFromDrawer: draft.paidFromDrawer,
      ...(supplier ? { supplier } : {}),
      ...(note ? { note } : {}),
    },
  };
}

/**
 * Vista previa en cuanto hay cantidad y precio (antes de elegir el gasto): unidades, total y precio
 * por unidad, redondeado al centavo solo para mostrar. null si aún no se puede calcular.
 */
export function purchasePreview(
  draft: PurchaseDraft,
): { units: number; total: string; perUnit: string } | null {
  const packs = wholeNumber(draft.count, 1_000);
  const unitsPerPack = draft.mode === 'unit' ? 1 : wholeNumber(draft.unitsPerPack, 1_000);
  const price = parseMoneyInput(draft.price);
  if (packs === null || unitsPerPack === null || !price || !isPositive(price)) return null;
  const units = packs * unitsPerPack;
  const totalCents = packs * toCents(price);
  return {
    units,
    total: formatCents(totalCents),
    perUnit: formatCents(Math.round(totalCents / units)),
  };
}

/** Costo por unidad del servidor (4 decimales, "14.2857") redondeado al centavo para mostrar. */
export function costToMoney(cost: string): string {
  const [whole = '0', fraction = ''] = cost.split('.');
  const tenThousandths = Number(fraction.padEnd(4, '0').slice(0, 4));
  return formatCents(Number(whole) * 100 + Math.round(tenThousandths / 100));
}

/** Ruta de la API del artículo: `/api/stock/products/:id` o `/api/stock/supplies/:id`. */
export function itemPath(item: Pick<StockItemView, 'kind' | 'id'>): string {
  return `/api/stock/${item.kind === 'product' ? 'products' : 'supplies'}/${item.id}`;
}

/** "24" para una bebida, "40 tiras" para un insumo. */
export function amountText(quantity: number, unit: SupplyUnit): string {
  return unit === 'unidad' ? String(quantity) : withUnit(quantity, unit);
}

/** "cada una" o "cada tira". */
export function eachText(unit: SupplyUnit): string {
  return unit === 'unidad' ? 'cada una' : `cada ${unitName(unit, 1)}`;
}

/**
 * Secciones de Existencias: una por categoría de producto, en el orden en que llegan (el de las
 * categorías del negocio), y al final los insumos.
 */
export function stockSections(
  items: readonly StockItemView[],
): { title: string; items: StockItemView[] }[] {
  const sections = new Map<string, StockItemView[]>();
  for (const item of items.filter((i) => i.kind === 'product')) {
    const title = item.category ?? 'Productos';
    sections.set(title, [...(sections.get(title) ?? []), item]);
  }
  const supplies = items.filter((i) => i.kind === 'supply');
  return [
    ...[...sections].map(([title, list]) => ({ title, items: list })),
    ...(supplies.length > 0 ? [{ title: 'Insumos', items: supplies }] : []),
  ];
}
