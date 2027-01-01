-- Catálogo para cualquier negocio (docs/plan-cosmeticos.md, fase 1): categorías propias en lugar de
-- food/drinks fijas, y "quién lo prepara" (área) opcional. No se borra nada: la columna vieja
-- `products.category` queda sin usar y sin restricción.

create table app.product_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  name text not null check (length(trim(name)) between 1 and 40),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index product_categories_name_active_key on app.product_categories (business_id, lower(name)) where active;
alter table app.product_categories enable row level security;

-- Los productos que ya existen pasan a "Comida" y "Bebidas" de su negocio.
insert into app.product_categories (business_id, name, sort_order)
select distinct pr.business_id,
       case pr.category when 'drinks' then 'Bebidas' else 'Comida' end,
       case pr.category when 'drinks' then 1 else 0 end
from app.products pr;

alter table app.products add column category_id uuid;
update app.products pr set category_id = pc.id
from app.product_categories pc
where pc.business_id = pr.business_id
  and pc.name = case pr.category when 'drinks' then 'Bebidas' else 'Comida' end;
alter table app.products alter column category_id set not null;
alter table app.products
  add constraint products_category_fk foreign key (business_id, category_id)
  references app.product_categories (business_id, id);
create index products_category_idx on app.products (business_id, category_id);

alter table app.products drop constraint products_category_check;
alter table app.products alter column category drop not null;

-- Un combo nunca tiene área; un producto puede no tenerla (se entrega directo, sin cola).
alter table app.products drop constraint products_area_combo_check;
alter table app.products add constraint products_combo_no_area_check check (not is_combo or area_id is null);

-- ── Funciones de categorías ────────────────────────────────────────────────────────────────────

create function app.category_row(pc app.product_categories) returns jsonb
language sql stable
as $$
  select jsonb_build_object('id', pc.id, 'name', pc.name, 'sortOrder', pc.sort_order, 'active', pc.active)
$$;

create function public.categories_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('core.catalog.read');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(app.category_row(pc) order by pc.sort_order, pc.name)
                   from app.product_categories pc where pc.business_id = c.business_id), '[]');
end $$;

create function public.category_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  created app.product_categories;
begin
  perform app.only_keys(p, array['name']);
  insert into app.product_categories (business_id, name, sort_order)
  values (c.business_id, app.arg_text(p, 'name', 40),
          coalesce((select max(x.sort_order) + 1 from app.product_categories x where x.business_id = c.business_id), 0))
  returning * into created;
  perform app.signal(c.business_id, '{catalog}');
  return app.category_row(created);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

-- Una categoría con productos activos no se desactiva (se quedarían sin lugar en la venta).
create function public.category_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  target uuid;
  updated app.product_categories;
begin
  perform app.only_keys(p, array['id', 'name', 'sortOrder', 'active']);
  if (select count(*) from jsonb_object_keys(p) k where k <> 'id') = 0 then perform app.invalid(''); end if;
  target := app.arg_uuid(p, 'id');
  if app.arg_bool(p, 'active', false) is false and exists (
       select 1 from app.products pr where pr.business_id = c.business_id and pr.category_id = target and pr.active) then
    perform app.fail(409, 'category_in_use');
  end if;
  begin
    update app.product_categories set
      name = coalesce(app.arg_text(p, 'name', 40, false), name),
      sort_order = coalesce(app.arg_int(p, 'sortOrder', 0, 999, false), sort_order),
      active = coalesce(app.arg_bool(p, 'active', false), active)
    where business_id = c.business_id and id = target
    returning * into updated;
  exception when unique_violation then
    perform app.fail(409, 'name_taken');
  end;
  if updated.id is null then perform app.fail(404, 'not_found'); end if;
  perform app.signal(c.business_id, '{catalog}');
  return app.category_row(updated);
end $$;

create function app.require_active_category(business uuid, category uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from app.product_categories pc
                 where pc.business_id = business and pc.id = category and pc.active) then
    perform app.fail(422, 'invalid_reference');
  end if;
end $$;

-- ── Productos: categoría por id, área opcional ─────────────────────────────────────────────────

create or replace function app.product_view(pr app.products) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', pr.id, 'name', pr.name, 'price', pr.price::text,
    'categoryId', pr.category_id,
    'category', (select pc.name from app.product_categories pc where pc.business_id = pr.business_id and pc.id = pr.category_id),
    'categorySort', (select pc.sort_order from app.product_categories pc where pc.business_id = pr.business_id and pc.id = pr.category_id),
    'areaId', pr.area_id, 'isCombo', pr.is_combo, 'trackStock', pr.track_stock, 'active', pr.active,
    'comboItems', coalesce((
      select jsonb_agg(jsonb_build_object('productId', ci.product_id, 'quantity', ci.quantity)
                       order by ci.created_at, ci.id)
      from app.combo_items ci where ci.business_id = pr.business_id and ci.combo_id = pr.id), '[]'),
    'comboChoices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ch.id, 'label', ch.label, 'quantity', ch.quantity,
        'productIds', (select jsonb_agg(o.product_id order by o.sort_order)
                       from app.combo_choice_options o
                       where o.business_id = ch.business_id and o.choice_id = ch.id))
        order by ch.sort_order)
      from app.combo_choices ch where ch.business_id = pr.business_id and ch.combo_id = pr.id), '[]')
  )
$$;

drop function public.product_create(jsonb);
create function public.product_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  is_combo boolean;
  area uuid;
  category_ref uuid;
  items jsonb := p -> 'comboItems';
  choices jsonb := p -> 'comboChoices';
  item jsonb;
  choice jsonb;
  option_ids uuid[];
  all_ids uuid[] := '{}';
  created app.products;
  choice_id uuid;
  ord integer := 0;
begin
  perform app.only_keys(p, array['name', 'price', 'categoryId', 'areaId', 'isCombo', 'trackStock', 'comboItems', 'comboChoices']);
  is_combo := app.arg_bool(p, 'isCombo');
  area := app.arg_uuid(p, 'areaId', false);
  category_ref := app.arg_uuid(p, 'categoryId');
  perform app.require_active_category(c.business_id, category_ref);
  if items is not null and jsonb_typeof(items) = 'null' then items := null; end if;
  if choices is not null and jsonb_typeof(choices) = 'null' then choices := null; end if;

  if is_combo then
    if area is not null then perform app.invalid('areaId'); end if;
    if items is null and choices is null then perform app.invalid('comboItems'); end if;
  else
    if items is not null or choices is not null then perform app.invalid('comboItems'); end if;
    if area is not null then perform app.require_active_area(c.business_id, area); end if;
  end if;

  if items is not null then
    if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) not between 1 and 20 then
      perform app.invalid('comboItems');
    end if;
    for item in select * from jsonb_array_elements(items) loop
      perform app.only_keys(item, array['productId', 'quantity']);
      perform app.arg_int(item, 'quantity', 1, 20);
      if app.arg_uuid(item, 'productId') = any (all_ids) then perform app.invalid('comboItems'); end if;
      all_ids := all_ids || app.arg_uuid(item, 'productId');
    end loop;
  end if;
  if choices is not null then
    if jsonb_typeof(choices) <> 'array' or jsonb_array_length(choices) not between 1 and 5 then
      perform app.invalid('comboChoices');
    end if;
    for choice in select * from jsonb_array_elements(choices) loop
      perform app.only_keys(choice, array['label', 'quantity', 'productIds']);
      perform app.arg_text(choice, 'label', 40);
      perform app.arg_int(choice, 'quantity', 1, 20);
      if jsonb_typeof(choice -> 'productIds') is distinct from 'array'
         or jsonb_array_length(choice -> 'productIds') not between 1 and 10 then
        perform app.invalid('comboChoices');
      end if;
      select array_agg(app.arg_uuid(jsonb_build_object('id', x), 'id')) into option_ids
      from jsonb_array_elements(choice -> 'productIds') x;
      if cardinality(option_ids) <> (select count(distinct y) from unnest(option_ids) y) then
        perform app.invalid('comboChoices');
      end if;
      all_ids := all_ids || option_ids;
    end loop;
  end if;
  perform app.require_simple_products(c.business_id, all_ids);

  insert into app.products (business_id, name, price, category_id, area_id, is_combo, track_stock)
  values (c.business_id, app.arg_text(p, 'name', 80), app.arg_money(p, 'price'), category_ref, area, is_combo,
          app.arg_bool(p, 'trackStock'))
  returning * into created;

  if items is not null then
    insert into app.combo_items (business_id, combo_id, product_id, quantity)
    select c.business_id, created.id, (i ->> 'productId')::uuid, (i ->> 'quantity')::integer
    from jsonb_array_elements(items) i;
  end if;
  if choices is not null then
    for choice in select * from jsonb_array_elements(choices) loop
      insert into app.combo_choices (business_id, combo_id, label, quantity, sort_order)
      values (c.business_id, created.id, trim(choice ->> 'label'), (choice ->> 'quantity')::integer, ord)
      returning id into choice_id;
      insert into app.combo_choice_options (business_id, choice_id, product_id, sort_order)
      select c.business_id, choice_id, x::uuid, n - 1
      from jsonb_array_elements_text(choice -> 'productIds') with ordinality as t(x, n);
      ord := ord + 1;
    end loop;
  end if;
  perform app.signal(c.business_id, '{catalog}');
  return app.product_view(created);
end $$;

drop function public.product_update(jsonb);
create function public.product_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  current_row app.products;
  updated app.products;
  area uuid;
  category_ref uuid;
begin
  perform app.only_keys(p, array['id', 'name', 'price', 'categoryId', 'areaId', 'trackStock', 'active']);
  if (select count(*) from jsonb_object_keys(p) k where k <> 'id') = 0 then perform app.invalid(''); end if;
  select * into current_row from app.products pr
  where pr.business_id = c.business_id and pr.id = app.arg_uuid(p, 'id') for update;
  if current_row.id is null then perform app.fail(404, 'not_found'); end if;
  area := app.arg_uuid(p, 'areaId', false);
  if area is not null then
    if current_row.is_combo then perform app.fail(422, 'invalid_reference'); end if;
    perform app.require_active_area(c.business_id, area);
  end if;
  category_ref := app.arg_uuid(p, 'categoryId', false);
  if category_ref is not null then perform app.require_active_category(c.business_id, category_ref); end if;
  update app.products set
    name = coalesce(app.arg_text(p, 'name', 80, false), name),
    price = coalesce(app.arg_money(p, 'price', false), price),
    category_id = coalesce(category_ref, category_id),
    -- `areaId: null` quita el área (un producto que ya no pasa por cocina ni barra).
    area_id = case when p ? 'areaId' and not current_row.is_combo then area else area_id end,
    track_stock = coalesce(app.arg_bool(p, 'trackStock', false), track_stock),
    active = coalesce(app.arg_bool(p, 'active', false), active)
  where id = current_row.id
  returning * into updated;
  if updated.price <> current_row.price then
    perform app.audit(c, 'product.price_changed', 'product', updated.id,
                      jsonb_build_object('price', current_row.price::text),
                      jsonb_build_object('price', updated.price::text));
  end if;
  perform app.signal(c.business_id, '{catalog}');
  return app.product_view(updated);
end $$;

-- ── Reportes y existencias: el nombre de la categoría del negocio ───────────────────────────────

create function app.category_name(business uuid, category uuid) returns text
language sql stable security definer set search_path = ''
as $$ select pc.name from app.product_categories pc where pc.business_id = business and pc.id = category $$;

create or replace function public.report_monthly(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.reports.read');
  first_day date;
  range_from timestamptz;
  range_to timestamptz;
begin
  perform app.only_keys(p, array['month']);
  first_day := app.arg_month(p);
  range_from := app.day_start(first_day, c.timezone);
  range_to := app.day_start((first_day + interval '1 month')::date, c.timezone);
  return (
    with shifts as (
      select cc.opened_at as from_at, cc.closed_at as to_at from app.cash_closures cc
      where cc.business_id = c.business_id and cc.opened_at >= range_from and cc.opened_at < range_to
    ),
    pays as (
      select pa.* from app.payments pa
      where pa.business_id = c.business_id and exists (
        select 1 from shifts s where pa.occurred_at >= s.from_at and (s.to_at is null or pa.occurred_at < s.to_at))
    ),
    tab_ids as (select distinct tab_id from pays),
    lines as (
      select oi.tab_id, app.category_name(pr.business_id, pr.category_id) as category, pr.area_id,
             coalesce(a.name, case when pr.is_combo then 'Combos' else 'Sin área' end) as area_name,
             sum(oi.unit_price * oi.quantity) as amount
      from app.order_items oi
      join app.products pr on pr.business_id = oi.business_id and pr.id = oi.product_id
      left join app.areas a on a.business_id = pr.business_id and a.id = pr.area_id
      where oi.business_id = c.business_id and oi.tab_id in (select tab_id from tab_ids) and oi.status <> 'voided'
      group by oi.tab_id, pr.business_id, pr.category_id, pr.area_id, a.name, pr.is_combo
      union all
      select cl.tab_id, cl.category, null, cl.source, cl.amount
      from app.charge_lines cl
      where cl.business_id = c.business_id and cl.tab_id in (select tab_id from tab_ids)
    )
    select jsonb_build_object(
      'range', jsonb_build_object('from', app.iso(range_from), 'to', app.iso(range_to)),
      'payments', coalesce((select jsonb_agg(jsonb_build_object(
          'tabId', pays.tab_id, 'amount', pays.amount::text, 'surcharge', pays.surcharge::text,
          'method', pays.method, 'status', pays.status)) from pays), '[]'),
      'lines', coalesce((select jsonb_agg(jsonb_build_object(
          'tabId', l.tab_id, 'category', l.category, 'areaId', l.area_id, 'areaName', l.area_name,
          'amount', app.money(l.amount))) from lines l), '[]'),
      'expenses', coalesce((select jsonb_agg(jsonb_build_object(
          'categoryId', x.category_id, 'name', x.name, 'amount', app.money(x.total)) order by x.name)
        from (select e.category_id, ec.name, sum(e.amount) as total
              from app.expenses e join app.expense_categories ec on ec.id = e.category_id
              where e.business_id = c.business_id and e.active
                and e.date >= first_day and e.date < (first_day + interval '1 month')::date
              group by e.category_id, ec.name) x), '[]'))
  );
end $$;

create or replace function public.report_products(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.reports.read');
  first_day date;
begin
  perform app.only_keys(p, array['month']);
  first_day := app.arg_month(p);
  return coalesce((
    select jsonb_agg(jsonb_build_object('productId', x.id, 'name', x.name, 'category', x.category,
                                        'isCombo', x.is_combo, 'quantity', x.qty, 'amount', app.money(x.total))
                     order by x.qty desc, x.name)
    from (
      select pr.id, pr.name, app.category_name(pr.business_id, pr.category_id) as category, pr.is_combo, pr.active,
             coalesce(sum(oi.quantity), 0)::integer as qty,
             coalesce(sum(oi.unit_price * oi.quantity), 0) as total
      from app.products pr
      left join app.order_items oi
        on oi.business_id = pr.business_id and oi.product_id = pr.id and oi.parent_item_id is null
       and oi.status <> 'voided'
       and oi.occurred_at >= app.day_start(first_day, c.timezone)
       and oi.occurred_at < app.day_start((first_day + interval '1 month')::date, c.timezone)
      where pr.business_id = c.business_id
      group by pr.id
    ) x
    where x.active or x.qty > 0
  ), '[]');
end $$;

create or replace function app.stock_items(business uuid, show_costs boolean)
returns table (kind text, id uuid, name text, category text, unit text, price numeric, quantity integer,
               min_quantity integer, average_cost numeric, last_count_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select * from (
    select 'product'::text, pr.id, pr.name, app.category_name(business, pr.category_id), 'unidad'::text, pr.price,
           app.stock_quantity(business, 'product', pr.id),
           coalesce((select mn.min_quantity from app.stock_product_minimums mn
                     where mn.business_id = business and mn.product_id = pr.id), 0),
           case when show_costs then (app.stock_latest_purchase(business, 'product', pr.id, true)).average_cost end,
           (select max(m.occurred_at) from app.stock_movements m
            where m.business_id = business and m.product_id = pr.id and m.type = 'count')
    from app.products pr
    left join app.product_categories pc on pc.business_id = pr.business_id and pc.id = pr.category_id
    where pr.business_id = business and pr.track_stock and pr.active and not pr.is_combo
    order by pc.sort_order, pc.name, pr.name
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

-- ── Alta de negocio: categorías iniciales ──────────────────────────────────────────────────────

-- Lo que hace 0003, más `categories` (por defecto "General"). Una tienda sin cocina no recibe áreas.
create or replace function app.create_business(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  business uuid;
  owner uuid;
  invitation record;
  modules text[] := coalesce(
    (select array_agg(value) from jsonb_array_elements_text(coalesce(p -> 'modules', '[]'))), '{}');
  categories text[] := coalesce(
    (select array_agg(value) from jsonb_array_elements_text(coalesce(p -> 'categories', '[]'))), '{General}');
begin
  perform app.only_keys(p, array['name', 'slug', 'ownerName', 'modules', 'categories', 'timezone', 'currency', 'theme', 'settings']);
  insert into app.businesses (name, slug, timezone, currency, theme, settings)
  values (
    app.arg_text(p, 'name', 80),
    app.arg_text(p, 'slug', 40),
    coalesce(app.arg_text(p, 'timezone', 60, false), 'America/Guatemala'),
    coalesce(app.arg_text(p, 'currency', 3, false), 'GTQ'),
    coalesce(p -> 'theme', '{}'),
    jsonb_build_object(
      'core', jsonb_build_object('card_surcharge', 0.05, 'item_edit_window_minutes', 5, 'waiters_collect', false),
      'stock', jsonb_build_object('week_closes_on', 0)
    ) || coalesce(p -> 'settings', '{}')
  )
  returning id into business;

  insert into app.business_modules (business_id, module_id)
  select business, m from unnest(modules) m;

  if 'prep' = any (modules) then
    insert into app.areas (business_id, name) values (business, 'Cocina'), (business, 'Barra');
  end if;
  insert into app.product_categories (business_id, name, sort_order)
  select business, trim(x), n - 1 from unnest(categories) with ordinality as t(x, n);
  insert into app.expense_categories (business_id, name)
  select business, x from unnest(array[
    'Insumos de cocina', 'Bebidas', 'Limpieza y consumibles', 'Servicios', 'Sueldos',
    'Mantenimiento', 'Equipo']) x;

  insert into app.staff (business_id, name, role)
  values (business, coalesce(app.arg_text(p, 'ownerName', 80, false), 'Dueño'), 'owner')
  returning id into owner;
  select * into invitation from app.issue_invitation(business, owner, owner);

  return jsonb_build_object(
    'businessId', business, 'ownerStaffId', owner,
    'code', invitation.code, 'expiresAt', app.iso(invitation.expires_at));
end $$;

select app.lock_down_functions();
