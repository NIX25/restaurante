-- Base: negocios, personal, permisos y las piezas que usa cada función expuesta.
--
-- Modelo de seguridad (docs/arquitectura.md):
--   * Las tablas viven en el esquema `app`, que PostgREST no expone. RLS activa y sin políticas:
--     nadie las lee ni escribe por la API.
--   * El navegador solo llama funciones `public.*(p jsonb)`: SECURITY DEFINER, con search_path vacío.
--     Cada una valida sus argumentos, resuelve quién llama (auth.uid() + x-business-id) y exige su permiso.
--   * Los errores salen con SQLSTATE PTxxx: PostgREST responde ese estado HTTP y el código en `message`.

create schema if not exists app;
revoke all on schema app from public;
-- Solo para evaluar la política de public.change_signals; sin permisos sobre tablas ni funciones.
grant usage on schema app to authenticated;

-- ── Negocios ───────────────────────────────────────────────────────────────────────────────────

create table app.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  timezone text not null default 'America/Guatemala',
  currency text not null default 'GTQ' check (currency ~ '^[A-Z]{3}$'),
  theme jsonb not null default '{}' check (jsonb_typeof(theme) = 'object'),
  -- Un objeto por módulo: {"core": {"card_surcharge": 0.05, ...}, "stock": {...}}.
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table app.business_modules (
  business_id uuid not null references app.businesses (id),
  module_id text not null check (module_id in ('orders', 'prep', 'timer', 'stock')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (business_id, module_id)
);

-- Qué roles tienen cada permiso (antes, los manifiestos de cada módulo). El dueño los tiene todos.
create table app.permissions (
  permission text primary key check (permission ~ '^[a-z]+\.[a-z_.]+$'),
  module_id text not null check (module_id in ('core', 'orders', 'prep', 'timer', 'stock')),
  roles text[] not null
);

insert into app.permissions (permission, module_id, roles) values
  ('core.catalog.read', 'core', '{waiter,cashier,kitchen,bar}'),
  ('core.tabs.read', 'core', '{waiter,cashier}'),
  ('core.tabs.open', 'core', '{waiter,cashier}'),
  ('core.items.add', 'core', '{waiter,cashier}'),
  ('core.items.late_entry', 'core', '{waiter,cashier}'),
  ('core.items.edit_in_window', 'core', '{waiter}'),
  ('core.items.modify', 'core', '{cashier}'),
  ('core.payments.manage', 'core', '{cashier}'),
  ('core.payments.collect', 'core', '{waiter}'),
  ('core.cash.manage', 'core', '{cashier}'),
  ('core.items.comp', 'core', '{}'),
  ('core.catalog.manage', 'core', '{}'),
  ('core.expenses.manage', 'core', '{}'),
  ('core.expenses.drawer', 'core', '{cashier}'),
  ('core.reports.read', 'core', '{}'),
  ('core.staff.manage', 'core', '{}'),
  ('core.audit.read', 'core', '{}'),
  ('orders.tables.read', 'orders', '{waiter,cashier}'),
  ('orders.tables.manage', 'orders', '{}'),
  ('prep.use', 'prep', '{kitchen,bar}'),
  ('timer.use', 'timer', '{waiter,cashier}'),
  ('timer.review', 'timer', '{}'),
  ('timer.manage', 'timer', '{}'),
  ('stock.read', 'stock', '{cashier}'),
  ('stock.record', 'stock', '{cashier}'),
  ('stock.count', 'stock', '{}'),
  ('stock.costs', 'stock', '{}'),
  ('stock.void', 'stock', '{}'),
  ('stock.manage', 'stock', '{}');

create table app.menu_entries (
  module_id text not null,
  label text not null,
  path text not null,
  permission text not null references app.permissions (permission),
  sort integer not null default 0,
  primary key (module_id, path)
);

insert into app.menu_entries (module_id, label, path, permission, sort) values
  ('orders', 'Mesas', '/mesas', 'orders.tables.read', 0),
  ('prep', 'Pedidos', '/preparacion', 'prep.use', 1);

-- ── Personal ───────────────────────────────────────────────────────────────────────────────────

-- Una persona puede trabajar en varios negocios: una fila por negocio. `user_id` queda vacío hasta
-- que canjea su código de invitación desde su propia cuenta.
create table app.staff (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  user_id uuid references auth.users (id),
  name text not null check (length(trim(name)) between 1 and 80),
  role text not null check (role in ('owner', 'cashier', 'waiter', 'kitchen', 'bar')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, user_id)
);
create index staff_user_id_idx on app.staff (user_id);
create index staff_business_role_idx on app.staff (business_id, role);

-- El código se muestra una sola vez; se guarda su sha256.
create table app.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  staff_id uuid not null,
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (business_id, staff_id) references app.staff (business_id, id),
  foreign key (business_id, created_by) references app.staff (business_id, id),
  constraint staff_invitations_single_outcome check (redeemed_at is null or revoked_at is null)
);
create index staff_invitations_staff_idx on app.staff_invitations (business_id, staff_id);
create index staff_invitations_created_by_idx on app.staff_invitations (business_id, created_by);

-- ── Avisos en tiempo real ──────────────────────────────────────────────────────────────────────

-- Una fila por negocio y tema; cada cambio la toca. El navegador escucha sus filas (Realtime) y
-- vuelve a pedir sus datos: el aviso nunca lleva datos del negocio.
create table public.change_signals (
  business_id uuid not null references app.businesses (id),
  topic text not null check (topic in ('tabs', 'tables', 'timer', 'prep', 'cash', 'catalog')),
  changed_at timestamptz not null default now(),
  primary key (business_id, topic)
);

create function app.my_business_ids() returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select s.business_id from app.staff s
  where s.user_id = auth.uid() and s.active
$$;
revoke all on function app.my_business_ids() from public;
grant execute on function app.my_business_ids() to authenticated;

alter table public.change_signals enable row level security;
revoke all on public.change_signals from anon, authenticated;
grant select on public.change_signals to authenticated;
create policy change_signals_own on public.change_signals
  for select to authenticated
  using (business_id in (select app.my_business_ids()));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.change_signals;
  end if;
end $$;

-- ── Errores ────────────────────────────────────────────────────────────────────────────────────

-- PTxxx: PostgREST responde con ese estado HTTP; el código va en `message`, el campo en `detail`.
create function app.fail(status integer, code text, field text default null) returns void
language plpgsql
as $$
begin
  raise exception using errcode = 'PT' || status::text, message = code, detail = coalesce(field, '');
end $$;

create function app.invalid(field text) returns void
language sql
as $$ select app.fail(400, 'validation_error', field) $$;

-- ── Argumentos: cada función recibe un objeto JSON y lo valida como antes lo hacía Zod ──────────

create function app.only_keys(p jsonb, allowed text[]) returns void
language plpgsql
as $$
declare k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    perform app.invalid('');
  end if;
  for k in select jsonb_object_keys(p) loop
    if not k = any (allowed) then
      perform app.invalid(k);
    end if;
  end loop;
end $$;

-- Presente y distinto de null.
create function app.has(p jsonb, k text) returns boolean
language sql immutable
as $$ select p ? k and jsonb_typeof(p -> k) <> 'null' $$;

create function app.arg_text(p jsonb, k text, max_len integer, required boolean default true)
returns text
language plpgsql
as $$
declare v text;
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'string' then perform app.invalid(k); end if;
  v := trim(p ->> k);
  if length(v) < 1 or length(v) > max_len then perform app.invalid(k); end if;
  return v;
end $$;

create function app.arg_int(p jsonb, k text, min_v integer, max_v integer, required boolean default true)
returns integer
language plpgsql
as $$
declare v numeric;
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'number' then perform app.invalid(k); end if;
  v := (p ->> k)::numeric;
  if v <> trunc(v) or v < min_v or v > max_v then perform app.invalid(k); end if;
  return v::integer;
end $$;

create function app.arg_bool(p jsonb, k text, required boolean default true) returns boolean
language plpgsql
as $$
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'boolean' then perform app.invalid(k); end if;
  return (p ->> k)::boolean;
end $$;

-- Dinero como texto decimal: hasta 10 enteros y 2 decimales ("40", "17.5", "17.50").
create function app.arg_money(p jsonb, k text, required boolean default true, positive boolean default false)
returns numeric
language plpgsql
as $$
declare v numeric(12, 2);
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'string' or (p ->> k) !~ '^\d{1,10}(\.\d{1,2})?$' then
    perform app.invalid(k);
  end if;
  v := (p ->> k)::numeric(12, 2);
  if positive and v <= 0 then perform app.invalid(k); end if;
  return v;
end $$;

create function app.arg_uuid(p jsonb, k text, required boolean default true) returns uuid
language plpgsql
as $$
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'string'
     or (p ->> k) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform app.invalid(k);
  end if;
  return (p ->> k)::uuid;
end $$;

create function app.arg_enum(p jsonb, k text, allowed text[], required boolean default true)
returns text
language plpgsql
as $$
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'string' or not (p ->> k) = any (allowed) then
    perform app.invalid(k);
  end if;
  return p ->> k;
end $$;

-- Instante ISO 8601 con zona ("2026-12-31T20:15:00-06:00").
create function app.arg_instant(p jsonb, k text, required boolean default true) returns timestamptz
language plpgsql
as $$
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'string'
     or (p ->> k) !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$' then
    perform app.invalid(k);
  end if;
  begin
    return (p ->> k)::timestamptz;
  exception when others then
    perform app.invalid(k);
  end;
end $$;

-- Fecha local `YYYY-MM-DD`.
create function app.arg_date(p jsonb, k text, required boolean default true) returns date
language plpgsql
as $$
begin
  if not app.has(p, k) then
    if required then perform app.invalid(k); end if;
    return null;
  end if;
  if jsonb_typeof(p -> k) <> 'string' or (p ->> k) !~ '^\d{4}-\d{2}-\d{2}$' then
    perform app.invalid(k);
  end if;
  begin
    return (p ->> k)::date;
  exception when others then
    perform app.invalid(k);
  end;
end $$;

-- Mes `YYYY-MM`: devuelve su primer día.
create function app.arg_month(p jsonb, k text default 'month') returns date
language plpgsql
as $$
begin
  if jsonb_typeof(p -> k) is distinct from 'string' or (p ->> k) !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    perform app.invalid(k);
  end if;
  return ((p ->> k) || '-01')::date;
end $$;

-- `from` y `to` (días locales incluidos), de 1 a 92 días.
create function app.arg_range(p jsonb, out from_day date, out to_day date)
language plpgsql
as $$
begin
  from_day := app.arg_date(p, 'from');
  to_day := app.arg_date(p, 'to');
  if to_day - from_day + 1 not between 1 and 92 then perform app.invalid('to'); end if;
end $$;

-- Hora real de algo: ahora, salvo que el cliente diga otra; nunca en el futuro (60 s de tolerancia
-- por relojes, y dentro de la tolerancia se recorta a ahora). Registro posterior exige la hora.
create function app.occurred_at(p jsonb) returns timestamptz
language plpgsql
as $$
declare requested timestamptz := app.arg_instant(p, 'occurredAt', false);
begin
  if coalesce(app.arg_bool(p, 'lateEntry', false), false) and requested is null then
    perform app.invalid('occurredAt');
  end if;
  if requested is null then return now(); end if;
  if requested > now() + interval '60 seconds' then
    perform app.fail(422, 'future_occurred_at');
  end if;
  return least(requested, now());
end $$;

-- ── Fechas ─────────────────────────────────────────────────────────────────────────────────────

create function app.iso(ts timestamptz) returns text
language sql stable
as $$ select to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- Instante en que empieza el día local `d` en la zona `tz`.
create function app.day_start(d date, tz text) returns timestamptz
language sql stable
as $$ select d::timestamp at time zone tz $$;

create function app.local_date(ts timestamptz, tz text) returns date
language sql stable
as $$ select (ts at time zone tz)::date $$;

-- ── Contexto de la petición ────────────────────────────────────────────────────────────────────

create type app.context as (
  business_id uuid,
  staff_id uuid,
  role text,
  timezone text,
  settings jsonb
);

-- Quién llama y en qué negocio. El negocio llega en la cabecera `x-business-id`; si la persona
-- trabaja en uno solo, no hace falta.
create function app.ctx() returns app.context
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  wanted text := nullif(current_setting('request.headers', true), '')::json ->> 'x-business-id';
  found integer;
  result app.context;
begin
  if uid is null then perform app.fail(401, 'unauthenticated'); end if;
  if wanted is not null
     and wanted !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform app.fail(400, 'invalid_business');
  end if;
  select count(*) into found
  from app.staff s join app.businesses b on b.id = s.business_id
  where s.user_id = uid and s.active and b.active
    and (wanted is null or s.business_id = wanted::uuid);
  if found = 0 then perform app.fail(403, 'not_staff'); end if;
  if found > 1 then perform app.fail(409, 'business_required'); end if;
  select s.business_id, s.id, s.role, b.timezone, b.settings into result
  from app.staff s join app.businesses b on b.id = s.business_id
  where s.user_id = uid and s.active and b.active
    and (wanted is null or s.business_id = wanted::uuid);
  -- Quién hace el cambio, para los disparadores de los módulos (existencias corrige ventas).
  perform set_config('app.actor', result.staff_id::text, true);
  return result;
end $$;

create function app.module_active(business uuid, module text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select module = 'core' or exists (
    select 1 from app.business_modules m
    where m.business_id = business and m.module_id = module and m.active
  )
$$;

create function app.can(c app.context, perm text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from app.permissions p
    where p.permission = perm
      and app.module_active(c.business_id, p.module_id)
      and (c.role = 'owner' or c.role = any (p.roles))
  )
$$;

-- El contexto, o 403: `module_inactive` si el negocio no usa el módulo, `forbidden` si el rol no alcanza.
create function app.require(perm text) returns app.context
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.ctx();
  module text;
begin
  select p.module_id into module from app.permissions p where p.permission = perm;
  if module is null then perform app.fail(500, 'unknown_permission'); end if;
  if not app.module_active(c.business_id, module) then perform app.fail(403, 'module_inactive'); end if;
  if not app.can(c, perm) then perform app.fail(403, 'forbidden'); end if;
  return c;
end $$;

-- Pasa con al menos uno de los permisos.
create function app.require_any(perms text[]) returns app.context
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.ctx();
  perm text;
begin
  foreach perm in array perms loop
    if app.can(c, perm) then return c; end if;
  end loop;
  perform app.fail(403, 'forbidden');
  return null;
end $$;

-- Un ajuste de un módulo (`core.card_surcharge`...).
create function app.setting(c app.context, module text, key text) returns jsonb
language sql stable
as $$ select c.settings -> module -> key $$;

-- ── Auditoría y avisos ─────────────────────────────────────────────────────────────────────────

create function app.signal(business uuid, topics text[]) returns void
language sql security definer set search_path = ''
as $$
  insert into public.change_signals (business_id, topic, changed_at)
  select business, t, now() from unnest(topics) as t
  on conflict (business_id, topic) do update set changed_at = excluded.changed_at
$$;

-- ── Permisos de ejecución ──────────────────────────────────────────────────────────────────────

-- Se llama al final de cada migración: las funciones de `public` solo las ejecuta `authenticated`;
-- las de `app`, nadie desde fuera (las usan las de `public`, que corren como su dueño).
create function app.lock_down_functions() returns void
language plpgsql
as $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, n.nspname as schema
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'app') and p.prokind = 'f'
      and p.proowner = (select oid from pg_roles where rolname = current_user)
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f.sig);
    end if;
    if f.schema = 'public' then
      execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.sig::text <> 'app.my_business_ids()' then
      execute format('revoke all on function %s from authenticated', f.sig);
    end if;
  end loop;
end $$;

alter table app.businesses enable row level security;
alter table app.business_modules enable row level security;
alter table app.permissions enable row level security;
alter table app.menu_entries enable row level security;
alter table app.staff enable row level security;
alter table app.staff_invitations enable row level security;

select app.lock_down_functions();
