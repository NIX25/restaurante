// Contrato del módulo `stock` (Existencias): solo tipos.
import type { SupplyUnit } from './stock-units';

export type { SupplyUnit } from './stock-units';

export type StockMovementType = 'purchase' | 'sale' | 'waste' | 'count' | 'purchase_void';

/** Producto de reventa (se vende y descuenta solo) o insumo (se usa y se cuenta). */
export type StockItemKind = 'product' | 'supply';

/** Un producto con conteo o un insumo: cuánto debería haber según sus movimientos. */
export interface StockItemView {
  kind: StockItemKind;
  id: string;
  name: string;
  /** Producto: nombre de su categoría (Labiales, Bebidas…); insumo: null. */
  category: string | null;
  /** Unidad en que se cuenta; un producto siempre es `unidad`. */
  unit: SupplyUnit;
  /** Precio de venta del menú; null en un insumo. */
  price: string | null;
  /** Puede ser negativo: se vendió o usó más de lo registrado como comprado. */
  quantity: number;
  /** Debajo de esto entra a la lista de compras (0 = sin mínimo). */
  minQuantity: number;
  /** Costo promedio por unidad (4 decimales); null sin compras con precio o sin `stock.costs`. */
  averageCost: string | null;
  /** Precio de venta menos costo, por unidad; null en insumos o sin costo. */
  unitMargin: string | null;
  /** Último conteo físico; null si nunca se contó. */
  lastCountAt: string | null;
}

export interface StockMovementView {
  id: string;
  type: StockMovementType;
  quantity: number;
  /** Compra: lo que se pagó (quedó como gasto). */
  totalCost: string | null;
  /** Conteo hecho en un cierre de semana. */
  fromClosure: boolean;
  /** Compra que ya se anuló. */
  voided: boolean;
  /** Quien mira la puede anular ahora: es la última compra vigente y nadie contó después. */
  voidable: boolean;
  note: string | null;
  createdBy: string;
  occurredAt: string;
}

/** Lo que se necesita de un artículo para pedirlo o comprarlo. */
export type StockItemRef = Pick<StockItemView, 'kind' | 'id' | 'name' | 'unit'>;

/** Un artículo en Bodega: sin precios ni costos, lo ve todo el personal. */
export interface WarehouseItemView extends StockItemRef {
  category: string | null;
  quantity: number;
  /** Cuánto falta para llegar al mínimo; 0 si no hace falta. */
  suggested: number;
}

/** Algo que hay que comprar, o que ya se compró. */
export interface PurchaseRequestView {
  id: string;
  status: 'pending' | 'bought' | 'cancelled';
  kind: StockItemKind;
  itemId: string;
  name: string;
  unit: SupplyUnit;
  requestedQuantity: number;
  /** Lo que entró a existencias; null si todavía no se compra. */
  boughtQuantity: number | null;
  note: string | null;
  /** Nombre de quien lo pidió (o cambió la cantidad) la última vez. */
  requestedBy: string;
  requestedAt: string;
  resolvedAt: string | null;
}

/** Bodega: qué se puede pedir, qué falta comprar y lo último comprado. */
export interface WarehouseView {
  items: WarehouseItemView[];
  pending: PurchaseRequestView[];
  recent: PurchaseRequestView[];
}

/** Resultado de un conteo: lo esperado, lo contado y el ajuste que quedó registrado. */
export interface StockCountView {
  expected: number;
  counted: number;
  /** contado − esperado; 0 si cuadró (igual queda registrado el conteo). */
  adjustment: number;
}

/** Una línea de un cierre de semana. */
export interface ClosureLineView {
  kind: StockItemKind;
  id: string;
  name: string;
  unit: SupplyUnit;
  expected: number;
  counted: number;
  /** Insumo: lo que se usó en la semana (lo que faltó al contar); producto: 0. */
  used: number;
  /** Producto: lo que faltó (−) o sobró (+) frente a lo esperado; insumo: 0. */
  difference: number;
  /** Lo usado o lo que faltó, a costo promedio; null sin costo. */
  cost: string | null;
}

export interface ClosureView {
  id: string;
  closedAt: string;
  note: string | null;
  lines: ClosureLineView[];
  /** Suma de `cost` de las líneas. */
  totalCost: string;
}

/**
 * Ganancia estimada de lo vendido en el mes: unidades vendidas × (precio del menú − costo promedio
 * vigente). Solo productos con conteo y costo; los que no tienen costo se cuentan aparte.
 */
export interface StockMarginsView {
  items: { productId: string; name: string; sold: number; unitMargin: string; profit: string }[];
  totalProfit: string;
  /** Productos con conteo vendidos en el mes que aún no tienen costo (no entran a la ganancia). */
  withoutCost: number;
}

/** Lo que hay, cuánto vale y qué comprar; y los últimos cierres. Solo con `stock.costs`. */
export interface StockReportView {
  items: (StockItemView & {
    /** Cantidad (si es positiva) × costo; null sin costo. */
    value: string | null;
    /** Cuánto comprar para llegar al mínimo; 0 si no hace falta. */
    toBuy: number;
  })[];
  totalValue: string;
  closures: ClosureView[];
}
