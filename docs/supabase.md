# Puesta en marcha (lo que hace Kevin, una sola vez)

Unos 15 minutos. Todo lo demás ya está en el repo.

## 1. Proyecto en Supabase

1. https://supabase.com → **New project**. Nombre `restaurante`; región **East US** (la más cercana a
   Guatemala con plan gratis). Guarda la **contraseña de la base** en tu gestor de contraseñas.
2. **Authentication → Sign In / Providers → Email**: desactiva **Confirm email**. El correo gratis de
   Supabase manda muy pocos por hora y el personal no podría activar su cuenta. (La seguridad no
   depende de eso: sin código de invitación una cuenta no ve nada.)
3. **Authentication → URL Configuration**: Site URL `https://<tu-usuario>.github.io/restaurante/` y
   agrega `http://127.0.0.1:5180` en Redirect URLs.

## 2. `.env` local

Copia `.env.example` a `.env` y llena:

- `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`: **Project Settings → API** (Project URL y la
  publishable/anon key).
- `SUPABASE_DB_URL`: botón **Connect** → **Session pooler** (la directa es solo IPv6). Reemplaza
  `[YOUR-PASSWORD]` por la contraseña del paso 1.

## 3. Base y negocio (desde la raíz del repo)

```powershell
npm run db:migrate
node scripts/db.ts bootstrap --name "Donde los Grillos" --slug dlg --owner "Kevin"
node scripts/db.ts seed-dlg --slug dlg
```

`db:bootstrap` imprime el **código del dueño** (vence en 7 días).

## 4. Probar en local

```powershell
npm run dev
```

Abre http://127.0.0.1:5180 → **Es mi primera vez: crear cuenta** → escribe el código. Ya eres dueño:
en **Negocio → Personal** creas a cada persona y le das su código.

## 5. Publicar en GitHub Pages (cuando lo apruebes)

1. Crea el repo `restaurante` en GitHub (puede ser privado solo con GitHub Pro; si es gratis, público:
   el código no tiene secretos).
2. **Settings → Pages → Source: GitHub Actions**.
3. **Settings → Secrets and variables → Actions → Variables**: `VITE_SUPABASE_URL` y
   `VITE_SUPABASE_ANON_KEY` (son públicas por diseño; nunca pongas ahí `SUPABASE_DB_URL`).
4. Push a `main`: el workflow `pages.yml` corre las pruebas y publica.

## Después

- El plan gratis pausa un proyecto tras 7 días sin uso: un restaurante que abre a diario no se pausa.
- Respaldo: **Database → Backups** (diario en el plan gratis, 7 días) y, para uno propio,
  `pg_dump "$env:SUPABASE_DB_URL" -Fc -f respaldo.dump` (necesita el cliente de Postgres).
