# Migración desde `plataforma` (2026-12-31)

Origen: `../plataforma`, rama `feat/stock`, tag `archive/docker-2026-12-31`. Respaldo de bases,
imágenes y volúmenes en `~/Trabajo/_respaldos/docker-2026-12-31` (ver su `LEEME.md`; restauración probada).

## Qué se portó

| Parte                                      | En plataforma                                   | Aquí                                                                   |
| ------------------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------------- |
| Esquema de negocio (24 tablas)             | Drizzle, una base por negocio                   | `0002_core_tables.sql`, con `business_id` y FK compuestas              |
| BD de control (negocios, módulos, ajustes) | `platform_control`                              | `app.businesses` (ajustes en `settings` jsonb), `app.business_modules` |
| Permisos por rol (manifiestos)             | TypeScript                                      | `app.permissions` + `app.menu_entries`                                 |
| Identidad y personal                       | SSO + `staff`                                   | Supabase Auth + `app.staff` + `app.staff_invitations` (`0003`)         |
| Catálogo y combos                          | `core/api/catalog`                              | `0004_catalog.sql`                                                     |
| Cuentas, pedidos, combos, pagos, recargo   | `core/api/tabs`                                 | `0005_tabs.sql`                                                        |
| Jornada, gastos, reportes, auditoría       | `core/api/cash`, `expenses`, `reports`, `audit` | `0006`, `0003`                                                         |
| Mesas y preparación                        | `modules/orders`, `modules/prep`                | `0007_orders_prep.sql`                                                 |
| Tiempo (billar)                            | `modules/timer`                                 | `0008_timer.sql` (vista de cargos + disparador de créditos de combo)   |
| Existencias                                | `modules/stock`                                 | `0009_stock.sql` (disparadores de ventas y correcciones)               |
| Tiempo real                                | Socket.IO                                       | Supabase Realtime sobre `public.change_signals`                        |
| Front (pantallas, UI, tema, fuentes)       | `apps/web`, `packages/ui`                       | `src/` casi sin cambios; cliente HTTP → `src/data/supabase-api.ts`     |
| Pruebas                                    | Vitest + Postgres en Docker                     | Vitest + PGlite (`tests/db`), pruebas del front copiadas (`tests/web`) |
| Menú, mesas, billar y tema de DLG          | `packages/db/scripts/data`                      | `scripts/data`, `npm run db:seed-dlg`                                  |

Se mantuvieron las reglas: recargo con techo al centavo (Q40 → Q2.00, Q17.50 → Q0.88), ventana de
5 minutos del mesero, cortesía solo del dueño, pagos por hora real, efectivo tardío rechazado en
jornada cerrada (0016), cobro del mesero pendiente hasta que caja confirma (0022), cierre con nota si
no cuadra, billar por bloques con tolerancia y revisión, costo promedio y anulación de la última compra.

## Qué no se portó (a propósito)

- **SSO, emisor de tokens de dev, login de dev, maquetas `/design`** → reemplazados por Supabase Auth.
- **Panel de la plataforma (`apps/admin`, `admin-api`)** → alta por script; volver a hacerlo si llegan
  clientes que lo necesiten.
- **Logos subidos a la base (`business_assets`)** → el logo es un archivo en `public/brand/`.
- **Docker, Caddy, modo LAN, runbooks del VPS, e2e de Playwright** → no aplican; e2e queda pendiente.
- **Datos de dev** (`biz_minegocio`): quedan en el respaldo; no se migran.

## Pendiente

- e2e con Playwright contra un proyecto Supabase de pruebas.
- Pantalla para ajustes del negocio (recargo, cobro de meseros) y para reglas de combo con billar
  (hoy: SQL o la semilla).
- Siguiente pedido de Kevin que seguía abierto en plataforma: catálogo genérico (categorías libres,
  área opcional) — `vault/plans/10-catalogo-generico.md`.
