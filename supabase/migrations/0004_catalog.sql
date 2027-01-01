-- Catálogo: áreas, productos y combos (antes packages/core/api/catalog).

create function app.area_view(a app.areas) returns jsonb
language sql stable
as $$ select jsonb_build_object('id', a.id, 'name', a.name, 'active', a.active) $$;

create function app.product_view(pr app.products) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', pr.id, 'name', pr.name, 'price', pr.price::text, 'category', pr.category,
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

-- ── Áreas ──────────────────────────────────────────────────────────────────────────────────────

create function public.areas_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('core.catalog.read');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(app.area_view(a) order by a.name)
                   from app.areas a where a.business_id = c.business_id), '[]');
end $$;

create function public.area_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  created app.areas;
begin
  perform app.only_keys(p, array['name']);
  insert into app.areas (business_id, name) values (c.business_id, app.arg_text(p, 'name', 60))
  returning * into created;
  perform app.signal(c.business_id, '{catalog}');
  return app.area_view(created);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

create function public.area_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  updated app.areas;
begin
  perform app.only_keys(p, array['id', 'name', 'active']);
  if not (app.has(p, 'name') or app.has(p, 'active')) then perform app.invalid(''); end if;
  update app.areas set
    name = coalesce(app.arg_text(p, 'name', 60, false), name),
    active = coalesce(app.arg_bool(p, 'active', false), active)
  where business_id = c.business_id and id = app.arg_uuid(p, 'id')
  returning * into updated;
  if updated.id is null then perform app.fail(404, 'not_found'); end if;
  perform app.signal(c.business_id, '{catalog}');
  return app.area_view(updated);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

-- ── Productos ──────────────────────────────────────────────────────────────────────────────────

create function public.products_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.read');
  filter text;
begin
  perform app.only_keys(p, array['active']);
  filter := coalesce(app.arg_enum(p, 'active', array['true', 'false', 'all'], false), 'true');
  return coalesce((
    select jsonb_agg(app.product_view(pr) order by pr.name)
    from app.products pr
    where pr.business_id = c.business_id
      and (filter = 'all' or pr.active = (filter = 'true'))
  ), '[]');
end $$;

-- Componentes y opciones de un combo: productos del negocio, activos y que no sean combos.
create function app.require_simple_products(business uuid, ids uuid[]) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select count(*) from app.products pr
      where pr.business_id = business and pr.id = any (ids) and pr.active and not pr.is_combo)
     <> (select count(distinct x) from unnest(ids) x) then
    perform app.fail(422, 'invalid_reference');
  end if;
end $$;

create function app.require_active_area(business uuid, area uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from app.areas a where a.business_id = business and a.id = area and a.active) then
    perform app.fail(422, 'invalid_reference');
  end if;
end $$;

create function public.product_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  is_combo boolean;
  area uuid;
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
  perform app.only_keys(p, array['name', 'price', 'category', 'areaId', 'isCombo', 'trackStock', 'comboItems', 'comboChoices']);
  is_combo := app.arg_bool(p, 'isCombo');
  if not (p ? 'areaId') then perform app.invalid('areaId'); end if;
  area := app.arg_uuid(p, 'areaId', false);
  if items is not null and jsonb_typeof(items) = 'null' then items := null; end if;
  if choices is not null and jsonb_typeof(choices) = 'null' then choices := null; end if;

  if is_combo then
    if area is not null then perform app.invalid('areaId'); end if;
    if items is null and choices is null then perform app.invalid('comboItems'); end if;
  else
    if area is null then perform app.invalid('areaId'); end if;
    if items is not null or choices is not null then perform app.invalid('comboItems'); end if;
    perform app.require_active_area(c.business_id, area);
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

  insert into app.products (business_id, name, price, category, area_id, is_combo, track_stock)
  values (c.business_id, app.arg_text(p, 'name', 80), app.arg_money(p, 'price'),
          app.arg_enum(p, 'category', array['food', 'drinks']), area, is_combo, app.arg_bool(p, 'trackStock'))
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

create function public.product_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.catalog.manage');
  current_row app.products;
  updated app.products;
  area uuid;
begin
  perform app.only_keys(p, array['id', 'name', 'price', 'category', 'areaId', 'trackStock', 'active']);
  if (select count(*) from jsonb_object_keys(p) k where k <> 'id') = 0 then perform app.invalid(''); end if;
  select * into current_row from app.products pr
  where pr.business_id = c.business_id and pr.id = app.arg_uuid(p, 'id') for update;
  if current_row.id is null then perform app.fail(404, 'not_found'); end if;
  area := app.arg_uuid(p, 'areaId', false);
  if area is not null then
    if current_row.is_combo then perform app.fail(422, 'invalid_reference'); end if;
    perform app.require_active_area(c.business_id, area);
  end if;
  update app.products set
    name = coalesce(app.arg_text(p, 'name', 80, false), name),
    price = coalesce(app.arg_money(p, 'price', false), price),
    category = coalesce(app.arg_enum(p, 'category', array['food', 'drinks'], false), category),
    area_id = coalesce(area, area_id),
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

select app.lock_down_functions();
