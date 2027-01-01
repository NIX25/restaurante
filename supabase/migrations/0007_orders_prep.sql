-- Módulos Mesas (orders) y Preparación (prep).

-- ── Mesas ──────────────────────────────────────────────────────────────────────────────────────

create function app.table_row(t app.dining_tables) returns jsonb
language sql stable
as $$
  select jsonb_build_object('id', t.id, 'number', t.number, 'label', t.label, 'zone', t.zone,
                            'sort', t.sort, 'active', t.active)
$$;

-- Las mesas activas en el orden del local, cada una con su cuenta abierta (o null = disponible).
create function public.tables_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('orders.tables.read');
begin
  perform app.only_keys(p, '{}');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'number', d.number, 'label', d.label, 'zone', d.zone, 'sort', d.sort,
      'tab', (select app.tab_view(t) from app.tabs t
              where t.business_id = d.business_id and t.table_id = d.id and t.status = 'open'))
      order by d.sort, d.zone, d.number)
    from app.dining_tables d where d.business_id = c.business_id and d.active
  ), '[]');
end $$;

create function public.tables_all(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('orders.tables.manage');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(app.table_row(d) order by d.sort, d.zone, d.number)
                   from app.dining_tables d where d.business_id = c.business_id), '[]');
end $$;

create function public.table_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('orders.tables.manage');
  created app.dining_tables;
begin
  perform app.only_keys(p, array['number', 'label', 'zone', 'sort']);
  insert into app.dining_tables (business_id, number, label, zone, sort)
  values (c.business_id, app.arg_int(p, 'number', 1, 999), app.arg_text(p, 'label', 40),
          app.arg_text(p, 'zone', 40), coalesce(app.arg_int(p, 'sort', 0, 99, false), 0))
  returning * into created;
  perform app.signal(c.business_id, '{tables}');
  return app.table_row(created);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

-- Nada se borra: una mesa se desactiva, y no mientras tenga una cuenta abierta. Si cambia su
-- nombre, la cuenta abierta en ella lo toma también.
create function public.table_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('orders.tables.manage');
  target_id uuid;
  updated app.dining_tables;
begin
  perform app.only_keys(p, array['id', 'number', 'label', 'zone', 'sort', 'active']);
  if (select count(*) from jsonb_object_keys(p) k where k <> 'id') = 0 then perform app.invalid(''); end if;
  target_id := app.arg_uuid(p, 'id');
  if app.arg_bool(p, 'active', false) is false and exists (
       select 1 from app.tabs t where t.business_id = c.business_id and t.table_id = target_id
         and t.status = 'open') then
    perform app.fail(409, 'table_occupied');
  end if;
  begin
    update app.dining_tables set
      number = coalesce(app.arg_int(p, 'number', 1, 999, false), number),
      label = coalesce(app.arg_text(p, 'label', 40, false), label),
      zone = coalesce(app.arg_text(p, 'zone', 40, false), zone),
      sort = coalesce(app.arg_int(p, 'sort', 0, 99, false), sort),
      active = coalesce(app.arg_bool(p, 'active', false), active)
    where business_id = c.business_id and id = target_id
    returning * into updated;
  exception when unique_violation then
    perform app.fail(409, 'name_taken');
  end;
  if updated.id is null then perform app.fail(404, 'not_found'); end if;
  update app.tabs set label = updated.label
  where business_id = c.business_id and tabs.table_id = updated.id and status = 'open'
    and label is distinct from updated.label;
  perform app.signal(c.business_id, '{tables,tabs}');
  return app.table_row(updated);
end $$;

create function app.active_table(business uuid, table_id uuid) returns app.dining_tables
language plpgsql stable security definer set search_path = ''
as $$
declare d app.dining_tables;
begin
  select * into d from app.dining_tables x where x.business_id = business and x.id = table_id and x.active;
  if d.id is null then perform app.fail(404, 'not_found'); end if;
  return d;
end $$;

-- Ocupar una mesa: la cuenta la abre el núcleo con sus reglas (jornada abierta, una por mesa).
create function public.table_open(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('orders.tables.read');
  d app.dining_tables;
begin
  perform app.require('core.tabs.open');
  perform app.only_keys(p, array['id']);
  d := app.active_table(c.business_id, app.arg_uuid(p, 'id'));
  return app.tab_view(app.open_tab(c, '{}', d.id, d.label));
end $$;

create function public.tab_move(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('orders.tables.read');
  d app.dining_tables;
  t app.tabs;
begin
  perform app.require('core.tabs.open');
  perform app.only_keys(p, array['id', 'tableId']);
  d := app.active_table(c.business_id, app.arg_uuid(p, 'tableId'));
  t := app.lock_open_tab(c.business_id, app.arg_uuid(p, 'id'));
  begin
    update app.tabs set table_id = d.id, label = d.label where id = t.id returning * into t;
  exception when unique_violation then
    perform app.fail(409, 'table_occupied');
  end;
  perform app.signal(c.business_id, '{tables,tabs}');
  return app.tab_view(t);
end $$;

-- ── Preparación (cocina y barra) ───────────────────────────────────────────────────────────────

create function public.prep_areas(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('prep.use');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by a.name)
                   from app.areas a where a.business_id = c.business_id and a.active), '[]');
end $$;

create function app.prep_item_view(oi app.order_items) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', oi.id, 'tabId', oi.tab_id, 'tabLabel', t.label, 'tabOpenedAt', app.iso(t.opened_at),
    'productName', pr.name, 'quantity', oi.quantity,
    -- La nota se escribe en el combo; cocina y barra ven sus partes, así que la heredan.
    'note', coalesce(oi.note, parent.note), 'comboName', parent_product.name,
    'createdAt', app.iso(oi.created_at), 'deliveredAt', app.iso(oi.delivered_at))
  from app.tabs t
  join app.products pr on pr.business_id = oi.business_id and pr.id = oi.product_id
  left join app.order_items parent on parent.business_id = oi.business_id and parent.id = oi.parent_item_id
  left join app.products parent_product on parent_product.business_id = parent.business_id
                                        and parent_product.id = parent.product_id
  where t.business_id = oi.business_id and t.id = oi.tab_id
$$;

-- La cola de un área: lo pendiente en orden de llegada (de una cuenta ya cerrada, solo si es de
-- las últimas 2 horas) y lo entregado en los últimos 10 minutos, para deshacer un toque por error.
create function public.prep_queue(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('prep.use');
  area uuid;
begin
  perform app.only_keys(p, array['areaId']);
  area := app.arg_uuid(p, 'areaId');
  if not exists (select 1 from app.areas a where a.business_id = c.business_id and a.id = area and a.active) then
    perform app.fail(404, 'not_found');
  end if;
  return jsonb_build_object(
    'now', app.iso(now()),
    'undoMinutes', 10,
    'pending', coalesce((
      select jsonb_agg(app.prep_item_view(x) order by x.created_at)
      from (select oi.* from app.order_items oi
            join app.products pr on pr.business_id = oi.business_id and pr.id = oi.product_id
            join app.tabs t on t.business_id = oi.business_id and t.id = oi.tab_id
            where oi.business_id = c.business_id and pr.area_id = area and oi.status = 'pending'
              and (t.status = 'open' or oi.created_at >= now() - interval '2 hours')
            order by oi.created_at limit 500) x), '[]'),
    'recent', coalesce((
      select jsonb_agg(app.prep_item_view(x) order by x.delivered_at desc)
      from (select oi.* from app.order_items oi
            join app.products pr on pr.business_id = oi.business_id and pr.id = oi.product_id
            where oi.business_id = c.business_id and pr.area_id = area and oi.status = 'delivered'
              and oi.delivered_at >= now() - interval '10 minutes'
            order by oi.delivered_at desc limit 12) x), '[]'));
end $$;

-- Marca listo (o lo deshace dentro de 10 minutos). Un anulado no se toca; la cuenta puede estar
-- cerrada: se entrega lo que ya se pagó.
create function app.set_delivered(c app.context, item uuid, delivered boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare oi app.order_items;
begin
  select * into oi from app.order_items x where x.business_id = c.business_id and x.id = item for update;
  if oi.id is null then perform app.fail(404, 'not_found'); end if;
  if oi.status = 'voided' then perform app.fail(409, 'item_voided'); end if;
  if delivered then
    if oi.status <> 'delivered' then
      update app.order_items set status = 'delivered', delivered_at = now(), delivered_by = c.staff_id
      where id = oi.id;
    end if;
  else
    if oi.status <> 'delivered' then perform app.fail(409, 'not_delivered'); end if;
    if now() - oi.delivered_at > interval '10 minutes' then perform app.fail(409, 'undo_expired'); end if;
    update app.order_items set status = 'pending', delivered_at = null, delivered_by = null where id = oi.id;
  end if;
  perform app.signal(c.business_id, '{prep,tabs}');
  return jsonb_build_object('id', oi.id, 'status', case when delivered then 'delivered' else 'pending' end);
end $$;

create function public.prep_deliver(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c app.context := app.require('prep.use');
begin
  perform app.only_keys(p, array['id']);
  return app.set_delivered(c, app.arg_uuid(p, 'id'), true);
end $$;

create function public.prep_undo(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c app.context := app.require('prep.use');
begin
  perform app.only_keys(p, array['id']);
  return app.set_delivered(c, app.arg_uuid(p, 'id'), false);
end $$;

select app.lock_down_functions();
