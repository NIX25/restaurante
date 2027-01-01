-- Cuentas, pedidos (con combos) y pagos (antes packages/core/api/tabs). El servidor calcula el
-- dinero: total de la cuenta, recargo de tarjeta, saldo. Cada escritura bloquea la cuenta.

-- ── Punto de extensión: cargos de módulos ──────────────────────────────────────────────────────

-- Cargos que un módulo suma a una cuenta (Tiempo: bloques de billar). El núcleo nunca lee las
-- tablas del módulo: el módulo reemplaza esta vista al instalarse (0008_timer.sql).
create view app.charge_lines as
select null::uuid as business_id, null::uuid as tab_id, null::text as source, null::text as category,
       null::text as description, null::numeric(12, 2) as amount, null::timestamptz as occurred_at
where false;

-- ── Jornada ────────────────────────────────────────────────────────────────────────────────────

create function app.open_closure(business uuid, share_lock boolean default false) returns app.cash_closures
language plpgsql security definer set search_path = ''
as $$
declare r app.cash_closures;
begin
  if share_lock then
    -- El cierre toma FOR UPDATE sobre la misma fila: lo que cuenta para la caja entra antes del
    -- cierre o lo ve cerrado.
    select * into r from app.cash_closures cc
    where cc.business_id = business and cc.closed_at is null for share;
  else
    select * into r from app.cash_closures cc where cc.business_id = business and cc.closed_at is null;
  end if;
  return r;
end $$;

-- La jornada que contiene el instante (una abierta no tiene fin).
create function app.closure_at(business uuid, at timestamptz) returns app.cash_closures
language sql stable security definer set search_path = ''
as $$
  select * from app.cash_closures cc
  where cc.business_id = business and cc.opened_at <= at and (cc.closed_at is null or cc.closed_at > at)
$$;

-- Sin registro posterior, una hora informada debe caer dentro de la jornada abierta (decisión 0016).
create function app.assert_inside_shift(closure app.cash_closures, at timestamptz) returns void
language plpgsql
as $$
begin
  if at < closure.opened_at then perform app.fail(422, 'no_cash_closure_for_time'); end if;
end $$;

-- Registro posterior u hora informada: solo con `core.items.late_entry`.
create function app.require_late_entry(c app.context, p jsonb) returns boolean
language plpgsql
as $$
declare late boolean := coalesce(app.arg_bool(p, 'lateEntry', false), false);
begin
  if (late or app.has(p, 'occurredAt')) and not app.can(c, 'core.items.late_entry') then
    perform app.fail(403, 'forbidden');
  end if;
  return late;
end $$;

-- ── Vistas de cuenta ───────────────────────────────────────────────────────────────────────────

-- Dinero de una cuenta: total = pedidos vivos + cargos de módulos; pagado cuenta confirmados y
-- pendientes (el saldo baja cuando un mesero cobra); los rechazados no cuentan.
create function app.tab_money(business uuid, tab uuid, out total numeric, out paid numeric, out pending numeric)
language sql stable security definer set search_path = ''
as $$
  select
    coalesce((select sum(oi.unit_price * oi.quantity) from app.order_items oi
              where oi.business_id = business and oi.tab_id = tab and oi.status <> 'voided'), 0)
    + coalesce((select sum(cl.amount) from app.charge_lines cl
                where cl.business_id = business and cl.tab_id = tab), 0),
    coalesce((select sum(pa.amount) from app.payments pa
              where pa.business_id = business and pa.tab_id = tab and pa.status <> 'rejected'), 0),
    coalesce((select sum(pa.amount) from app.payments pa
              where pa.business_id = business and pa.tab_id = tab and pa.status = 'pending'), 0)
$$;

create function app.money(v numeric) returns text
language sql immutable
as $$ select round(v, 2)::numeric(14, 2)::text $$;

create function app.tab_view(t app.tabs) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id, 'tableId', t.table_id, 'label', t.label, 'status', t.status, 'openedBy', t.opened_by,
    'openedAt', app.iso(t.opened_at), 'closedAt', app.iso(t.closed_at), 'cashClosureId', t.cash_closure_id,
    'lateEntry', t.late_entry, 'total', app.money(m.total), 'paid', app.money(m.paid),
    'pending', app.money(m.pending), 'balance', app.money(m.total - m.paid))
  from app.tab_money(t.business_id, t.id) m
$$;

create function app.item_view(oi app.order_items, children jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', oi.id, 'tabId', oi.tab_id, 'productId', oi.product_id, 'productName', pr.name,
    'parentItemId', oi.parent_item_id, 'comboChoiceId', oi.combo_choice_id, 'quantity', oi.quantity,
    'unitPrice', oi.unit_price::text, 'lineTotal', app.money(oi.unit_price * oi.quantity),
    'note', oi.note, 'status', oi.status, 'areaId', pr.area_id, 'createdBy', oi.created_by,
    'lateEntry', oi.late_entry, 'occurredAt', app.iso(oi.occurred_at), 'createdAt', app.iso(oi.created_at),
    'void', case when oi.status = 'voided'
              then jsonb_build_object('reason', oi.void_reason, 'by', oi.voided_by, 'at', app.iso(oi.voided_at)) end,
    'comp', case when oi.comp_by is not null
              then jsonb_build_object('reason', oi.comp_reason, 'by', oi.comp_by) end,
    'children', children)
  from app.products pr where pr.business_id = oi.business_id and pr.id = oi.product_id
$$;

-- Pedidos de primer nivel con sus hijos anidados; `one_item` limita a un pedido.
create function app.item_views(business uuid, tab uuid, one_item uuid default null) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
    app.item_view(parent, coalesce((
      select jsonb_agg(app.item_view(child, '[]') order by child.created_at, child.id)
      from app.order_items child
      where child.business_id = business and child.parent_item_id = parent.id), '[]'))
    order by parent.created_at, parent.id), '[]')
  from app.order_items parent
  where parent.business_id = business and parent.tab_id = tab and parent.parent_item_id is null
    and (one_item is null or parent.id = one_item)
$$;

create function app.payment_view(pa app.payments) returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'id', pa.id, 'tabId', pa.tab_id, 'amount', pa.amount::text, 'surcharge', pa.surcharge::text,
    'charged', app.money(pa.amount + pa.surcharge), 'method', pa.method, 'status', pa.status,
    'reference', pa.reference, 'receivedBy', pa.received_by, 'lateEntry', pa.late_entry,
    'occurredAt', app.iso(pa.occurred_at), 'createdAt', app.iso(pa.created_at),
    'rejection', case when pa.status = 'rejected'
                   then jsonb_build_object('reason', pa.reject_reason, 'by', pa.rejected_by, 'at', app.iso(pa.rejected_at)) end)
$$;

create function app.charge_views(business uuid, tab uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'source', cl.source, 'category', cl.category, 'description', cl.description,
    'amount', app.money(cl.amount), 'occurredAt', app.iso(cl.occurred_at)) order by cl.occurred_at), '[]')
  from app.charge_lines cl where cl.business_id = business and cl.tab_id = tab
$$;

-- ── Cuentas ────────────────────────────────────────────────────────────────────────────────────

-- La bloquea para cualquier escritura que toque su saldo; 404 o 409 `tab_closed`.
create function app.lock_open_tab(business uuid, tab uuid) returns app.tabs
language plpgsql security definer set search_path = ''
as $$
declare t app.tabs;
begin
  select * into t from app.tabs x where x.business_id = business and x.id = tab for update;
  if t.id is null then perform app.fail(404, 'not_found'); end if;
  if t.status <> 'open' then perform app.fail(409, 'tab_closed'); end if;
  return t;
end $$;

-- Abre una cuenta en la jornada abierta (o, con registro posterior, en la que contiene su hora).
-- `table_id` lo pone un módulo (Mesas); una cuenta abierta por mesa (409 `table_occupied`).
create function app.open_tab(c app.context, p jsonb, table_id uuid, label text) returns app.tabs
language plpgsql security definer set search_path = ''
as $$
declare
  late boolean := app.require_late_entry(c, p);
  at timestamptz := app.occurred_at(p);
  closure app.cash_closures;
  created app.tabs;
begin
  if late then
    closure := app.closure_at(c.business_id, at);
    if closure.id is null then perform app.fail(422, 'no_cash_closure_for_time'); end if;
  else
    closure := app.open_closure(c.business_id);
    if closure.id is null then perform app.fail(409, 'no_open_cash_closure'); end if;
    perform app.assert_inside_shift(closure, at);
  end if;
  begin
    insert into app.tabs (business_id, table_id, label, opened_by, opened_at, occurred_at, cash_closure_id, late_entry)
    values (c.business_id, table_id, label, c.staff_id, at, at, closure.id, late)
    returning * into created;
  exception when unique_violation then
    perform app.fail(409, 'table_occupied');
  end;
  perform app.signal(c.business_id, '{tabs,tables}');
  return created;
end $$;

create function public.tabs_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.tabs.read');
  closure uuid;
begin
  perform app.only_keys(p, array['status', 'cashClosureId']);
  perform app.arg_enum(p, 'status', array['open'], false);
  closure := app.arg_uuid(p, 'cashClosureId', false);
  if closure is not null and app.has(p, 'status') then perform app.invalid('status'); end if;
  return coalesce((
    select jsonb_agg(app.tab_view(t) order by t.opened_at desc)
    from app.tabs t
    where t.business_id = c.business_id
      and (case when closure is null then t.status = 'open' else t.cash_closure_id = closure end)
  ), '[]');
end $$;

create function public.tab_open(p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c app.context := app.require('core.tabs.open');
begin
  perform app.only_keys(p, array['label', 'occurredAt', 'lateEntry']);
  return app.tab_view(app.open_tab(c, p, null, app.arg_text(p, 'label', 60, false)));
end $$;

create function public.tab_get(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.tabs.read');
  t app.tabs;
begin
  perform app.only_keys(p, array['id']);
  select * into t from app.tabs x where x.business_id = c.business_id and x.id = app.arg_uuid(p, 'id');
  if t.id is null then perform app.fail(404, 'not_found'); end if;
  return app.tab_view(t) || jsonb_build_object(
    'items', app.item_views(c.business_id, t.id),
    'charges', app.charge_views(c.business_id, t.id),
    'payments', coalesce((select jsonb_agg(app.payment_view(pa) order by pa.occurred_at, pa.created_at)
                          from app.payments pa where pa.business_id = c.business_id and pa.tab_id = t.id), '[]'));
end $$;

-- Cierra solo con saldo cero (las transferencias pendientes cuentan como pagadas: "por cobrar"),
-- y sin cobros en mano de meseros que la caja aún no recibe.
create function public.tab_close(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.payments.manage');
  t app.tabs;
  m record;
begin
  perform app.only_keys(p, array['id']);
  t := app.lock_open_tab(c.business_id, app.arg_uuid(p, 'id'));
  m := app.tab_money(c.business_id, t.id);
  if m.total - m.paid <> 0 then perform app.fail(409, 'balance_not_zero'); end if;
  if exists (select 1 from app.payments pa
             where pa.business_id = c.business_id and pa.tab_id = t.id
               and pa.status = 'pending' and pa.method in ('cash', 'card')) then
    perform app.fail(409, 'pending_collections');
  end if;
  update app.tabs set status = 'closed', closed_at = now() where id = t.id returning * into t;
  perform app.signal(c.business_id, '{tabs,tables,timer}');
  return app.tab_view(t);
end $$;

-- ── Combos ─────────────────────────────────────────────────────────────────────────────────────

-- Valida la forma del reparto (400); el sentido lo valida app.combo_targets (422).
create function app.check_mix_shape(mix jsonb) returns void
language plpgsql
as $$
declare
  entry jsonb;
  pick jsonb;
begin
  if jsonb_typeof(mix) <> 'array' or jsonb_array_length(mix) > 5 then perform app.invalid('choices'); end if;
  for entry in select * from jsonb_array_elements(mix) loop
    perform app.only_keys(entry, array['choiceId', 'picks']);
    perform app.arg_uuid(entry, 'choiceId');
    if jsonb_typeof(entry -> 'picks') is distinct from 'array'
       or jsonb_array_length(entry -> 'picks') not between 1 and 10 then
      perform app.invalid('choices');
    end if;
    for pick in select * from jsonb_array_elements(entry -> 'picks') loop
      perform app.only_keys(pick, array['productId', 'quantity']);
      perform app.arg_uuid(pick, 'productId');
      perform app.arg_int(pick, 'quantity', 1, 20);
    end loop;
  end loop;
end $$;

-- Los hijos que debe tener un combo pedido `qty` veces con ese reparto: las partes fijas y lo
-- elegido de cada parte a elegir. 422 `invalid_combo_mix` si el reparto no cuadra con el combo.
create function app.combo_targets(business uuid, combo uuid, mix jsonb, qty integer)
returns table (product_id uuid, combo_choice_id uuid, quantity integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  ch record;
  picks jsonb;
begin
  if jsonb_array_length(mix) <> (select count(*) from app.combo_choices x
                                 where x.business_id = business and x.combo_id = combo) then
    perform app.fail(422, 'invalid_combo_mix');
  end if;
  for ch in select x.id, x.quantity from app.combo_choices x
            where x.business_id = business and x.combo_id = combo loop
    if (select count(*) from jsonb_array_elements(mix) e where (e ->> 'choiceId')::uuid = ch.id) <> 1 then
      perform app.fail(422, 'invalid_combo_mix');
    end if;
    select e -> 'picks' into picks from jsonb_array_elements(mix) e where (e ->> 'choiceId')::uuid = ch.id;
    if (select count(distinct k ->> 'productId') from jsonb_array_elements(picks) k) <> jsonb_array_length(picks)
       or exists (select 1 from jsonb_array_elements(picks) k
                  where not exists (select 1 from app.combo_choice_options o
                                    where o.business_id = business and o.choice_id = ch.id
                                      and o.product_id = (k ->> 'productId')::uuid))
       or (select sum((k ->> 'quantity')::integer) from jsonb_array_elements(picks) k) <> ch.quantity then
      perform app.fail(422, 'invalid_combo_mix');
    end if;
  end loop;
  return query
    select ci.product_id, null::uuid, ci.quantity * qty
    from app.combo_items ci where ci.business_id = business and ci.combo_id = combo
    union all
    select (k ->> 'productId')::uuid, (e ->> 'choiceId')::uuid, (k ->> 'quantity')::integer * qty
    from jsonb_array_elements(mix) e, jsonb_array_elements(e -> 'picks') k;
end $$;

-- El reparto vigente de un pedido de combo, leído de sus hijos activos.
create function app.current_mix(business uuid, parent app.order_items) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'choiceId', ch.id,
    'picks', coalesce((select jsonb_agg(jsonb_build_object('productId', oi.product_id,
                                                           'quantity', oi.quantity / parent.quantity)
                                        order by oi.created_at)
                       from app.order_items oi
                       where oi.business_id = business and oi.parent_item_id = parent.id
                         and oi.combo_choice_id = ch.id and oi.status <> 'voided'), '[]'))
    order by ch.sort_order), '[]')
  from app.combo_choices ch where ch.business_id = business and ch.combo_id = parent.product_id
$$;

create function app.insert_child(c app.context, parent app.order_items, target record) returns void
language plpgsql security definer set search_path = ''
as $$
declare child app.products;
begin
  select * into child from app.products pr where pr.business_id = c.business_id and pr.id = target.product_id;
  -- Una parte fija pudo salir del menú (el combo se sigue vendiendo); una elegida no.
  if child.id is null or child.is_combo or (target.combo_choice_id is not null and not child.active) then
    perform app.fail(422, 'invalid_reference');
  end if;
  insert into app.order_items (business_id, tab_id, product_id, parent_item_id, combo_choice_id, quantity,
                               unit_price, status, delivered_at, delivered_by, created_by, occurred_at, late_entry)
  values (c.business_id, parent.tab_id, child.id, parent.id, target.combo_choice_id, target.quantity, 0,
          parent.status, parent.delivered_at, parent.delivered_by, c.staff_id, parent.occurred_at, parent.late_entry);
end $$;

-- Lleva los hijos de un combo a su cantidad y reparto: actualiza lo que cambia, anula lo que sale
-- y agrega lo nuevo (nada se borra). Devuelve {before, after} para la auditoría; null si no es combo.
create function app.sync_combo_children(c app.context, parent app.order_items, qty integer, mix jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  is_combo boolean;
  before_mix jsonb;
  after_mix jsonb;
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
  create temp table if not exists pg_temp.combo_targets_tmp (
    product_id uuid, combo_choice_id uuid, quantity integer) on commit drop;
  delete from pg_temp.combo_targets_tmp;
  insert into pg_temp.combo_targets_tmp
    select * from app.combo_targets(c.business_id, parent.product_id, after_mix, qty);

  -- Anular lo que ya no va.
  update app.order_items oi set status = 'voided', void_reason = 'Cambio de mezcla del combo',
                                voided_by = c.staff_id, voided_at = now()
  where oi.business_id = c.business_id and oi.parent_item_id = parent.id and oi.status <> 'voided'
    and not exists (select 1 from pg_temp.combo_targets_tmp t
                    where t.product_id = oi.product_id
                      and t.combo_choice_id is not distinct from oi.combo_choice_id);
  for target in select * from pg_temp.combo_targets_tmp loop
    select * into existing from app.order_items oi
    where oi.business_id = c.business_id and oi.parent_item_id = parent.id and oi.status <> 'voided'
      and oi.product_id = target.product_id and oi.combo_choice_id is not distinct from target.combo_choice_id;
    if existing.id is null then
      perform app.insert_child(c, (select x from app.order_items x where x.id = parent.id), target);
    elsif existing.quantity <> target.quantity then
      update app.order_items set quantity = target.quantity where id = existing.id;
    end if;
  end loop;
  return jsonb_build_object('before', before_mix, 'after', after_mix);
end $$;

-- ── Pedidos ────────────────────────────────────────────────────────────────────────────────────

create function public.item_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.items.add');
  t app.tabs;
  product app.products;
  late boolean;
  at timestamptz;
  closure app.cash_closures;
  parent app.order_items;
  mix jsonb;
  target record;
begin
  perform app.only_keys(p, array['tabId', 'productId', 'quantity', 'note', 'choices', 'occurredAt', 'lateEntry']);
  late := app.require_late_entry(c, p);
  at := app.occurred_at(p);
  mix := case when app.has(p, 'choices') then p -> 'choices' end;
  if mix is not null then perform app.check_mix_shape(mix); end if;
  t := app.lock_open_tab(c.business_id, app.arg_uuid(p, 'tabId'));
  select * into product from app.products pr
  where pr.business_id = c.business_id and pr.id = app.arg_uuid(p, 'productId');
  if product.id is null or not product.active then perform app.fail(422, 'invalid_reference'); end if;
  if not product.is_combo and mix is not null then perform app.fail(422, 'invalid_combo_mix'); end if;
  if app.has(p, 'occurredAt') and not late then
    closure := app.open_closure(c.business_id);
    if closure.id is null then perform app.fail(422, 'no_cash_closure_for_time'); end if;
    perform app.assert_inside_shift(closure, at);
  end if;

  -- Lo anotado en papel entra como entregado: no aparece en cocina ni barra.
  insert into app.order_items (business_id, tab_id, product_id, quantity, unit_price, note, status,
                               delivered_at, delivered_by, created_by, occurred_at, late_entry)
  values (c.business_id, t.id, product.id, app.arg_int(p, 'quantity', 1, 99), product.price,
          app.arg_text(p, 'note', 200, false),
          case when late then 'delivered' else 'pending' end,
          case when late then at end, case when late then c.staff_id end, c.staff_id, at, late)
  returning * into parent;

  if product.is_combo then
    for target in select * from app.combo_targets(c.business_id, product.id, coalesce(mix, '[]'), parent.quantity) loop
      perform app.insert_child(c, parent, target);
    end loop;
  end if;
  perform app.signal(c.business_id, '{tabs,tables,prep,timer}');
  return app.item_views(c.business_id, t.id, parent.id) -> 0;
end $$;

-- Orden: existe, luego autoridad (ventana), luego estado, para no filtrar el estado.
create function app.load_editable_item(c app.context, item uuid, bypass_window boolean) returns app.order_items
language plpgsql security definer set search_path = ''
as $$
declare
  first_row app.order_items;
  window_minutes integer := coalesce((app.setting(c, 'core', 'item_edit_window_minutes'))::integer, 5);
  result app.order_items;
begin
  select * into first_row from app.order_items oi where oi.business_id = c.business_id and oi.id = item;
  if first_row.id is null then perform app.fail(404, 'not_found'); end if;
  if not bypass_window and now() - first_row.created_at >= make_interval(mins => window_minutes) then
    perform app.fail(403, 'edit_window_expired');
  end if;
  perform app.lock_open_tab(c.business_id, first_row.tab_id);
  select * into result from app.order_items oi where oi.id = item;
  if result.parent_item_id is not null then perform app.fail(409, 'combo_child'); end if;
  if result.status = 'voided' then perform app.fail(409, 'item_voided'); end if;
  return result;
end $$;

create function public.item_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require_any('{core.items.edit_in_window,core.items.modify}');
  item app.order_items;
  qty integer;
  new_note text;
  mix jsonb;
  mix_change jsonb;
begin
  perform app.only_keys(p, array['id', 'quantity', 'note', 'choices']);
  if not (p ? 'quantity' or p ? 'note' or p ? 'choices') then perform app.invalid(''); end if;
  mix := case when app.has(p, 'choices') then p -> 'choices' end;
  if mix is not null then perform app.check_mix_shape(mix); end if;
  item := app.load_editable_item(c, app.arg_uuid(p, 'id'), app.can(c, 'core.items.modify'));
  qty := coalesce(app.arg_int(p, 'quantity', 1, 99, false), item.quantity);
  new_note := case when p ? 'note' then app.arg_text(p, 'note', 200, false) else item.note end;
  -- Hijos primero: un reparto malo falla antes de cambiar nada.
  mix_change := app.sync_combo_children(c, item, qty, mix);
  update app.order_items set quantity = qty, note = new_note where id = item.id;
  perform app.audit(c, 'item.edited', 'order_item', item.id,
    jsonb_build_object('quantity', item.quantity, 'note', item.note)
      || coalesce(jsonb_build_object('mix', mix_change -> 'before'), '{}'),
    jsonb_build_object('quantity', qty, 'note', new_note)
      || coalesce(jsonb_build_object('mix', mix_change -> 'after'), '{}'));
  perform app.signal(c.business_id, '{tabs,tables,prep}');
  return app.item_views(c.business_id, item.tab_id, item.id) -> 0;
end $$;

create function public.item_void(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require_any('{core.items.edit_in_window,core.items.modify}');
  item app.order_items;
  reason text;
  child_ids uuid[];
begin
  perform app.only_keys(p, array['id', 'reason']);
  reason := app.arg_text(p, 'reason', 200);
  item := app.load_editable_item(c, app.arg_uuid(p, 'id'), app.can(c, 'core.items.modify'));
  select coalesce(array_agg(oi.id), '{}') into child_ids from app.order_items oi
  where oi.business_id = c.business_id and oi.parent_item_id = item.id and oi.status <> 'voided';
  update app.order_items set status = 'voided', void_reason = reason, voided_by = c.staff_id, voided_at = now()
  where business_id = c.business_id and (id = item.id or id = any (child_ids));
  perform app.audit(c, 'item.voided', 'order_item', item.id,
    jsonb_build_object('status', item.status, 'quantity', item.quantity, 'unitPrice', item.unit_price::text),
    jsonb_build_object('status', 'voided', 'reason', reason, 'childIds', to_jsonb(child_ids)));
  perform app.signal(c.business_id, '{tabs,tables,prep,timer}');
  return app.item_views(c.business_id, item.tab_id, item.id) -> 0;
end $$;

-- Cortesía: solo el dueño. Lo que ya es gratis se devuelve igual.
create function public.item_comp(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.items.comp');
  item app.order_items;
  reason text;
begin
  perform app.only_keys(p, array['id', 'reason']);
  reason := app.arg_text(p, 'reason', 200);
  item := app.load_editable_item(c, app.arg_uuid(p, 'id'), true);
  if item.comp_by is null then
    update app.order_items set unit_price = 0, comp_by = c.staff_id, comp_reason = reason where id = item.id;
    perform app.audit(c, 'item.comped', 'order_item', item.id,
      jsonb_build_object('unitPrice', item.unit_price::text), jsonb_build_object('unitPrice', '0.00', 'reason', reason));
  end if;
  perform app.signal(c.business_id, '{tabs,tables}');
  return app.item_views(c.business_id, item.tab_id, item.id) -> 0;
end $$;

-- ── Pagos ──────────────────────────────────────────────────────────────────────────────────────

-- El monto abona a la cuenta; el recargo de tarjeta se calcula aquí (techo al centavo, decisión
-- 0012) y se guarda aparte. Un mesero que cobra (sin `payments.manage`) siempre deja el pago
-- pendiente hasta que la caja recibe el dinero; la caja solo puede dejar pendiente una transferencia.
create function public.payment_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require_any('{core.payments.manage,core.payments.collect}');
  collector boolean := not app.can(c, 'core.payments.manage');
  method text;
  status text;
  late boolean;
  at timestamptz;
  amount numeric(12, 2);
  t app.tabs;
  closure app.cash_closures;
  m record;
  rate numeric;
  created app.payments;
begin
  perform app.only_keys(p, array['tabId', 'amount', 'method', 'status', 'reference', 'occurredAt', 'lateEntry']);
  method := app.arg_enum(p, 'method', array['cash', 'card', 'transfer']);
  status := coalesce(app.arg_enum(p, 'status', array['confirmed', 'pending'], false), 'confirmed');
  amount := app.arg_money(p, 'amount', true, true);
  if collector then
    -- El rol puede cobrar solo si el negocio lo activó, y nunca registra cobros en papel.
    if not coalesce((app.setting(c, 'core', 'waiters_collect'))::boolean, false)
       or app.has(p, 'lateEntry') or app.has(p, 'occurredAt') then
      perform app.fail(403, 'forbidden');
    end if;
    status := 'pending';
  elsif status = 'pending' and method <> 'transfer' then
    perform app.fail(422, 'pending_not_allowed');
  end if;
  late := app.require_late_entry(c, p);
  at := app.occurred_at(p);
  t := app.lock_open_tab(c.business_id, app.arg_uuid(p, 'tabId'));

  if not late then
    closure := app.open_closure(c.business_id, true);
    if closure.id is null then perform app.fail(409, 'no_open_cash_closure'); end if;
    perform app.assert_inside_shift(closure, at);
  else
    closure := app.closure_at(c.business_id, at);
    if closure.id is not null then
      select * into closure from app.cash_closures cc where cc.id = closure.id for share;
    end if;
    if closure.id is null then perform app.fail(422, 'no_cash_closure_for_time'); end if;
    if method = 'cash' and closure.closed_at is not null then perform app.fail(409, 'cash_closure_closed'); end if;
  end if;

  m := app.tab_money(c.business_id, t.id);
  if amount > m.total - m.paid then perform app.fail(409, 'payment_exceeds_balance'); end if;
  rate := coalesce((app.setting(c, 'core', 'card_surcharge'))::numeric, 0);
  insert into app.payments (business_id, tab_id, amount, method, surcharge, status, reference,
                            received_by, occurred_at, late_entry)
  values (c.business_id, t.id, amount, method,
          case when method = 'card' then ceil(amount * rate * 100) / 100 else 0 end,
          status, app.arg_text(p, 'reference', 80, false), c.staff_id, at, late)
  returning * into created;
  perform app.signal(c.business_id, '{tabs,tables,cash}');
  return jsonb_build_object('payment', app.payment_view(created), 'tab', app.tab_view(t));
end $$;

create function public.payments_list(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.payments.manage');
  closure app.cash_closures;
begin
  perform app.only_keys(p, array['status', 'cashClosureId']);
  if app.has(p, 'status') = app.has(p, 'cashClosureId') then perform app.invalid('status'); end if;
  if app.has(p, 'status') then
    perform app.arg_enum(p, 'status', array['pending']);
    return coalesce((select jsonb_agg(app.payment_view(pa) order by pa.occurred_at)
                     from app.payments pa where pa.business_id = c.business_id and pa.status = 'pending'), '[]');
  end if;
  select * into closure from app.cash_closures cc
  where cc.business_id = c.business_id and cc.id = app.arg_uuid(p, 'cashClosureId');
  if closure.id is null then perform app.fail(404, 'not_found'); end if;
  -- Los pagos pertenecen a la jornada por su hora real, no por su cuenta.
  return coalesce((select jsonb_agg(app.payment_view(pa) order by pa.occurred_at)
                   from app.payments pa
                   where pa.business_id = c.business_id and pa.occurred_at >= closure.opened_at
                     and (closure.closed_at is null or pa.occurred_at < closure.closed_at)), '[]');
end $$;

create function public.payment_confirm(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.payments.manage');
  pay app.payments;
  ref text;
begin
  perform app.only_keys(p, array['id', 'reference']);
  select * into pay from app.payments pa
  where pa.business_id = c.business_id and pa.id = app.arg_uuid(p, 'id') for update;
  if pay.id is null then perform app.fail(404, 'not_found'); end if;
  if pay.status <> 'pending' then perform app.fail(409, 'payment_not_pending'); end if;
  ref := coalesce(app.arg_text(p, 'reference', 80, false), pay.reference);
  update app.payments set status = 'confirmed', reference = ref where id = pay.id returning * into pay;
  perform app.audit(c, 'payment.confirmed', 'payment', pay.id,
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'confirmed', 'reference', ref));
  perform app.signal(c.business_id, '{tabs,cash}');
  return app.payment_view(pay);
end $$;

-- El dinero nunca llegó a la caja: el pago queda como rechazado, el saldo vuelve a la cuenta y,
-- si la cuenta ya estaba cerrada (una transferencia), se reabre sin mesa para que la deuda se vea.
create function public.payment_reject(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.payments.manage');
  pay app.payments;
  t app.tabs;
  reason text;
  reopened boolean;
begin
  perform app.only_keys(p, array['id', 'reason']);
  reason := app.arg_text(p, 'reason', 200);
  select * into pay from app.payments pa
  where pa.business_id = c.business_id and pa.id = app.arg_uuid(p, 'id') for update;
  if pay.id is null then perform app.fail(404, 'not_found'); end if;
  select * into t from app.tabs x where x.business_id = c.business_id and x.id = pay.tab_id for update;
  if pay.status <> 'pending' then perform app.fail(409, 'payment_not_pending'); end if;
  reopened := t.status <> 'open';
  if reopened then
    update app.tabs set status = 'open', closed_at = null, table_id = null where id = t.id;
  end if;
  update app.payments set status = 'rejected', rejected_by = c.staff_id, rejected_at = now(), reject_reason = reason
  where id = pay.id returning * into pay;
  perform app.audit(c, 'payment.rejected', 'payment', pay.id,
    jsonb_build_object('status', 'pending', 'amount', pay.amount::text, 'receivedBy', pay.received_by),
    jsonb_build_object('status', 'rejected', 'reason', reason) || case when reopened then '{"tabReopened": true}'::jsonb else '{}'::jsonb end);
  perform app.signal(c.business_id, '{tabs,tables,cash}');
  return app.payment_view(pay);
end $$;

select app.lock_down_functions();
