import type { ModuleId, TabDetailView } from '@/contract';
import type { ComponentType, ReactNode } from 'react';
import { StockProductSlot, StockProductsProvider } from './stock/product-cost';
import { StockMarginsBlock } from './stock/margins-block';
import { TimerTableSlot } from './timer/table-slot';
import { TimerTabPanel } from './timer/tab-panel';
import { TimerProvider } from './timer/timer-context';

/**
 * Piezas que un módulo aporta a pantallas comunes (plan 07). Las pantallas recorren esta lista
 * filtrada por los módulos activos y nunca importan un módulo: así se cumple la regla de oro 5
 * en el frontend (módulo inactivo = no aparece).
 */
export interface WebModule {
  id: ModuleId;
  /** Datos compartidos del módulo para toda la app (envuelve las pantallas). */
  Provider?: ComponentType<{ children: ReactNode }>;
  /** Dentro del cuadro de una mesa (pantalla de Mesas). */
  TableSlot?: ComponentType<{ tableId: string }>;
  /** Sección en el detalle de una cuenta. */
  TabPanel?: ComponentType<{ tab: TabDetailView; onChange: () => void }>;
  /** Datos del módulo solo para la pantalla de productos del dueño. */
  ProductsProvider?: ComponentType<{ children: ReactNode }>;
  /** Debajo del precio de un producto (pantalla de productos). */
  ProductSlot?: ComponentType<{ productId: string }>;
  /** Sección de los reportes del mes. */
  ReportsSlot?: ComponentType<{ month: string }>;
}

const webModules: readonly WebModule[] = [
  { id: 'timer', Provider: TimerProvider, TableSlot: TimerTableSlot, TabPanel: TimerTabPanel },
  {
    id: 'stock',
    ProductsProvider: StockProductsProvider,
    ProductSlot: StockProductSlot,
    ReportsSlot: StockMarginsBlock,
  },
];

export function activeWebModules(active: readonly ModuleId[]): WebModule[] {
  return webModules.filter((m) => active.includes(m.id));
}
