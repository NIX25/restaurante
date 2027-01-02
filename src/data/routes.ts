// Tabla de rutas de la plataforma → funciones de la base. Sin Supabase ni React: se prueba sola
// (tests/web/routes.test.ts). Cada función recibe un solo objeto `p` y lo valida en la base.

export type Method = 'GET' | 'POST' | 'PATCH';
type Args = Record<string, unknown>;

export interface RpcCall {
  rpc: string;
  args: Args;
  /** Transformación del resultado en el navegador (solo lectura, p. ej. el resumen mensual). */
  transform?: 'monthly-summary';
}

interface Route {
  method: Method;
  pattern: RegExp;
  /** `params`: grupos de la ruta; `query`: la cadena de búsqueda; `body`: lo que mandó la pantalla. */
  build: (params: string[], query: Args, body: Args) => RpcCall;
}

const call = (rpc: string, args: Args = {}, transform?: RpcCall['transform']): RpcCall =>
  transform ? { rpc, args, transform } : { rpc, args };

const KINDS: Record<string, 'product' | 'supply'> = { products: 'product', supplies: 'supply' };
const kindOf = (segment: string | undefined) => KINDS[segment ?? ''] ?? 'product';

const r = (method: Method, path: string, build: Route['build']): Route => ({
  method,
  // `:id` = un segmento; `(a|b)` se deja como está.
  pattern: new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`),
  build,
});

const ROUTES: readonly Route[] = [
  r('GET', '/api/session', () => call('session')),
  r('GET', '/api/me/businesses', () => call('my_businesses')),
  r('POST', '/api/invitations/redeem', (_, __, b) => call('redeem_invitation', b)),

  // Catálogo
  r('GET', '/api/core/areas', () => call('areas_list')),
  r('GET', '/api/core/categories', () => call('categories_list')),
  r('POST', '/api/core/categories', (_, __, b) => call('category_create', b)),
  r('PATCH', '/api/core/categories/:id', ([id], _, b) => call('category_update', { ...b, id })),
  r('GET', '/api/core/products', (_, q) => call('products_list', q)),
  r('POST', '/api/core/products', (_, __, b) => call('product_create', b)),
  r('PATCH', '/api/core/products/:id', ([id], _, b) => call('product_update', { ...b, id })),

  // Personal y auditoría
  r('GET', '/api/core/staff', () => call('staff_list')),
  r('POST', '/api/core/staff', (_, __, b) => call('staff_create', b)),
  r('PATCH', '/api/core/staff/:id', ([id], _, b) => call('staff_update', { ...b, id })),
  r('POST', '/api/core/staff/:id/code', ([id]) => call('staff_renew_code', { id })),
  r('GET', '/api/core/audit-log', (_, q) => call('audit_log', q)),

  // Cuentas, pedidos y pagos
  r('GET', '/api/core/tabs', (_, q) => call('tabs_list', q)),
  r('POST', '/api/core/tabs', (_, __, b) => call('tab_open', b)),
  r('GET', '/api/core/tabs/:id', ([id]) => call('tab_get', { id })),
  r('POST', '/api/core/tabs/:id/items', ([tabId], _, b) => call('item_add', { ...b, tabId })),
  r('POST', '/api/core/tabs/:id/payments', ([tabId], _, b) =>
    call('payment_create', { ...b, tabId }),
  ),
  r('POST', '/api/core/tabs/:id/close', ([id]) => call('tab_close', { id })),
  r('PATCH', '/api/core/items/:id', ([id], _, b) => call('item_update', { ...b, id })),
  r('POST', '/api/core/items/:id/void', ([id], _, b) => call('item_void', { ...b, id })),
  r('POST', '/api/core/items/:id/comp', ([id], _, b) => call('item_comp', { ...b, id })),
  r('GET', '/api/core/payments', (_, q) => call('payments_list', q)),
  r('POST', '/api/core/payments/:id/confirm', ([id], _, b) =>
    call('payment_confirm', { ...b, id }),
  ),
  r('POST', '/api/core/payments/:id/reject', ([id], _, b) => call('payment_reject', { ...b, id })),

  // Jornada y gastos
  r('GET', '/api/core/cash-closures/current', () => call('cash_current')),
  r('GET', '/api/core/cash-closures/status', () => call('shift_status')),
  r('GET', '/api/core/cash-closures', (_, q) => call('cash_closures_list', q)),
  r('POST', '/api/core/cash-closures', (_, __, b) => call('cash_open', b)),
  r('POST', '/api/core/cash-closures/:id/close', ([id], _, b) => call('cash_close', { ...b, id })),
  r('GET', '/api/core/expense-categories', () => call('expense_categories_list')),
  r('POST', '/api/core/expense-categories', (_, __, b) => call('expense_category_create', b)),
  r('PATCH', '/api/core/expense-categories/:id', ([id], _, b) =>
    call('expense_category_update', { ...b, id }),
  ),
  r('GET', '/api/core/expenses', (_, q) => call('expenses_list', q)),
  r('POST', '/api/core/expenses', (_, __, b) => call('expense_create', b)),
  r('PATCH', '/api/core/expenses/:id', ([id], _, b) => call('expense_update', { ...b, id })),

  // Reportes
  r('GET', '/api/core/reports/monthly', (_, q) => call('report_monthly', q, 'monthly-summary')),
  r('GET', '/api/core/reports/products', (_, q) => call('report_products', q)),
  r('GET', '/api/core/reports/top-expenses', (_, q) => call('report_top_expenses', q)),
  r('GET', '/api/core/reports/voids-comps', (_, q) => call('report_voids_comps', q)),

  // Pedidos de tienda
  r('GET', '/api/counter/orders', (_, q) => call('orders_list', q)),
  r('POST', '/api/counter/orders', (_, __, b) => call('order_create', b)),
  r('GET', '/api/counter/orders/:id', ([id]) => call('order_get', { id })),
  r('PATCH', '/api/counter/orders/:id', ([id], _, b) => call('order_update', { ...b, id })),
  r('POST', '/api/counter/orders/:id/pay', ([id], _, b) => call('order_pay', { ...b, id })),
  r('POST', '/api/counter/orders/:id/deliver', ([id]) => call('order_deliver', { id })),
  r('POST', '/api/counter/orders/:id/cancel', ([id], _, b) => call('order_cancel', { ...b, id })),

  // Mesas
  r('GET', '/api/orders/tables', () => call('tables_list')),
  r('GET', '/api/orders/tables/all', () => call('tables_all')),
  r('POST', '/api/orders/tables', (_, __, b) => call('table_create', b)),
  r('PATCH', '/api/orders/tables/:id', ([id], _, b) => call('table_update', { ...b, id })),
  r('POST', '/api/orders/tables/:id/open', ([id]) => call('table_open', { id })),
  r('PATCH', '/api/orders/tabs/:id/table', ([id], _, b) => call('tab_move', { ...b, id })),

  // Preparación
  r('GET', '/api/prep/areas', () => call('prep_areas')),
  r('GET', '/api/prep/areas/:id/queue', ([areaId]) => call('prep_queue', { areaId })),
  r('POST', '/api/prep/items/:id/deliver', ([id]) => call('prep_deliver', { id })),
  r('POST', '/api/prep/items/:id/undo', ([id]) => call('prep_undo', { id })),

  // Tiempo
  r('GET', '/api/timer/board', () => call('timer_board')),
  r('POST', '/api/timer/resources/:id/blocks', ([resourceId], _, b) =>
    call('timer_add_block', { ...b, resourceId }),
  ),
  r('POST', '/api/timer/sessions/:id/end', ([id]) => call('timer_end', { id })),
  r('GET', '/api/timer/resources', () => call('timer_resources')),
  r('POST', '/api/timer/resources', (_, __, b) => call('timer_resource_create', b)),
  r('PATCH', '/api/timer/resources/:id', ([id], _, b) =>
    call('timer_resource_update', { ...b, id }),
  ),
  r('GET', '/api/timer/sessions/review', () => call('timer_review_list')),
  r('POST', '/api/timer/sessions/:id/review', ([id]) => call('timer_review', { id })),

  // Existencias
  r('GET', '/api/stock/items', () => call('stock_items')),
  r('GET', '/api/stock/(products|supplies)/:id/movements', ([kind, id]) =>
    call('stock_history', { kind: kindOf(kind), id }),
  ),
  r('POST', '/api/stock/(products|supplies)/:id/movements', ([kind, id], _, { type, ...b }) =>
    call(type === 'purchase' ? 'stock_purchase' : 'stock_waste', { ...b, kind: kindOf(kind), id }),
  ),
  r(
    'POST',
    '/api/stock/(products|supplies)/:id/movements/:movementId/void',
    ([kind, id, movementId], _, b) =>
      call('stock_void', { ...b, kind: kindOf(kind), id, movementId }),
  ),
  r('POST', '/api/stock/(products|supplies)/:id/count', ([kind, id], _, b) =>
    call('stock_count', { ...b, kind: kindOf(kind), id }),
  ),
  r('POST', '/api/stock/boxes', (_, __, b) => call('stock_box_purchase', b)),
  r('POST', '/api/stock/supplies', (_, __, b) => call('supply_create', b)),
  r('PATCH', '/api/stock/supplies/:id', ([id], _, b) => call('supply_update', { ...b, id })),
  r('PATCH', '/api/stock/products/:id/minimum', ([id], _, b) =>
    call('stock_product_minimum', { ...b, id }),
  ),
  r('POST', '/api/stock/closures', (_, __, b) => call('stock_close_week', b)),
  r('GET', '/api/stock/warehouse', () => call('warehouse')),
  r('POST', '/api/stock/requests', (_, __, b) => call('purchase_request_save', b)),
  r('POST', '/api/stock/requests/:id/cancel', ([id]) => call('purchase_request_cancel', { id })),
  r('POST', '/api/stock/requests/:id/buy', ([id], _, b) =>
    call('purchase_request_buy', { ...b, id }),
  ),
  r('GET', '/api/stock/report', () => call('stock_report')),
  r('GET', '/api/stock/report/margins', (_, q) => call('stock_margins', q)),
];

/** La llamada a la base para una ruta, o null si la ruta no existe (la pantalla recibe 404). */
export function resolveRoute(method: Method, path: string, body: unknown): RpcCall | null {
  const [pathname = '', search = ''] = path.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  const args = body && typeof body === 'object' && !Array.isArray(body) ? (body as Args) : {};
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(pathname);
    if (match) return route.build(match.slice(1).map(decodeURIComponent), query, args);
  }
  return null;
}
