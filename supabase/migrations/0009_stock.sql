-- Módulo Existencias (stock): bebidas de reventa e insumos, con costo promedio, compras que crean
-- su gasto, mermas, conteos y cierre semanal. Los movimientos solo se agregan.

-- ── Artículos ──────────────────────────────────────────────────────────────────────────────────

-- Un combo no se cuenta: se cuentan sus partes, que se venden como pedidos hijos.
create function app.stock_item(business uuid, kind text, item uuid, lock_mode text default null,
                               out id uuid, out name text, out unit text)
language plpgsql security definer set search_path = ''
as $$
begin
  if kind = 'product' then
    if lock_mode = 'update' then
      select pr.id, pr.name, 'unidad' into id, name, unit from app.products pr
      where pr.business_id = business and pr.id = item and pr.track_stock and pr.active and not pr.is_combo for update;
    elsif lock_mode = 'share' then
      select pr.id, pr.name, 'unidad' into id, name, unit from app.products pr
      where pr.business_id = business and pr.id = item and pr.track_stock and pr.active and not pr.is_combo for share;
    else
      select pr.id, pr.name, 'unidad' into id, name, unit from app.products pr
      where pr.business_id = business and pr.id = item and pr.track_stock and pr.active and not pr.is_combo;
    end if;
  else
    if lock_mode is not null then
      select s.id, s.name, s.unit into id, name, unit from app.supplies s
      where s.business_id = business and s.id = item and s.active for update;
    else
      select s.id, s.name, s.unit into id, name, unit from app.supplies s
      where s.business_id = business and s.id = item and s.active;
    end if;
  end if;
end $$;

create function app.stock_quantity(business uuid, kind text, item uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(m.quantity), 0)::integer from app.stock_movements m
  where m.business_id = business
    and (case when kind = 'product' then m.product_id else m.supply_id end) = item
$$;

-- Cada compra con costo deja el promedio que resulta; el vigente es el de la última no anulada.
create function app.stock_latest_purchase(business uuid, kind text, item uuid, with_cost boolean default false)
returns app.stock_movements
language sql stable security definer set search_path = ''
as $$
  select m.* from app.stock_movements m
  where m.business_id = business and m.type = 'purchase'
    and (case when kind = 'product' then m.product_id else m.supply_id end) = item
    and (not with_cost or m.average_cost is not null)
    and not exists (select 1 from app.stock_movements v where v.voids_movement_id = m.id)
  order by m.created_at desc limit 1
$$;

create function app.stock_insert(c app.context, kind text, item uuid, v jsonb) returns app.stock_movements
language plpgsql security definer set search_path = ''
as $$
declare created app.stock_movements;
begin
  insert into app.stock_movements (business_id, product_id, supply_id, type, quantity, counted, total_cost,
                                   average_cost, expense_id, closure_id, voids_movement_id, note,
                                   created_by, occurred_at)
  values (c.business_id,
          case when kind = 'product' then item end, case when kind = 'supply' then item end,
          v ->> 'type', (v ->> 'quantity')::integer, (v ->> 'counted')::integer, (v ->> 'totalCost')::numeric,
          (v ->> 'averageCost')::numeric, (v ->> 'expenseId')::uuid, (v ->> 'closureId')::uuid,
          (v ->> 'voidsMovementId')::uuid, v ->> 'note', c.staff_id, coalesce((v ->> 'occurredAt')::timestamptz, now()))
  returning * into created;
  return created;
end $$;

-- ── Las ventas descuentan solas (disparadores sobre los pedidos del núcleo) ────────────────────

create function app.stock_on_item_created() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.module_active(new.business_id, 'stock') then return null; end if;
  if (app.stock_item(new.business_id, 'product', new.product_id, 'share')).id is null then return null; end if;
  insert into app.stock_movements (business_id, product_id, type, quantity, order_item_id, created_by, occurred_at)
  values (new.business_id, new.product_id, 'sale', -new.quantity, new.id, new.created_by, new.occurred_at);
  return null;
end $$;

-- Editar o anular un pedido deja la corrección de lo que ese pedido ya descontó, con su misma hora
-- real (el conteo del día cuadra aunque se corrija después).
create function app.stock_on_item_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  recorded integer;
  effective integer := case when new.status = 'voided' then 0 else new.quantity end;
  correction integer;
begin
  if not app.module_active(new.business_id, 'stock') then return null; end if;
  select sum(m.quantity)::integer into recorded from app.stock_movements m
  where m.business_id = new.business_id and m.order_item_id = new.id;
  if recorded is null then return null; end if;
  correction := -effective - recorded;
  if correction = 0 then return null; end if;
  perform app.stock_item(new.business_id, 'product', new.product_id, 'share');
  insert into app.stock_movements (business_id, product_id, type, quantity, order_item_id, created_by, occurred_at)
  values (new.business_id, new.product_id, 'sale', correction, new.id,
          coalesce(nullif(current_setting('app.actor', true), '')::uuid, new.created_by), new.occurred_at);
  return null;
end $$;

create trigger order_items_stock_sale after insert on app.order_items
  for each row execute function app.stock_on_item_created();
create trigger order_items_stock_correction after update of quantity, status on app.order_items
  for each row when (old.quantity is distinct from new.quantity or old.status is distinct from new.status)
  execute function app.stock_on_item_changed();

-- ── Vistas ─────────────────────────────────────────────────────────────────────────────────────

-- Productos con conteo y luego insumos activos. Sin `stock.costs` no viajan costo ni ganancia.
create function app.stock_items(business uuid, show_costs boolean)
returns table (kind text, id uuid, name text, category text, unit text, price numeric, quantity integer,
               min_quantity integer, average_cost numeric, last_count_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select * from (
    select 'product'::text, pr.id, pr.name, pr.category, 'unidad'::text, pr.price,
           app.stock_quantity(business, 'product', pr.id),
           coalesce((select mn.min_quantity from app.stock_product_minimums mn
                     where mn.business_id = business and mn.product_id = pr.id), 0),
           case when show_costs then (app.stock_latest_purchase(business, 'product', pr.id, true)).average_cost end,
           (select max(m.occurred_at) from app.stock_movements m
            where m.business_id = business and m.product_id = pr.id and m.type = 'count')
    from app.products pr
    where pr.business_id = business and pr.track_stock and pr.active and not pr.is_combo
    order by pr.category, pr.name
  ) products
  union all
  select * from (
    select 'supply'::text, s.id, s.name, null::text, s.unit, null::numeric,
           app.stock_quantity(business, 'supply', s.id), s.min_quantity,
           case when show_costs then (app.stock_latest_purchase(business, 'supply', s.id, true)).average_cost end,
           (select max(m.occurred_at) from app.stock_movements m
            where m.business_id = business and m.supply_id = s.id and m.type = 'count')
    from app.supplies s where s.business_id = business and s.active
    order by s.name
  ) supplies
$$;

create function app.stock_item_view(i record) returns jsonb
language plpgsql stable
as $$
begin
  return jsonb_build_object(
    'kind', i.kind, 'id', i.id, 'name', i.name, 'category', i.category, 'unit', i.unit,
    'price', i.price::text, 'quantity', i.quantity, 'minQuantity', i.min_quantity,
    'averageCost', i.average_cost::numeric(12, 4)::text,
    -- Precio de venta menos costo por unidad (costo redondeado al centavo).
    'unitMargin', case when i.average_cost is not null and i.price is not null
                    then app.money(i.price - round(i.average_cost, 2)) end,
    'lastCountAt', app.iso(i.last_count_at));
end $$;

create function app.movement_view(m app.stock_movements, voided boolean, voidable boolean) returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'id', m.id, 'type', m.type, 'quantity', m.quantity, 'totalCost', m.total_cost::text,
    'fromClosure', m.closure_id is not null, 'voided', voided, 'voidable', voidable,
    'note', m.note, 'createdBy', m.created_by, 'occurredAt', app.iso(m.occurred_at))
$$;

create function app.arg_kind(p jsonb) returns text
language sql
as $$ select app.arg_enum(p, 'kind', array['product', 'supply']) $$;

-- ── Lectura ────────────────────────────────────────────────────────────────────────────────────

create function public.stock_items(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('stock.read');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(app.stock_item_view(i))
                   from app.stock_items(c.business_id, app.can(c, 'stock.costs')) i), '[]');
end $$;

-- La compra que hoy se puede anular: la última vigente, si nadie contó después.
create function app.stock_voidable(business uuid, kind text, item uuid) returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare latest app.stock_movements := app.stock_latest_purchase(business, kind, item);
begin
  if latest.id is null or exists (
       select 1 from app.stock_movements m
       where m.business_id = business and m.type = 'count' and m.created_at > latest.created_at
         and (case when kind = 'product' then m.product_id else m.supply_id end) = item) then
    return null;
  end if;
  return latest.id;
end $$;

create function public.stock_history(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.read');
  kind text;
  item uuid;
  voidable uuid;
begin
  perform app.only_keys(p, array['kind', 'id']);
  kind := app.arg_kind(p);
  item := app.arg_uuid(p, 'id');
  if (app.stock_item(c.business_id, kind, item)).id is null then perform app.fail(404, 'not_found'); end if;
  voidable := case when app.can(c, 'stock.void') then app.stock_voidable(c.business_id, kind, item) end;
  return coalesce((
    select jsonb_agg(app.movement_view(m, exists (select 1 from app.stock_movements v where v.voids_movement_id = m.id),
                                       m.id = voidable)
                     order by m.occurred_at desc, m.created_at desc)
    from (select * from app.stock_movements m
          where m.business_id = c.business_id
            and (case when kind = 'product' then m.product_id else m.supply_id end) = item
          order by m.occurred_at desc, m.created_at desc limit 50) m), '[]');
end $$;

-- ── Compras, mermas y conteos ──────────────────────────────────────────────────────────────────

-- La compra entra a existencias y queda como gasto en la misma transacción. El costo promedio se
-- recalcula con lo que había (si era negativo no cuenta); el artículo queda bloqueado.
create function public.stock_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.record');
  kind text;
  item record;
  packs integer;
  per_pack integer;
  pack_price numeric;
  qty integer;
  total numeric(12, 2);
  expense app.expenses;
  previous numeric;
  on_hand integer;
  kept integer;
  created app.stock_movements;
begin
  perform app.only_keys(p, array['kind', 'id', 'packs', 'unitsPerPack', 'packPrice', 'categoryId',
                                 'paidFromDrawer', 'supplier', 'note']);
  kind := app.arg_kind(p);
  packs := app.arg_int(p, 'packs', 1, 1000);
  per_pack := app.arg_int(p, 'unitsPerPack', 1, 1000);
  pack_price := app.arg_money(p, 'packPrice', true, true);
  if packs * per_pack > 10000 then perform app.invalid('packs'); end if;
  qty := packs * per_pack;
  total := packs * pack_price;
  item := app.stock_item(c.business_id, kind, app.arg_uuid(p, 'id'), 'update');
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
  return app.movement_view(created, false, false);
end $$;

create function public.stock_waste(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.record');
  kind text;
  item record;
  created app.stock_movements;
begin
  perform app.only_keys(p, array['kind', 'id', 'amount', 'note']);
  kind := app.arg_kind(p);
  item := app.stock_item(c.business_id, kind, app.arg_uuid(p, 'id'), 'update');
  if item.id is null then perform app.fail(404, 'not_found'); end if;
  created := app.stock_insert(c, kind, item.id, jsonb_build_object(
    'type', 'waste', 'quantity', -app.arg_int(p, 'amount', 1, 10000), 'note', app.arg_text(p, 'note', 200, false)));
  return app.movement_view(created, false, false);
end $$;

-- El conteo físico manda: queda un ajuste por la diferencia (0 si cuadró, y igual se registra).
create function public.stock_count(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.count');
  kind text;
  item record;
  expected integer;
  counted integer;
begin
  perform app.only_keys(p, array['kind', 'id', 'counted', 'note']);
  kind := app.arg_kind(p);
  counted := app.arg_int(p, 'counted', 0, 100000);
  item := app.stock_item(c.business_id, kind, app.arg_uuid(p, 'id'), 'update');
  if item.id is null then perform app.fail(404, 'not_found'); end if;
  expected := app.stock_quantity(c.business_id, kind, item.id);
  perform app.stock_insert(c, kind, item.id, jsonb_build_object(
    'type', 'count', 'quantity', counted - expected, 'counted', counted, 'note', app.arg_text(p, 'note', 200, false)));
  return jsonb_build_object('expected', expected, 'counted', counted, 'adjustment', counted - expected);
end $$;

-- Anula una compra mal anotada: sale lo que entró y su gasto queda inactivo. Solo la última
-- vigente y sin conteo después, para que el costo promedio vuelva al de la compra anterior.
create function public.stock_void(p jsonb) returns jsonb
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
  if (app.stock_latest_purchase(c.business_id, kind, item.id)).id is distinct from target.id then
    perform app.fail(409, 'purchase_not_latest');
  end if;
  if app.stock_voidable(c.business_id, kind, item.id) is null then perform app.fail(409, 'purchase_counted'); end if;
  if target.expense_id is not null then perform app.deactivate_expense(c, target.expense_id); end if;
  created := app.stock_insert(c, kind, item.id, jsonb_build_object(
    'type', 'purchase_void', 'quantity', -target.quantity, 'voidsMovementId', target.id,
    'note', app.arg_text(p, 'note', 200, false)));
  return app.movement_view(created, false, false);
end $$;

-- ── Insumos y mínimos (dueño) ──────────────────────────────────────────────────────────────────

create function app.supply_row(s app.supplies) returns jsonb
language sql stable
as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'unit', s.unit, 'minQuantity', s.min_quantity,
                            'active', s.active)
$$;

create function public.supply_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.manage');
  created app.supplies;
begin
  perform app.only_keys(p, array['name', 'unit', 'minQuantity']);
  insert into app.supplies (business_id, name, unit, min_quantity)
  values (c.business_id, app.arg_text(p, 'name', 60),
          app.arg_enum(p, 'unit', array['unidad', 'onza', 'tira', 'libra', 'gramo', 'porcion', 'pieza', 'rodaja', 'botella']),
          app.arg_int(p, 'minQuantity', 0, 100000))
  returning * into created;
  return app.supply_row(created);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

create function public.supply_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.manage');
  updated app.supplies;
begin
  perform app.only_keys(p, array['id', 'name', 'unit', 'minQuantity', 'active']);
  if (select count(*) from jsonb_object_keys(p) k where k <> 'id') = 0 then perform app.invalid(''); end if;
  update app.supplies set
    name = coalesce(app.arg_text(p, 'name', 60, false), name),
    unit = coalesce(app.arg_enum(p, 'unit', array['unidad', 'onza', 'tira', 'libra', 'gramo', 'porcion', 'pieza', 'rodaja', 'botella'], false), unit),
    min_quantity = coalesce(app.arg_int(p, 'minQuantity', 0, 100000, false), min_quantity),
    active = coalesce(app.arg_bool(p, 'active', false), active)
  where business_id = c.business_id and id = app.arg_uuid(p, 'id')
  returning * into updated;
  if updated.id is null then perform app.fail(404, 'not_found'); end if;
  return app.supply_row(updated);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

create function public.stock_product_minimum(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.manage');
  product uuid;
  minimum integer;
begin
  perform app.only_keys(p, array['id', 'minQuantity']);
  product := app.arg_uuid(p, 'id');
  minimum := app.arg_int(p, 'minQuantity', 0, 100000);
  if not exists (select 1 from app.products pr
                 where pr.business_id = c.business_id and pr.id = product and pr.track_stock) then
    perform app.fail(404, 'not_found');
  end if;
  insert into app.stock_product_minimums (business_id, product_id, min_quantity)
  values (c.business_id, product, minimum)
  on conflict (business_id, product_id) do update set min_quantity = excluded.min_quantity;
  return jsonb_build_object('minQuantity', minimum);
end $$;

-- ── Cierre de semana y reportes (dueño) ────────────────────────────────────────────────────────

-- Una línea de cierre: en un insumo lo que faltó es lo usado; en un producto, un faltante (−) o
-- sobrante (+). Lo usado o lo que faltó se valúa al costo vigente al cerrar.
create function app.stock_closure_view(sc app.stock_closures) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with lines as (
    select case when m.product_id is not null then 'product' else 'supply' end as kind,
           coalesce(m.product_id, m.supply_id) as id, coalesce(pr.name, s.name) as name,
           coalesce(s.unit, 'unidad') as unit, m.counted - m.quantity as expected,
           coalesce(m.counted, 0) as counted, m.average_cost
    from app.stock_movements m
    left join app.products pr on pr.business_id = m.business_id and pr.id = m.product_id
    left join app.supplies s on s.business_id = m.business_id and s.id = m.supply_id
    where m.business_id = sc.business_id and m.closure_id = sc.id
  ),
  valued as (
    select l.*,
           case when l.kind = 'supply' then greatest(l.expected - l.counted, 0) else 0 end as used,
           case when l.kind = 'product' then l.counted - l.expected else 0 end as difference,
           case when l.average_cost is null then null
                else round(case when l.kind = 'supply' then greatest(l.expected - l.counted, 0)
                                else greatest(l.expected - l.counted, 0) end * l.average_cost, 2) end as cost
    from lines l
  )
  select jsonb_build_object(
    'id', sc.id, 'closedAt', app.iso(sc.closed_at), 'note', sc.note,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', v.kind, 'id', v.id, 'name', v.name, 'unit', v.unit, 'expected', v.expected,
        'counted', v.counted, 'used', v.used, 'difference', v.difference, 'cost', app.money(v.cost))
        order by v.name) from valued v), '[]'),
    'totalCost', app.money(coalesce((select sum(v.cost) from valued v), 0)))
$$;

create function public.stock_close_week(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.count');
  closure app.stock_closures;
  entry jsonb;
  kind text;
  item record;
  counted integer;
  expected integer;
begin
  perform app.only_keys(p, array['counts', 'note']);
  if jsonb_typeof(p -> 'counts') is distinct from 'array' or jsonb_array_length(p -> 'counts') not between 1 and 500 then
    perform app.invalid('counts');
  end if;
  if (select count(distinct (e ->> 'kind') || ':' || (e ->> 'id')) from jsonb_array_elements(p -> 'counts') e)
     <> jsonb_array_length(p -> 'counts') then
    perform app.invalid('counts');
  end if;
  insert into app.stock_closures (business_id, closed_at, note, created_by)
  values (c.business_id, now(), app.arg_text(p, 'note', 200, false), c.staff_id)
  returning * into closure;
  for entry in select * from jsonb_array_elements(p -> 'counts') loop
    perform app.only_keys(entry, array['kind', 'id', 'counted']);
    kind := app.arg_kind(entry);
    counted := app.arg_int(entry, 'counted', 0, 100000);
    item := app.stock_item(c.business_id, kind, app.arg_uuid(entry, 'id'), 'update');
    if item.id is null then perform app.fail(422, 'invalid_reference'); end if;
    expected := app.stock_quantity(c.business_id, kind, item.id);
    perform app.stock_insert(c, kind, item.id, jsonb_build_object(
      'type', 'count', 'quantity', counted - expected, 'counted', counted, 'closureId', closure.id,
      'averageCost', (app.stock_latest_purchase(c.business_id, kind, item.id, true)).average_cost));
  end loop;
  return app.stock_closure_view(closure);
end $$;

-- Lo que hay y cuánto vale, qué comprar para llegar al mínimo, y los últimos 8 cierres.
create function public.stock_report(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('stock.costs');
begin
  perform app.only_keys(p, '{}');
  return (
    with items as (select * from app.stock_items(c.business_id, true)),
    valued as (
      select i.*, case when i.average_cost is null then null
                       else round(greatest(i.quantity, 0) * i.average_cost, 2) end as value
      from items i
    )
    select jsonb_build_object(
      'items', coalesce((select jsonb_agg(app.stock_item_view(v) || jsonb_build_object(
          'value', app.money(v.value),
          'toBuy', case when v.min_quantity > 0 and v.quantity < v.min_quantity
                        then v.min_quantity - greatest(v.quantity, 0) else 0 end))
        from valued v), '[]'),
      'totalValue', app.money(coalesce((select sum(v.value) from valued v), 0)),
      'closures', coalesce((select jsonb_agg(app.stock_closure_view(sc) order by sc.closed_at desc)
                            from (select * from app.stock_closures x where x.business_id = c.business_id
                                  order by x.closed_at desc limit 8) sc), '[]'))
  );
end $$;

-- Ganancia estimada de lo vendido en el mes: unidades netas vendidas × margen vigente.
create function public.stock_margins(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.costs');
  first_day date;
begin
  perform app.only_keys(p, array['month']);
  first_day := app.arg_month(p);
  return (
    with sold as (
      select m.product_id, (-sum(m.quantity))::integer as units
      from app.stock_movements m
      where m.business_id = c.business_id and m.type = 'sale'
        and m.occurred_at >= app.day_start(first_day, c.timezone)
        and m.occurred_at < app.day_start((first_day + interval '1 month')::date, c.timezone)
      group by m.product_id
    ),
    rows as (
      select i.id, i.name, s.units, i.price - round(i.average_cost, 2) as margin
      from app.stock_items(c.business_id, true) i join sold s on s.product_id = i.id
      where i.kind = 'product' and s.units > 0
    )
    select jsonb_build_object(
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'productId', r.id, 'name', r.name, 'sold', r.units, 'unitMargin', app.money(r.margin),
          'profit', app.money(r.units * r.margin)) order by r.units * r.margin desc)
        from rows r where r.margin is not null), '[]'),
      'totalProfit', app.money(coalesce((select sum(r.units * r.margin) from rows r where r.margin is not null), 0)),
      'withoutCost', (select count(*) from rows r where r.margin is null))
  );
end $$;

select app.lock_down_functions();
