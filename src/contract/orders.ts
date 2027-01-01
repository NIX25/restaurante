import type { TabView } from '@/contract';

// Contrato del módulo `orders` (plan 06): solo tipos, sin dependencias de runtime.

export interface TableView {
  id: string;
  number: number;
  label: string;
  zone: string;
  sort: number;
  /** La cuenta abierta en la mesa, con su dinero calculado por el servidor; null = disponible. */
  tab: TabView | null;
}
