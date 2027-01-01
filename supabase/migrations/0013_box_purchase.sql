-- Compra de caja mixta (docs/plan-cosmeticos.md, fase 2): una caja con varios productos a un
-- precio total. Crea los productos nuevos que vengan, reparte el costo (ver src/domain/box-cost.ts,
-- el mismo cálculo), suma a existencias y deja un solo gasto.

create function public.stock_box_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.record');
  total numeric(12, 2);
  lines jsonb := p -> 'lines';
  line jsonb;
  n integer;
  product app.products;
  expense app.expenses;
  known_sum numeric := 0;
  rest_cents integer;
  weight_total numeric;
  by_sale boolean;
  r record;
  previous numeric;
  on_hand integer;
  kept integer;
  out_lines jsonb := '[]';
  supplier text;
begin
  perform app.only_keys(p, array['supplier', 'total', 'categoryId', 'paidFromDrawer', 'note', 'lines']);
  total := app.arg_money(p, 'total', true, true);
  supplier := app.arg_text(p, 'supplier', 80, false);
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 100 then
    perform app.invalid('lines');
  end if;

  -- 1) Cada línea: un producto del catálogo o uno nuevo (solo quien administra el catálogo).
  create temp table if not exists pg_temp.box_lines (
    ord integer, product_id uuid, name text, quantity integer, price_cents integer,
    known_cents integer, cost_cents integer) on commit drop;
  delete from pg_temp.box_lines;
  n := 0;
  for line in select * from jsonb_array_elements(lines) loop
    n := n + 1;
    perform app.only_keys(line, array['productId', 'newProduct', 'quantity', 'unitCost']);
    if app.has(line, 'productId') = app.has(line, 'newProduct') then perform app.invalid('lines'); end if;
    if app.has(line, 'newProduct') then
      if not app.can(c, 'core.catalog.manage') then perform app.fail(403, 'forbidden'); end if;
      perform app.only_keys(line -> 'newProduct', array['name', 'price', 'categoryId']);
      perform app.require_active_category(c.business_id, app.arg_uuid(line -> 'newProduct', 'categoryId'));
      insert into app.products (business_id, name, price, category_id, track_stock)
      values (c.business_id, app.arg_text(line -> 'newProduct', 'name', 80),
              app.arg_money(line -> 'newProduct', 'price'), app.arg_uuid(line -> 'newProduct', 'categoryId'), true)
      returning * into product;
    else
      select * into product from app.products pr
      where pr.business_id = c.business_id and pr.id = app.arg_uuid(line, 'productId');
      if product.id is null or not product.active or product.is_combo then perform app.fail(422, 'invalid_reference'); end if;
      if not product.track_stock then
        update app.products set track_stock = true where id = product.id returning * into product;
      end if;
    end if;
    insert into pg_temp.box_lines (ord, product_id, name, quantity, price_cents, known_cents)
    values (n, product.id, product.name, app.arg_int(line, 'quantity', 1, 10000), (product.price * 100)::integer,
            case when app.has(line, 'unitCost') then (app.arg_money(line, 'unitCost') * 100)::integer end);
  end loop;

  -- 2) Reparto: costo conocido primero; el resto por valor de venta (o por cantidad), al centavo.
  select coalesce(sum(known_cents * quantity), 0) into known_sum from pg_temp.box_lines where known_cents is not null;
  rest_cents := (total * 100)::integer - known_sum;
  if rest_cents < 0 then perform app.fail(422, 'box_known_exceeds_total'); end if;
  if not exists (select 1 from pg_temp.box_lines where known_cents is null) and rest_cents <> 0 then
    perform app.fail(422, 'box_known_not_total');
  end if;
  by_sale := exists (select 1 from pg_temp.box_lines where known_cents is null and price_cents > 0);
  select sum(case when by_sale then price_cents * quantity else quantity end) into weight_total
  from pg_temp.box_lines where known_cents is null;
  update pg_temp.box_lines b set cost_cents = b.known_cents * b.quantity where b.known_cents is not null;
  with open as (
    select ord, case when by_sale then price_cents * quantity else quantity end as w
    from pg_temp.box_lines where known_cents is null
  ),
  shares as (
    select ord, floor(rest_cents * w / weight_total)::integer as base,
           (rest_cents * w) - floor(rest_cents * w / weight_total) * weight_total as remainder
    from open
  ),
  ranked as (select ord, base, row_number() over (order by remainder desc, ord) as rn from shares),
  missing as (select rest_cents - coalesce(sum(base), 0) as m from shares)
  update pg_temp.box_lines b set cost_cents = rk.base + case when rk.rn <= missing.m then 1 else 0 end
  from ranked rk, missing where b.ord = rk.ord;

  -- 3) Un solo gasto por la caja.
  expense := app.record_expense(c, jsonb_strip_nulls(jsonb_build_object(
    'date', app.local_date(now(), c.timezone)::text,
    'categoryId', p -> 'categoryId',
    'description', 'Caja' || coalesce(' de ' || supplier, '') || ': '
      || (select sum(quantity) from pg_temp.box_lines) || ' productos',
    'amount', total::text,
    'supplier', supplier,
    'paidFromDrawer', coalesce(p -> 'paidFromDrawer', 'false'::jsonb))));

  -- 4) A existencias, con el costo promedio recalculado por producto.
  for r in select * from pg_temp.box_lines order by ord loop
    previous := (app.stock_latest_purchase(c.business_id, 'product', r.product_id, true)).average_cost;
    on_hand := app.stock_quantity(c.business_id, 'product', r.product_id);
    kept := case when previous is null then 0 else greatest(on_hand, 0) end;
    perform app.stock_item(c.business_id, 'product', r.product_id, 'update');
    perform app.stock_insert(c, 'product', r.product_id, jsonb_strip_nulls(jsonb_build_object(
      'type', 'purchase', 'quantity', r.quantity,
      'totalCost', case when r.cost_cents > 0 then r.cost_cents / 100.0 end,
      'expenseId', case when r.cost_cents > 0 then expense.id end,
      'averageCost', round((kept * coalesce(previous, 0) + r.cost_cents / 100.0) / (kept + r.quantity), 4),
      'note', app.arg_text(p, 'note', 200, false))));
    out_lines := out_lines || jsonb_build_object(
      'productId', r.product_id, 'name', r.name, 'quantity', r.quantity,
      'lineCost', app.money(r.cost_cents / 100.0), 'unitCost', app.money(r.cost_cents / 100.0 / r.quantity));
  end loop;

  perform app.signal(c.business_id, '{catalog}');
  return jsonb_build_object('expenseId', expense.id, 'total', total::text, 'lines', out_lines);
end $$;

-- Una línea de una caja no se anula sola: quitaría el gasto de toda la caja.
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
  return app.movement_view(created, false, false);
end $$;

select app.lock_down_functions();
