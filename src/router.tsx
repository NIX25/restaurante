import { Suspense, lazy } from 'react';
import { Outlet, createHashRouter } from 'react-router';
import { SessionGate } from './boot/BootGate';
import { Loading, ScreenCrashed } from './boot/screens';
import { AppShell } from './layout/AppShell';
import { CASH_PERMISSION, REQUEST_PERMISSION, TABS_PERMISSION } from './layout/nav';
import { NewOrder } from './modules/counter/new-order';
import { OrderDetail } from './modules/counter/order-detail';
import { OrdersScreen } from './modules/counter/orders-screen';
import { TablesScreen } from './modules/orders/tables-screen';
import { PrepScreen } from './modules/prep/prep-screen';
import { RequireCharge, RequireModule, RequirePermission } from './screens/guards';
import { HomeScreen } from './screens/home/home-screen';
import { ModuleRoute } from './screens/module-route';
import { CashDesk } from './screens/cash/cash-desk';
import { ChargeTab } from './screens/cash/charge-tab';
import { AddItems } from './screens/tab/add-items';
import { TabDetail } from './screens/tab/tab-detail';
import { TabsList } from './screens/tabs-list';

// Pantallas del dueño: se descargan al abrirlas (el celular del mesero no las necesita).
const BoxPurchase = lazy(() =>
  import('./screens/admin/stock/box-purchase').then((m) => ({ default: m.BoxPurchase })),
);
const WarehouseScreen = lazy(() =>
  import('./screens/admin/stock/warehouse-screen').then((m) => ({ default: m.WarehouseScreen })),
);
const AuditScreen = lazy(() =>
  import('./screens/admin/audit-screen').then((m) => ({ default: m.AuditScreen })),
);
const BilliardReview = lazy(() =>
  import('./screens/admin/billiard-review').then((m) => ({ default: m.BilliardReview })),
);
const ExpensesAdmin = lazy(() =>
  import('./screens/admin/expenses-admin').then((m) => ({ default: m.ExpensesAdmin })),
);
const ReportsScreen = lazy(() =>
  import('./screens/admin/reports-screen').then((m) => ({ default: m.ReportsScreen })),
);
const BusinessHub = lazy(() =>
  import('./screens/admin/business-hub').then((m) => ({ default: m.BusinessHub })),
);
const StaffAdmin = lazy(() =>
  import('./screens/admin/staff-admin').then((m) => ({ default: m.StaffAdmin })),
);
const StockReport = lazy(() =>
  import('./screens/admin/stock/stock-report').then((m) => ({ default: m.StockReport })),
);
const StockScreen = lazy(() =>
  import('./screens/admin/stock/stock-screen').then((m) => ({ default: m.StockScreen })),
);
const WeekClose = lazy(() =>
  import('./screens/admin/stock/week-close').then((m) => ({ default: m.WeekClose })),
);
const TablesAdmin = lazy(() =>
  import('./screens/admin/tables-admin').then((m) => ({ default: m.TablesAdmin })),
);
const ProductsScreen = lazy(() =>
  import('./screens/admin/products-screen').then((m) => ({ default: m.ProductsScreen })),
);

// Hash (#/caja): GitHub Pages no reescribe rutas a index.html, así que un enlace directo o
// recargar en /caja daría 404 con rutas normales.
export function createRouter() {
  return createHashRouter([
    {
      element: <SessionGate />,
      errorElement: <ScreenCrashed />,
      children: [
        {
          children: [
            {
              element: <AppShell />,
              children: [
                { index: true, element: <HomeScreen /> },
                {
                  path: 'tabs',
                  element: (
                    <RequirePermission permission={TABS_PERMISSION}>
                      <Outlet />
                    </RequirePermission>
                  ),
                  children: [
                    { index: true, element: <TabsList /> },
                    { path: ':id', element: <TabDetail /> },
                    {
                      path: ':id/cobrar',
                      element: (
                        <RequireCharge>
                          <ChargeTab />
                        </RequireCharge>
                      ),
                    },
                    {
                      path: ':id/agregar',
                      element: (
                        <RequirePermission permission="core.items.add">
                          <AddItems />
                        </RequirePermission>
                      ),
                    },
                  ],
                },
                {
                  path: 'pedidos',
                  element: (
                    <RequireModule module="counter">
                      <RequirePermission permission="counter.use">
                        <Outlet />
                      </RequirePermission>
                    </RequireModule>
                  ),
                  children: [
                    { index: true, element: <OrdersScreen /> },
                    { path: 'nuevo', element: <NewOrder /> },
                    { path: ':id', element: <OrderDetail /> },
                  ],
                },
                {
                  path: 'mesas',
                  element: (
                    <RequireModule module="orders">
                      <RequirePermission permission="orders.tables.read">
                        <TablesScreen />
                      </RequirePermission>
                    </RequireModule>
                  ),
                },
                {
                  path: 'preparacion',
                  element: (
                    <RequireModule module="prep">
                      <RequirePermission permission="prep.use">
                        <PrepScreen />
                      </RequirePermission>
                    </RequireModule>
                  ),
                },
                {
                  path: 'negocio',
                  element: (
                    <Suspense fallback={<Loading />}>
                      <Outlet />
                    </Suspense>
                  ),
                  children: [
                    { index: true, element: <BusinessHub /> },
                    {
                      path: 'mesas',
                      element: (
                        <RequireModule module="orders">
                          <RequirePermission permission="orders.tables.manage">
                            <TablesAdmin />
                          </RequirePermission>
                        </RequireModule>
                      ),
                    },
                    {
                      path: 'billar',
                      element: (
                        <RequireModule module="timer">
                          <RequirePermission permission="timer.review">
                            <BilliardReview />
                          </RequirePermission>
                        </RequireModule>
                      ),
                    },
                    {
                      path: 'compras',
                      element: (
                        <RequireModule module="stock">
                          <RequirePermission permission="stock.record">
                            <BoxPurchase />
                          </RequirePermission>
                        </RequireModule>
                      ),
                    },
                    {
                      path: 'existencias',
                      element: (
                        <RequireModule module="stock">
                          <RequirePermission permission="stock.read">
                            <StockScreen />
                          </RequirePermission>
                        </RequireModule>
                      ),
                    },
                    {
                      path: 'existencias/bodega',
                      element: (
                        <RequireModule module="stock">
                          <RequirePermission permission={REQUEST_PERMISSION}>
                            <WarehouseScreen />
                          </RequirePermission>
                        </RequireModule>
                      ),
                    },
                    {
                      path: 'existencias/cierre',
                      element: (
                        <RequireModule module="stock">
                          <RequirePermission permission="stock.count">
                            <WeekClose />
                          </RequirePermission>
                        </RequireModule>
                      ),
                    },
                    {
                      path: 'existencias/reporte',
                      element: (
                        <RequireModule module="stock">
                          <RequirePermission permission="stock.costs">
                            <StockReport />
                          </RequirePermission>
                        </RequireModule>
                      ),
                    },
                    {
                      path: 'personal',
                      element: (
                        <RequirePermission permission="core.staff.manage">
                          <StaffAdmin />
                        </RequirePermission>
                      ),
                    },
                    {
                      path: 'gastos',
                      element: (
                        <RequirePermission permission="core.expenses.manage">
                          <ExpensesAdmin />
                        </RequirePermission>
                      ),
                    },
                    {
                      path: 'reportes',
                      element: (
                        <RequirePermission permission="core.reports.read">
                          <ReportsScreen />
                        </RequirePermission>
                      ),
                    },
                    {
                      path: 'auditoria',
                      element: (
                        <RequirePermission permission="core.audit.read">
                          <AuditScreen />
                        </RequirePermission>
                      ),
                    },
                    {
                      path: 'productos',
                      element: (
                        <RequirePermission permission="core.catalog.manage">
                          <ProductsScreen />
                        </RequirePermission>
                      ),
                    },
                  ],
                },
                {
                  path: 'caja',
                  element: (
                    <RequirePermission permission={CASH_PERMISSION}>
                      <CashDesk />
                    </RequirePermission>
                  ),
                },
                { path: '*', element: <ModuleRoute /> },
              ],
            },
          ],
        },
      ],
    },
  ]);
}
