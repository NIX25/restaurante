-- Sin tablas temporales dentro de funciones: PostgREST reutiliza conexiones y una tabla temporal
-- creada y borrada en cada llamada es frágil ahí. Misma lógica que 0013 y 0005, con los datos de
-- trabajo en jsonb.

create or replace function public.stock_box_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('stock.record');
  total numeric(12, 2);
  lines jsonb := p -> 'lines';
  line jsonb;
  n integer := 0;
  product app.products;
  expense app.expenses;
  box jsonb := '[]';
  costed jsonb;
  known_sum integer;
  rest_cents integer;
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
    box := box || jsonb_build_object(
      'ord', n, 'product_id', product.id, 'name', product.name,
      'quantity', app.arg_int(line, 'quantity', 1, 10000), 'price_cents', (product.price * 100)::integer,
      'known_cents', case when app.has(line, 'unitCost') then (app.arg_money(line, 'unitCost') * 100)::integer end);
  end loop;

  -- 2) Reparto: costo conocido primero; el resto por valor de venta (o por cantidad), al centavo.
  select coalesce(sum(b.known_cents * b.quantity), 0)::integer into known_sum
  from jsonb_to_recordset(box) as b(ord integer, quantity integer, known_cents integer)
  where b.known_cents is not null;
  rest_cents := (total * 100)::integer - known_sum;
  if rest_cents < 0 then perform app.fail(422, 'box_known_exceeds_total'); end if;
  if not exists (select 1 from jsonb_to_recordset(box) as b(known_cents integer) where b.known_cents is null)
     and rest_cents <> 0 then
    perform app.fail(422, 'box_known_not_total');
  end if;
  select exists (select 1 from jsonb_to_recordset(box) as b(price_cents integer, known_cents integer)
                 where b.known_cents is null and b.price_cents > 0) into by_sale;

  with lines_tbl as (
    select * from jsonb_to_recordset(box)
      as b(ord integer, product_id uuid, name text, quantity integer, price_cents integer, known_cents integer)
  ),
  open_lines as (
    select ord, case when by_sale then price_cents * quantity else quantity end::numeric as w
    from lines_tbl where known_cents is null
  ),
  weight as (select sum(w) as total_w from open_lines),
  shares as (
    select o.ord, floor(rest_cents * o.w / wt.total_w)::integer as base,
           (rest_cents * o.w) - floor(rest_cents * o.w / wt.total_w) * wt.total_w as remainder
    from open_lines o, weight wt
  ),
  ranked as (select ord, base, row_number() over (order by remainder desc, ord) as rn from shares),
  missing as (select rest_cents - coalesce(sum(base), 0) as m from shares)
  select jsonb_agg(jsonb_build_object(
    'ord', l.ord, 'product_id', l.product_id, 'name', l.name, 'quantity', l.quantity,
    'cost_cents', coalesce(l.known_cents * l.quantity,
                           rk.base + case when rk.rn <= (select m from missing) then 1 else 0 end, 0))
    order by l.ord)
  into costed
  from lines_tbl l left join ranked rk on rk.ord = l.ord;

  -- 3) Un solo gasto por la caja.
  expense := app.record_expense(c, jsonb_strip_nulls(jsonb_build_object(
    'date', app.local_date(now(), c.timezone)::text,
    'categoryId', p -> 'categoryId',
    'description', 'Caja' || coalesce(' de ' || supplier, '') || ': '
      || (select sum((x ->> 'quantity')::integer) from jsonb_array_elements(box) x) || ' productos',
    'amount', total::text,
    'supplier', supplier,
    'paidFromDrawer', coalesce(p -> 'paidFromDrawer', 'false'::jsonb))));

  -- 4) A existencias, con el costo promedio recalculado por producto.
  for r in select * from jsonb_to_recordset(costed)
             as x(ord integer, product_id uuid, name text, quantity integer, cost_cents integer)
           order by ord loop
    perform app.stock_item(c.business_id, 'product', r.product_id, 'update');
    previous := (app.stock_latest_purchase(c.business_id, 'product', r.product_id, true)).average_cost;
    on_hand := app.stock_quantity(c.business_id, 'product', r.product_id);
    kept := case when previous is null then 0 else greatest(on_hand, 0) end;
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

-- Hijos de un combo al cambiar cantidad o reparto, sin tabla temporal.
create or replace function app.sync_combo_children(c app.context, parent app.order_items, qty integer, mix jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  is_combo boolean;
  before_mix jsonb;
  after_mix jsonb;
  targets jsonb;
  target record;
  existing app.order_items;
begin
  select pr.is_combo into is_combo from app.products pr
  where pr.business_id = c.business_id and pr.id = parent.product_id;
  if not is_combo then
    if mix is not null then perform app.fail(422, 'invalid_combo_mix'); end if;
    return null;
  end if;
  before_mix := app.current_mix(c.business_id, parent);
  after_mix := coalesce(mix, before_mix);
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into targets
  from app.combo_targets(c.business_id, parent.product_id, after_mix, qty) t;

  -- Anular lo que ya no va.
  update app.order_items oi set status = 'voided', void_reason = 'Cambio de mezcla del combo',
                                voided_by = c.staff_id, voided_at = now()
  where oi.business_id = c.business_id and oi.parent_item_id = parent.id and oi.status <> 'voided'
    and not exists (select 1 from jsonb_to_recordset(targets) as t(product_id uuid, combo_choice_id uuid)
                    where t.product_id = oi.product_id
                      and t.combo_choice_id is not distinct from oi.combo_choice_id);
  for target in select * from jsonb_to_recordset(targets)
                  as t(product_id uuid, combo_choice_id uuid, quantity integer) loop
    select * into existing from app.order_items oi
    where oi.business_id = c.business_id and oi.parent_item_id = parent.id and oi.status <> 'voided'
      and oi.product_id = target.product_id and oi.combo_choice_id is not distinct from target.combo_choice_id;
    if existing.id is null then
      perform app.insert_child(c, parent, target);
    elsif existing.quantity <> target.quantity then
      update app.order_items set quantity = target.quantity where id = existing.id;
    end if;
  end loop;
  return jsonb_build_object('before', before_mix, 'after', after_mix);
end $$;

select app.lock_down_functions();
