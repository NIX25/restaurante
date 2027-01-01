# restaurante

Sistema de Donde los Grillos (y, con `business_id`, de otros negocios): mesas, cocina y barra,
billar por tiempo, caja, gastos, existencias y reportes. Sucesor de `../plataforma` (archivada en el
tag `archive/docker-2026-12-31`). Arquitectura y decisiones: `docs/arquitectura.md`. Qué se portó y
qué falta: `docs/migracion.md`. Negocio y glosario: `../negocios/vault/reference/project.md` (el
modelo de datos y las reglas siguen valiendo, salvo lo que cambia `docs/arquitectura.md`).

## Stack

React 19 + Vite + Tailwind v4 (tema propio en `src/ui/tokens.css`) · Supabase (Postgres 17, Auth,
Realtime) · GitHub Pages · Vitest + PGlite · TypeScript estricto · Node 24 · sin Docker.

## Estructura

```text
src/                app (pantallas, arranque, módulos); src/ui: componentes y tema
src/data/           adaptador: rutas /api/... → funciones RPC de Supabase (routes.ts)
src/contract/       tipos de respuesta (DTO) · src/domain: lógica pura de solo lectura
supabase/migrations SQL numerado: tablas en `app`, funciones `public.*(p jsonb)`
scripts/            db.ts (migrate, status, bootstrap, seed-dlg) y datos de DLG
tests/db            pruebas de la base con PGlite · tests/web: pruebas del front
```

## Comandos

- `npm run dev` → http://127.0.0.1:5180 (necesita `.env` con `VITE_SUPABASE_*`)
- `npm run ci` (lint + formato + tipos + pruebas + build) · `npm test` · `npm run test:db`
- `npm run db:status` · `npm run db:migrate` (usa `SUPABASE_DB_URL` del `.env`)
- `npm run db:audit` revisa el aislamiento entre negocios · `npm run db:backup` respalda todo en
  `~/Trabajo/_respaldos/negocios/` (o `BACKUP_DIR`) y prueba la restauración en memoria en el acto ·
  `npm run db:restore-test -- --file <respaldo.json.gz>` vuelve a probar uno guardado. Respaldar antes de cada migración.
- `node scripts/db.ts bootstrap --name "..." --slug x --owner "..."` imprime el código del dueño (con node directo: npm parte los nombres con espacios en Windows)
- `node scripts/db.ts seed-dlg --slug dlg` carga menú, mesas, billar y tema (solo en negocio vacío)

## Reglas de oro

1. Todo lo que escribe dinero o cambia datos es una función SQL `SECURITY DEFINER` con
   `search_path = ''`, que valida `p`, llama a `app.require('<permiso>')` y filtra por `business_id`.
2. Las tablas viven en `app` (no expuesto), con RLS activa y sin políticas. `anon` no ejecuta nada.
3. Toda tabla de negocio lleva `business_id` y FK compuestas `(business_id, id)`.
4. Nada se borra: se desactiva (`active`) o se anula (`voided`). Auditoría y movimientos solo se agregan.
5. Pedidos guardan `unit_price`; pagos guardan el recargo aparte (`surcharge`); todo guarda `occurred_at`.
6. Una migración aplicada no se edita: se agrega otra. Al final de cada una, `select app.lock_down_functions();`.
7. Cada función nueva lleva prueba en `tests/db` (incluido qué rol NO puede) y su ruta en `src/data/routes.ts`.
8. Configuración por variables de entorno; `VITE_*` es pública. La contraseña de la base solo en `.env`.

## Convenciones

- Código, tablas y commits en inglés sin tildes; textos de interfaz en español.
- Errores: `app.fail(estado, 'codigo')` → PostgREST responde ese estado; el texto en español vive en
  `src/api/error-messages.ts`.
- Dependencias con versión exacta. Sin `console.log` ni código comentado.
- Ramas `main` / `develop` / `feature-*`. Commit y push solo cuando Kevin lo pide.

## Prohibido

Leer o editar `.env` (usa `.env.example`) · poner la clave `service_role` o la contraseña de la base en
el front · políticas RLS que abran tablas de `app` · borrar datos en producción.
