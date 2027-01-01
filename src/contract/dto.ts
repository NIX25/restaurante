import type { ModuleId } from './index';

// Public response shapes of the API. Types only: no runtime, safe to import from the web apps.
// Money is always a decimal string ("40.00"); instants are ISO 8601 strings.

export interface ErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorBody {
  error: string;
  details?: readonly ErrorDetail[];
}

export interface BusinessView {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  theme: Readonly<Record<string, unknown>>;
}

/** Un negocio donde trabaja quien entró (para elegir si son varios). */
export interface MyBusinessView {
  id: string;
  name: string;
  slug: string;
  role: string;
}

/** Puesto nuevo o código renovado: el código se muestra una sola vez. */
export interface InvitationView {
  code: string;
  expiresAt: string;
}

/** `core` plus one entry per active module. */
export type SessionSettings = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

export interface SessionView {
  business: BusinessView;
  staff: { id: string; name: string; role: string };
  modules: ModuleId[];
  permissions: string[];
  menu: { moduleId: ModuleId; label: string; path: string }[];
  settings: SessionSettings;
  graceDays: number | null;
}

export interface AreaView {
  id: string;
  name: string;
  active: boolean;
}

export interface ProductView {
  id: string;
  name: string;
  price: string;
  categoryId: string;
  /** Nombre de la categoría del negocio (Labiales, Comida…). */
  category: string;
  /** Orden de la categoría en las pantallas. */
  categorySort: number;
  /** Quién lo prepara (cocina, barra); null = se entrega directo. */
  areaId: string | null;
  isCombo: boolean;
  trackStock: boolean;
  active: boolean;
  comboItems: { productId: string; quantity: number }[];
  /** Partes a elegir al pedir ("5 cervezas, Gallo o Cabro"); el primer producto viene prellenado. */
  comboChoices: ComboChoiceView[];
}

/** Categoría de producto, propia de cada negocio. */
export interface CategoryView {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface ComboChoiceView {
  id: string;
  label: string;
  quantity: number;
  productIds: string[];
}

export interface StaffView {
  id: string;
  name: string;
  role: string;
  active: boolean;
  /** false = el puesto aún no canjea su código (nadie entra con él). */
  linked: boolean;
}

export interface AuditEntryView {
  id: string;
  staffId: string;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  createdAt: string;
}

export interface TabView {
  id: string;
  tableId: string | null;
  /** Nombre visible ("Mesa 5", "Para llevar"); null = la UI muestra "Cuenta #n". */
  label: string | null;
  status: string;
  openedBy: string;
  openedAt: string;
  closedAt: string | null;
  cashClosureId: string;
  lateEntry: boolean;
  total: string;
  paid: string;
  /** Parte de `paid` cobrada por un mesero o por transferencia que la caja aún no confirma. */
  pending: string;
  balance: string;
}

export interface TabChargeView {
  source: string;
  category: string;
  description: string;
  amount: string;
  occurredAt: string;
}

export interface ItemView {
  id: string;
  tabId: string;
  productId: string;
  productName: string;
  parentItemId: string | null;
  /** Parte de un combo que se eligió (la cerveza del cubetazo); null en las fijas y los sueltos. */
  comboChoiceId: string | null;
  quantity: number;
  unitPrice: string;
  /** Descuento de la línea (pedidos de tienda); "0.00" si no tiene. */
  discount: string;
  lineTotal: string;
  note: string | null;
  status: string;
  areaId: string | null;
  createdBy: string;
  lateEntry: boolean;
  occurredAt: string;
  createdAt: string;
  void: { reason: string; by: string; at: string } | null;
  comp: { reason: string; by: string } | null;
  children: ItemView[];
}

export interface PaymentView {
  id: string;
  tabId: string;
  amount: string;
  surcharge: string;
  charged: string;
  method: string;
  status: string;
  reference: string | null;
  receivedBy: string;
  lateEntry: boolean;
  occurredAt: string;
  createdAt: string;
  rejection: { reason: string; by: string; at: string } | null;
}

export interface TabDetailView extends TabView {
  items: ItemView[];
  charges: TabChargeView[];
  payments: PaymentView[];
}

export interface CashClosureView {
  id: string;
  status: 'open' | 'closed';
  openedAt: string;
  openedBy: string;
  closedAt: string | null;
  closedBy: string | null;
  openingCash: string;
  cashPayments: string;
  drawerExpenses: string;
  expectedCash: string;
  countedCash: string | null;
  difference: string | null;
  note: string | null;
}

export type ClosedClosureView = CashClosureView & { carriedOverTabs: number };

export interface ExpenseCategoryView {
  id: string;
  name: string;
  active: boolean;
}

export interface ExpenseView {
  id: string;
  date: string;
  categoryId: string;
  description: string;
  amount: string;
  supplier: string | null;
  paidFromDrawer: boolean;
  cashClosureId: string | null;
  createdBy: string;
  createdAt: string;
  active: boolean;
}

export interface SummaryView {
  range: { from: string; to: string | null };
  sales: {
    total: string;
    byCategory: { category: string; amount: string }[];
    byArea: { areaId: string | null; name: string; amount: string }[];
  };
  surcharges: string;
  paymentsByMethod: { method: string; confirmed: string; pending: string }[];
  pending: { count: number; amount: string };
  expenses: {
    total: string;
    byCategory: { categoryId: string; name: string; amount: string }[];
  };
  net: string;
}

/** Cuánto se vendió de un producto del menú en el mes (también los que vendieron 0). */
export interface ProductSalesRow {
  productId: string;
  name: string;
  category: string;
  isCombo: boolean;
  quantity: number;
  amount: string;
}

/** Un gasto activo del mes, para "gastos más grandes". */
export interface TopExpenseRow {
  id: string;
  date: string;
  description: string;
  category: string;
  supplier: string | null;
  amount: string;
}

export interface VoidsCompsRow {
  staffId: string;
  name: string;
  ordered: { voided: number; comped: number };
  voids: { count: number; amount: string };
  comps: { count: number; amount: string };
}
