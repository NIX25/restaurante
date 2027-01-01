# Arquitectura

```text
Celular / tablet / PC ──HTTPS──► GitHub Pages (HTML + JS estático)
        │
        ├── Supabase Auth ........ correo y contraseña de cada persona
        ├── PostgREST /rpc/* ..... funciones public.*(p jsonb) → tablas en `app`
        └── Realtime ............. filas de public.change_signals de su negocio
```

## Cómo entra una persona

1. Crea su cuenta (correo y contraseña) o entra con ella.
2. Si aún no tiene puesto, escribe el código de 10 letras que le dio el dueño (`redeem_invitation`).
3. Si trabaja en varios negocios, elige uno; el front lo manda en la cabecera `x-business-id`.
4. `session` devuelve negocio, tema, rol, permisos, módulos y menú. Las pantallas se dibujan con eso.

## Cómo se protege

- El navegador solo llama funciones. Cada una: valida el objeto `p` (claves conocidas, tipos,
  límites), resuelve quién llama (`app.ctx()`: `auth.uid()` + puesto activo en el negocio pedido),
  exige su permiso (`app.require`) y filtra todo por `business_id`.
- Las tablas están en el esquema `app`, que PostgREST no expone; además RLS activa sin políticas.
- FK compuestas `(business_id, id)`: la base impide que un dato apunte a otro negocio.
- `anon` no ejecuta ninguna función; `authenticated` solo las de `public`.
- El tiempo real no lleva datos: solo "cambió `tabs`", y la RLS de `change_signals` solo deja ver
  las filas de tus negocios. La pantalla vuelve a pedir sus datos por las funciones.
- El dinero lo calcula la base: total de la cuenta, recargo de tarjeta (techo al centavo), bloques de
  billar, costo promedio, efectivo esperado.

## Decisiones (tomadas por Claude el 2026-12-31; cámbialas si no te cuadran)

| Decisión                                                 | Por qué                                                                                                                                      | Descartado                                                                          |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Lógica en funciones Postgres (RPC), no en Edge Functions | El plan gratis limita las invocaciones de Edge Functions (500k/mes) y no las llamadas a la base; sin arranques en frío ni un segundo runtime | Edge Functions con el Express viejo; lógica en el navegador (inseguro)              |
| Tablas en esquema `app` + RLS sin políticas              | Doble barrera: ni expuestas ni legibles aunque alguien abra el esquema                                                                       | Tablas en `public` con políticas por tabla (más superficie y más fácil equivocarse) |
| Un solo objeto `p jsonb` por función, validado en SQL    | El adaptador del front es trivial y la validación queda del lado que no se puede saltar                                                      | Parámetros sueltos por función; validar solo con Zod en el navegador                |
| Adaptador de rutas (`src/data/routes.ts`)                | Las ~65 llamadas de las pantallas no cambian: se reutiliza el front casi entero                                                              | Reescribir cada pantalla con llamadas nuevas                                        |
| `business_id` + FK compuestas                            | Pediste una sola base con `business_id`; las FK compuestas dan el aislamiento que antes daba una base por negocio                            | Esquema por negocio; una base por negocio (no cabe en el plan gratis)               |
| Códigos de invitación (sha256, 7 días, un uso)           | Reemplaza al SSO sin guardar contraseñas propias; el dueño da de alta sin panel de plataforma                                                | Crear usuarios con la clave de servicio (necesitaría un servidor)                   |
| Disparadores para Existencias y Tiempo                   | Son el "evento interno" de antes: el núcleo no llama a los módulos                                                                           | Llamadas directas del núcleo al módulo                                              |
| Vista `app.charge_lines` que el módulo Tiempo reemplaza  | El núcleo suma cargos de módulos sin conocer sus tablas                                                                                      | Sumar bloques de billar desde el núcleo                                             |
| Resumen mensual armado en el navegador                   | Es solo lectura; reutiliza `summary-builder` ya probado en vez de reescribir el reparto proporcional en SQL                                  | Todo el reparto en SQL                                                              |
| PGlite para probar la base                               | Postgres real en WASM: pruebas en segundos, sin Docker, también en GitHub Actions                                                            | Docker/Supabase local (justo lo que hacía lenta la PC)                              |
| Migraciones con script propio (`ops.migrations`)         | Solo necesita la cadena de conexión; detecta migraciones editadas                                                                            | Supabase CLI (otra herramienta y su Docker para varios comandos)                    |
| HashRouter (`#/caja`)                                    | GitHub Pages no reescribe rutas: recargar en `/caja` daría 404                                                                               | BrowserRouter + truco de 404.html                                                   |
| Sesión en el navegador (localStorage, PKCE)              | App estática sin servidor propio; es el estándar de supabase-js                                                                              | Cookies httpOnly (necesitan un servidor)                                            |

## Se aleja del documento de diseño (project.md), a propósito

- **Una base por negocio → una base con `business_id`** (pedido de Kevin, 2026-12-31).
- **SSO aparte → Supabase Auth + códigos de invitación.** Ya no hay membresías ni bloqueo por falta de pago.
- **Subdominio por negocio → un solo sitio;** el negocio sale de la cuenta (y del selector si son varios).
- **Panel de la plataforma → no existe por ahora.** Alta de negocio con `npm run db:bootstrap`; ajustes
  (recargo, ventana de 5 min, cobro de meseros) y módulos se cambian en la base (SQL).
- **VPS, Caddy y Docker → GitHub Pages + Supabase Cloud.** Camino a servidor propio: `pg_dump` de
  Supabase a un Postgres propio (self-hosted Supabase o Postgres + PostgREST) sin tocar el front.
