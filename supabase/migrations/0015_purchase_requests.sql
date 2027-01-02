-- Bodega (docs/plan-bodega.md): lista de compras dentro de Existencias. Cualquiera pide; dueño y caja
-- marcan lo comprado, que entra a existencias y deja su gasto. Pedir nunca mueve existencias.

-- ── Permisos que dependen de un ajuste del negocio ─────────────────────────────────────────────

-- Con `setting`, el permiso solo existe si el negocio lo encendió: settings -> módulo -> ajuste = true.
alter table app.permissions add column setting text;

create or replace function app.can(c app.context, perm text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from app.permissions p
    where p.permission = perm
      and app.module_active(c.business_id, p.module_id)
      and (p.setting is null or app.setting(c, p.module_id, p.setting) = 'true'::jsonb)
      and (c.role = 'owner' or c.role = any (p.roles))
  )
$$;

-- Igual que en 0001, y un ajuste apagado responde como un módulo apagado.
create or replace function app.require(perm text) returns app.context
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.ctx();
  module text;
  needed text;
begin
  select p.module_id, p.setting into module, needed from app.permissions p where p.permission = perm;
  if module is null then perform app.fail(500, 'unknown_permission'); end if;
  if not app.module_active(c.business_id, module)
     or (needed is not null and app.setting(c, module, needed) is distinct from 'true'::jsonb) then
    perform app.fail(403, 'module_inactive');
  end if;
  if not app.can(c, perm) then perform app.fail(403, 'forbidden'); end if;
  return c;
end $$;

insert into app.permissions (permission, module_id, roles, setting) values
  ('stock.request', 'stock', '{cashier,waiter,kitchen,bar}', 'purchase_requests');

-- Solo DLG por ahora (decisión de Kevin, 2027-01-01). En los demás negocios queda apagado.
update app.businesses
set settings = jsonb_set(settings, '{stock}', coalesce(settings -> 'stock', '{}') || '{"purchase_requests": true}')
where slug = 'dlg';

-- Aviso propio: pedir algo no obliga a recargar el catálogo en todas las pantallas.
alter table public.change_signals drop constraint change_signals_topic_check;
alter table public.change_signals add constraint change_signals_topic_check
  check (topic in ('tabs', 'tables', 'timer', 'prep', 'cash', 'catalog', 'stock'));

-- ── Solicitudes ────────────────────────────────────────────────────────────────────────────────

create table app.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  product_id uuid,
  supply_id uuid,
  requested_quantity integer not null check (requested_quantity between 1 and 10000),
  note text,
  status text not null default 'pending' check (status in ('pending', 'bought', 'cancelled')),
  -- La compra que la cerró: de ahí sale cuánto se compró, no se copia aquí.
  movement_id uuid,
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, product_id) references app.products (business_id, id),
  foreign key (business_id, supply_id) references app.supplies (business_id, id),
  foreign key (business_id, movement_id) references app.stock_movements (business_id, id),
  foreign key (business_id, requested_by) references app.staff (business_id, id),
  foreign key (business_id, resolved_by) references app.staff (business_id, id),
  constraint purchase_requests_item_check check ((product_id is null) <> (supply_id is null)),
  -- Cancelada puede conservar su compra: pasa al anularla cuando ya había otra solicitud igual.
  constraint purchase_requests_movement_check check (
    (status <> 'bought' or movement_id is not null) and (status <> 'pending' or movement_id is null)
  ),
  constraint purchase_requests_resolved_check check (
    (status = 'pending') = (resolved_at is null) and (resolved_at is null) = (resolved_by is null)
  )
);
-- Una sola pendiente por artículo: pedirlo otra vez edita la que hay.
create unique index purchase_requests_pending_product_key on app.purchase_requests (business_id, product_id)
  where status = 'pending';
create unique index purchase_requests_pending_supply_key on app.purchase_requests (business_id, supply_id)
  where status = 'pending';
create unique index purchase_requests_movement_key on app.purchase_requests (business_id, movement_id);
create index purchase_requests_product_idx on app.purchase_requests (business_id, product_id);
create index purchase_requests_supply_idx on app.purchase_requests (business_id, supply_id);
create index purchase_requests_resolved_idx on app.purchase_requests (business_id, status, resolved_at);
create index purchase_requests_requested_by_idx on app.purchase_requests (business_id, requested_by);
create index purchase_requests_resolved_by_idx on app.purchase_requests (business_id, resolved_by);
alter table app.purchase_requests enable row level security;

-- ── Piezas compartidas con Existencias ─────────────────────────────────────────────────────────

-- El cuerpo de `stock_purchase` (0009), para que Bodega y la compra normal hagan lo mismo: entra a
-- existencias, recalcula el costo promedio y queda como gasto. El artículo queda bloqueado.
create function app.record_purchase(c app.context, kind text, item_id uuid, p jsonb) returns app.stock_movements
language plpgsql security definer set search_path = ''
as $$
declare
  item record;
  packs integer := app.arg_int(p, 'packs', 1, 1000);
  per_pack integer := app.arg_int(p, 'unitsPerPack', 1, 1000);
  pack_price numeric := app.arg_money(p, 'packPrice', true, true);
  qty integer := packs * per_pack;
  total numeric(12, 2) := packs * pack_price;
  expense app.expenses;
  previous numeric;
  on_hand integer;
  kept integer;
  created app.stock_movements;
begin
  if qty > 10000 then perform app.invalid('packs'); end if;
  item := app.stock_item(c.business_id, kind, item_id, 'update');
  if item.id is null then perform app.fail(404, 'not_found'); end if;

  expense := app.record_expense(c, jsonb_strip_nulls(jsonb_build_object(
    'date', app.local_date(now(), c.timezone)::text,
    'categoryId', p -> 'categoryId',
    'description', 'Compra para existencias: '
      || case when kind = 'product' then qty || ' × ' || item.name
              else qty || ' ' || item.unit || ' de ' || item.name end
      || case when per_pack > 1 then ' (' || packs || case when packs = 1 then ' paquete' else ' paquetes' end
                                   || ' de ' || per_pack || ')' else '' end,
    'amount', total::text,
    'supplier', p -> 'supplier',
    'paidFromDrawer', p -> 'paidFromDrawer')));

  previous := (app.stock_latest_purchase(c.business_id, kind, item.id, true)).average_cost;
  on_hand := app.stock_quantity(c.business_id, kind, item.id);
  kept := case when previous is null then 0 else greatest(on_hand, 0) end;
  created := app.stock_insert(c, kind, item.id, jsonb_build_object(
    'type', 'purchase', 'quantity', qty, 'totalCost', total,
    'averageCost', round((kept * coalesce(previous, 0) + total) / (kept + qty), 4),
    'expenseId', expense.id, 'note', app.arg_text(p, 'note', 200, false)));
  perform app.signal(c.business_id, '{catalog}');
  return created;
end $$;

create or replace function public.stock_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c app.context := app.require('stock.record');
begin
  perform app.only_keys(p, array['kind', 'id', 'packs', 'unitsPerPack', 'packPrice', 'categoryId',
                                 'paidFromDrawer', 'supplier', 'note']);
  return app.movement_view(app.record_purchase(c, app.arg_kind(p), app.arg_uuid(p, 'id'), p), false, false);
end $$;

create function app.insert_supply(c app.context, p jsonb) returns app.supplies
language plpgsql security definer set search_path = ''
as $$
declare created app.supplies;
begin
  insert into app.supplies (business_id, name, unit, min_quantity)
  values (c.business_id, app.arg_text(p, 'name', 60),
          app.arg_enum(p, 'unit', array['unidad', 'onza', 'tira', 'libra', 'gramo', 'porcion', 'pieza', 'rodaja', 'botella']),
          app.arg_int(p, 'minQuantity', 0, 100000))
  returning * into created;
  return created;
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

create or replace function public.supply_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c app.context := app.require('stock.manage');
begin
  perform app.only_keys(p, array['name', 'unit', 'minQuantity']);
  return app.supply_row(app.insert_supply(c, p));
end $$;

-- ── Bodega ─────────────────────────────────────────────────────────────────────────────────────

-- Sin costos ni dinero: la ve todo el personal.
create function app.purchase_request_view(r app.purchase_requests) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'status', r.status,
    'kind', case when r.product_id is not null then 'product' else 'supply' end,
    'itemId', coalesce(r.product_id, r.supply_id),
    'name', coalesce((select pr.name from app.products pr where pr.business_id = r.business_id and pr.id = r.product_id),
                     (select s.name from app.supplies s where s.business_id = r.business_id and s.id = r.supply_id)),
    'unit', coalesce((select s.unit from app.supplies s where s.business_id = r.business_id and s.id = r.supply_id), 'unidad'),
    'requestedQuantity', r.requested_quantity,
    'boughtQuantity', (select m.quantity from app.stock_movements m
                       where m.business_id = r.business_id and m.id = r.movement_id),
    'note', r.note,
    'requestedBy', (select st.name from app.staff st where st.business_id = r.business_id and st.id = r.requested_by),
    'requestedAt', app.iso(r.requested_at), 'resolvedAt', app.iso(r.resolved_at))
$$;

-- Qué se puede pedir (con lo que falta para el mínimo como sugerencia), qué falta comprar y lo último
-- que se compró.
create function public.warehouse(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('stock.request');
begin
  perform app.only_keys(p, '{}');
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', i.kind, 'id', i.id, 'name', i.name, 'category', i.category, 'unit', i.unit, 'quantity', i.quantity,
        -- Misma cuenta que `toBuy` del reporte.
        'suggested', case when i.min_quantity > 0 and i.quantity < i.min_quantity
                          then i.min_quantity - greatest(i.quantity, 0) else 0 end))
      from app.stock_items(c.business_id, false) i), '[]'),
    'pending', coalesce((
      select jsonb_agg(app.purchase_request_view(r) order by r.requested_at, r.id)
      from app.purchase_requests r where r.business_id = c.business_id and r.status = 'pending'), '[]'),
    'recent', coalesce((
      select jsonb_agg(app.purchase_request_view(r) order by r.resolved_at desc, r.id)
      from (select * from app.purchase_requests x
            where x.business_id = c.business_id and x.status = 'bought'
            order by x.resolved_at desc, x.id limit 10) r), '[]'));
end $$;

-- Pide un artículo del catálogo (`kind` + `id`) o uno que faltaba (`newSupply`), que nace como insumo
-- con existencia 0. Si ya estaba pedido, cambia la cantidad y la nota.
create function public.purchase_request_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.request');
  fresh jsonb := p -> 'newSupply';
  qty integer;
  request_note text;
  item_kind text;
  item_id uuid;
  saved app.purchase_requests;
begin
  perform app.only_keys(p, array['kind', 'id', 'newSupply', 'quantity', 'note']);
  qty := app.arg_int(p, 'quantity', 1, 10000);
  request_note := app.arg_text(p, 'note', 200, false);
  if app.has(p, 'newSupply') then
    if app.has(p, 'kind') or app.has(p, 'id') then perform app.invalid('newSupply'); end if;
    perform app.only_keys(fresh, array['name', 'unit']);
    if exists (select 1 from app.supplies s where s.business_id = c.business_id and s.active
                 and lower(s.name) = lower(app.arg_text(fresh, 'name', 60))) then
      perform app.fail(409, 'name_taken');
    end if;
    item_kind := 'supply';
    item_id := (app.insert_supply(c, fresh || '{"minQuantity": 0}')).id;
  else
    item_kind := app.arg_kind(p);
    -- Bloquea el artículo: dos personas pidiéndolo a la vez dejan una sola solicitud.
    item_id := (app.stock_item(c.business_id, item_kind, app.arg_uuid(p, 'id'), 'update')).id;
    if item_id is null then perform app.fail(404, 'not_found'); end if;
  end if;

  update app.purchase_requests r
  set requested_quantity = qty, note = request_note, requested_by = c.staff_id, requested_at = now()
  where r.business_id = c.business_id and r.status = 'pending'
    and (case when item_kind = 'product' then r.product_id else r.supply_id end) = item_id
  returning * into saved;
  if saved.id is null then
    insert into app.purchase_requests (business_id, product_id, supply_id, requested_quantity, note, requested_by)
    values (c.business_id, case when item_kind = 'product' then item_id end,
            case when item_kind = 'supply' then item_id end, qty, request_note, c.staff_id)
    returning * into saved;
  end if;
  perform app.signal(c.business_id, '{stock}');
  return app.purchase_request_view(saved);
end $$;

create function public.purchase_request_cancel(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.request');
  request app.purchase_requests;
begin
  perform app.only_keys(p, array['id']);
  select * into request from app.purchase_requests r
  where r.business_id = c.business_id and r.id = app.arg_uuid(p, 'id') for update;
  if request.id is null then perform app.fail(404, 'not_found'); end if;
  if request.status <> 'pending' then perform app.fail(409, 'request_closed'); end if;
  update app.purchase_requests set status = 'cancelled', resolved_by = c.staff_id, resolved_at = now()
  where id = request.id returning * into request;
  perform app.signal(c.business_id, '{stock}');
  return app.purchase_request_view(request);
end $$;

-- Marca comprado: entra lo que de verdad se compró y la solicitud se cierra en la misma transacción.
-- `keepRemaining` deja pendiente lo que faltó.
create function public.purchase_request_buy(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.request');
  request app.purchase_requests;
  closed app.purchase_requests;
  item_kind text;
  item_id uuid;
  movement app.stock_movements;
  keep boolean;
begin
  if not app.can(c, 'stock.record') then perform app.fail(403, 'forbidden'); end if;
  perform app.only_keys(p, array['id', 'packs', 'unitsPerPack', 'packPrice', 'categoryId',
                                 'paidFromDrawer', 'supplier', 'note', 'keepRemaining']);
  keep := coalesce(app.arg_bool(p, 'keepRemaining', false), false);
  select * into request from app.purchase_requests r
  where r.business_id = c.business_id and r.id = app.arg_uuid(p, 'id');
  if request.id is null then perform app.fail(404, 'not_found'); end if;
  item_kind := case when request.product_id is not null then 'product' else 'supply' end;
  item_id := coalesce(request.product_id, request.supply_id);
  -- Siempre artículo y luego solicitud (como pedir y anular): sin abrazos mortales. Al releerla ya
  -- bloqueada, quien llegó segundo ve que está cerrada.
  perform app.stock_item(c.business_id, item_kind, item_id, 'update');
  select * into request from app.purchase_requests r where r.id = request.id for update;
  if request.status <> 'pending' then perform app.fail(409, 'request_closed'); end if;

  movement := app.record_purchase(c, item_kind, item_id, p);
  update app.purchase_requests
  set status = 'bought', movement_id = movement.id, resolved_by = c.staff_id, resolved_at = now()
  where id = request.id returning * into closed;
  if keep and movement.quantity < request.requested_quantity then
    insert into app.purchase_requests (business_id, product_id, supply_id, requested_quantity, note,
                                       requested_by, requested_at)
    values (c.business_id, request.product_id, request.supply_id, request.requested_quantity - movement.quantity,
            request.note, request.requested_by, request.requested_at);
  end if;
  perform app.signal(c.business_id, '{stock}');
  return app.purchase_request_view(closed);
end $$;

-- ── Anular una compra devuelve su solicitud a pendiente ────────────────────────────────────────

-- Si el artículo ya tiene otra pendiente (lo que faltó, o se pidió de nuevo), lo que esta compra había
-- cubierto se le suma a esa y esta queda cancelada.
create function app.reopen_purchase_request(c app.context, movement app.stock_movements) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  request app.purchase_requests;
  other uuid;
begin
  select * into request from app.purchase_requests r
  where r.business_id = c.business_id and r.movement_id = movement.id and r.status = 'bought' for update;
  if request.id is null then return; end if;
  update app.purchase_requests r
  set requested_quantity = least(r.requested_quantity + least(request.requested_quantity, movement.quantity), 10000)
  where r.business_id = c.business_id and r.status = 'pending'
    and r.product_id is not distinct from request.product_id and r.supply_id is not distinct from request.supply_id
  returning r.id into other;
  if other is null then
    update app.purchase_requests
    set status = 'pending', movement_id = null, resolved_by = null, resolved_at = null where id = request.id;
  else
    update app.purchase_requests
    set status = 'cancelled', resolved_by = c.staff_id, resolved_at = now() where id = request.id;
  end if;
  perform app.signal(c.business_id, '{stock}');
end $$;

-- Igual que en 0013, más la última línea antes de responder.
create or replace function public.stock_void(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.void');
  kind text;
  item record;
  target app.stock_movements;
  created app.stock_movements;
begin
  perform app.only_keys(p, array['kind', 'id', 'movementId', 'note']);
  kind := app.arg_kind(p);
  item := app.stock_item(c.business_id, kind, app.arg_uuid(p, 'id'), 'update');
  if item.id is null then perform app.fail(404, 'not_found'); end if;
  select * into target from app.stock_movements m
  where m.business_id = c.business_id and m.id = app.arg_uuid(p, 'movementId')
    and (case when kind = 'product' then m.product_id else m.supply_id end) = item.id;
  if target.id is null or target.type <> 'purchase' then perform app.fail(404, 'not_found'); end if;
  if exists (select 1 from app.stock_movements v where v.voids_movement_id = target.id) then
    perform app.fail(409, 'purchase_voided');
  end if;
  if target.expense_id is not null and (select count(*) from app.stock_movements m
       where m.business_id = c.business_id and m.expense_id = target.expense_id and m.type = 'purchase') > 1 then
    perform app.fail(409, 'purchase_in_box');
  end if;
  if (app.stock_latest_purchase(c.business_id, kind, item.id)).id is distinct from target.id then
    perform app.fail(409, 'purchase_not_latest');
  end if;
  if app.stock_voidable(c.business_id, kind, item.id) is null then perform app.fail(409, 'purchase_counted'); end if;
  if target.expense_id is not null then perform app.deactivate_expense(c, target.expense_id); end if;
  created := app.stock_insert(c, kind, item.id, jsonb_build_object(
    'type', 'purchase_void', 'quantity', -target.quantity, 'voidsMovementId', target.id,
    'note', app.arg_text(p, 'note', 200, false)));
  perform app.reopen_purchase_request(c, target);
  return app.movement_view(created, false, false);
end $$;

select app.lock_down_functions();
