-- Pedidos de una tienda (módulo `counter`, docs/plan-cosmeticos.md fases 3 y 4). Un pedido es una
-- cuenta (`tabs`) de tipo `order`: reutiliza pedidos con precio copiado, pagos, el descuento de
-- existencias y los reportes. Suma clienta, dirección, fecha de entrega, estados y descuentos.
-- No usa jornada de caja: la tienda solo registra.

-- ── Módulo y permisos ──────────────────────────────────────────────────────────────────────────

alter table app.business_modules drop constraint business_modules_module_id_check;
alter table app.business_modules add constraint business_modules_module_id_check
  check (module_id in ('orders', 'prep', 'timer', 'stock', 'counter'));
alter table app.permissions drop constraint permissions_module_id_check;
alter table app.permissions add constraint permissions_module_id_check
  check (module_id in ('core', 'orders', 'prep', 'timer', 'stock', 'counter'));

insert into app.permissions (permission, module_id, roles) values
  ('counter.use', 'counter', '{cashier}'),
  -- Descuentos: solo el dueño (y quedan en la auditoría).
  ('counter.discount', 'counter', '{}');
insert into app.menu_entries (module_id, label, path, permission, sort) values
  ('counter', 'Pedidos', '/pedidos', 'counter.use', 0);

-- ── Pedidos sobre `tabs` ───────────────────────────────────────────────────────────────────────

alter table app.tabs
  add column kind text not null default 'tab' check (kind in ('tab', 'order')),
  add column customer_phone text check (customer_phone is null or length(trim(customer_phone)) between 1 and 30),
  add column customer_address text check (customer_address is null or length(trim(customer_address)) between 1 and 200),
  add column deliver_on date,
  add column note text check (note is null or length(trim(note)) between 1 and 300),
  add column cancelled_by uuid,
  add column cancel_reason text,
  add constraint tabs_cancelled_by_fk foreign key (business_id, cancelled_by) references app.staff (business_id, id);
create index tabs_cancelled_by_idx on app.tabs (business_id, cancelled_by);
create index tabs_kind_status_idx on app.tabs (business_id, kind, status);

-- Un pedido no pertenece a una jornada; una cuenta de restaurante sí, siempre.
alter table app.tabs alter column cash_closure_id drop not null;
alter table app.tabs add constraint tabs_closure_kind_check check (kind = 'order' or cash_closure_id is not null);

alter table app.tabs drop constraint tabs_status_check;
alter table app.tabs drop constraint tabs_closed_at_check;
alter table app.tabs add constraint tabs_status_check check (status in ('open', 'closed', 'cancelled'));
alter table app.tabs add constraint tabs_closed_at_check check ((status = 'open') = (closed_at is null));
alter table app.tabs add constraint tabs_cancel_check check (
  (status = 'cancelled') = (cancelled_by is not null and cancel_reason is not null)
);

-- ── Descuentos por línea ───────────────────────────────────────────────────────────────────────

alter table app.order_items add column discount numeric(12, 2) not null default 0;
alter table app.order_items add constraint order_items_discount_check
  check (discount >= 0 and discount <= unit_price * quantity);

create or replace function app.tab_money(business uuid, tab uuid, out total numeric, out paid numeric, out pending numeric)
language sql stable security definer set search_path = ''
as $$
  select
    coalesce((select sum(oi.unit_price * oi.quantity - oi.discount) from app.order_items oi
              where oi.business_id = business and oi.tab_id = tab and oi.status <> 'voided'), 0)
    + coalesce((select sum(cl.amount) from app.charge_lines cl
                where cl.business_id = business and cl.tab_id = tab), 0),
    coalesce((select sum(pa.amount) from app.payments pa
              where pa.business_id = business and pa.tab_id = tab and pa.status <> 'rejected'), 0),
    coalesce((select sum(pa.amount) from app.payments pa
              where pa.business_id = business and pa.tab_id = tab and pa.status = 'pending'), 0)
$$;

create or replace function app.item_view(oi app.order_items, children jsonb) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', oi.id, 'tabId', oi.tab_id, 'productId', oi.product_id, 'productName', pr.name,
    'parentItemId', oi.parent_item_id, 'comboChoiceId', oi.combo_choice_id, 'quantity', oi.quantity,
    'unitPrice', oi.unit_price::text, 'discount', oi.discount::text,
    'lineTotal', app.money(oi.unit_price * oi.quantity - oi.discount),
    'note', oi.note, 'status', oi.status, 'areaId', pr.area_id, 'createdBy', oi.created_by,
    'lateEntry', oi.late_entry, 'occurredAt', app.iso(oi.occurred_at), 'createdAt', app.iso(oi.created_at),
    'void', case when oi.status = 'voided'
              then jsonb_build_object('reason', oi.void_reason, 'by', oi.voided_by, 'at', app.iso(oi.voided_at)) end,
    'comp', case when oi.comp_by is not null
              then jsonb_build_object('reason', oi.comp_reason, 'by', oi.comp_by) end,
    'children', children)
  from app.products pr where pr.business_id = oi.business_id and pr.id = oi.product_id
$$;

-- ── Vistas del pedido ──────────────────────────────────────────────────────────────────────────

-- Estado para la pantalla: apartado (falta entregar), por cobrar (entregado con saldo), listo o cancelado.
create function app.order_state(t app.tabs, balance numeric, delivered boolean) returns text
language sql immutable
as $$
  select case
    when t.status = 'cancelled' then 'cancelled'
    when not delivered then 'reserved'
    when balance > 0 then 'unpaid'
    else 'done'
  end
$$;

create function app.order_view(t app.tabs) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with m as (select * from app.tab_money(t.business_id, t.id)),
  live as (
    select oi.* from app.order_items oi
    where oi.business_id = t.business_id and oi.tab_id = t.id and oi.status <> 'voided'
  ),
  d as (select not exists (select 1 from live where live.status = 'pending') as delivered)
  select jsonb_build_object(
    'id', t.id,
    'customer', jsonb_build_object('name', t.label, 'phone', t.customer_phone, 'address', t.customer_address),
    'deliverOn', t.deliver_on::text, 'note', t.note,
    'state', app.order_state(t, m.total - m.paid, d.delivered),
    'delivered', d.delivered,
    'total', app.money(m.total), 'paid', app.money(m.paid), 'balance', app.money(m.total - m.paid),
    'discount', app.money(coalesce((select sum(live.discount) from live), 0)),
    'summary', coalesce((
      select string_agg(live.quantity || ' × ' || pr.name, ', ' order by live.created_at)
      from live join app.products pr on pr.business_id = live.business_id and pr.id = live.product_id), ''),
    'createdAt', app.iso(t.created_at), 'closedAt', app.iso(t.closed_at), 'cancelReason', t.cancel_reason)
  from m, d
$$;

create function app.order_detail(t app.tabs) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select app.order_view(t) || jsonb_build_object(
    'items', app.item_views(t.business_id, t.id),
    'payments', coalesce((select jsonb_agg(app.payment_view(pa) order by pa.occurred_at, pa.created_at)
                          from app.payments pa where pa.business_id = t.business_id and pa.tab_id = t.id), '[]'))
$$;

create function app.lock_order(business uuid, id uuid) returns app.tabs
language plpgsql security definer set search_path = ''
as $$
declare t app.tabs;
begin
  select * into t from app.tabs x where x.business_id = business and x.id = lock_order.id and x.kind = 'order' for update;
  if t.id is null then perform app.fail(404, 'not_found'); end if;
  if t.status <> 'open' then perform app.fail(409, 'order_closed'); end if;
  return t;
end $$;

-- Entregado y sin saldo: el pedido queda listo (cerrado).
create function app.close_order_if_done(t app.tabs) returns void
language plpgsql security definer set search_path = ''
as $$
declare m record;
begin
  m := app.tab_money(t.business_id, t.id);
  if m.total - m.paid <= 0 and not exists (
       select 1 from app.order_items oi
       where oi.business_id = t.business_id and oi.tab_id = t.id and oi.status = 'pending') then
    update app.tabs set status = 'closed', closed_at = now() where id = t.id;
  end if;
end $$;

-- Un pago de la tienda: lo recibe ella misma, así que entra confirmado y sin jornada.
create function app.record_order_payment(c app.context, t app.tabs, amount numeric, method text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m record := app.tab_money(t.business_id, t.id);
  rate numeric := coalesce((app.setting(c, 'core', 'card_surcharge'))::numeric, 0);
begin
  if amount > m.total - m.paid then perform app.fail(409, 'payment_exceeds_balance'); end if;
  insert into app.payments (business_id, tab_id, amount, method, surcharge, status, received_by, occurred_at)
  values (c.business_id, t.id, amount, method,
          case when method = 'card' then ceil(amount * rate * 100) / 100 else 0 end,
          'confirmed', c.staff_id, now());
end $$;

-- Cliente del pedido (nombre, teléfono, dirección), todo opcional.
create function app.arg_customer(p jsonb) returns jsonb
language plpgsql
as $$
declare c jsonb := p -> 'customer';
begin
  if c is null or jsonb_typeof(c) = 'null' then return '{}'; end if;
  perform app.only_keys(c, array['name', 'phone', 'address']);
  return jsonb_strip_nulls(jsonb_build_object(
    'name', app.arg_text(c, 'name', 60, false),
    'phone', app.arg_text(c, 'phone', 30, false),
    'address', app.arg_text(c, 'address', 200, false)));
end $$;

-- ── Funciones expuestas ────────────────────────────────────────────────────────────────────────

-- Pedido nuevo: productos (con descuento por línea), descuento a todo el pedido (se reparte entre
-- las líneas en proporción, al centavo), entregado o apartado, y un pago opcional (todo o anticipo).
create function public.order_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('counter.use');
  customer jsonb;
  delivered boolean;
  items jsonb := p -> 'items';
  item jsonb;
  product app.products;
  order_discount numeric(12, 2);
  any_discount boolean := false;
  t app.tabs;
  gross numeric;
  payment jsonb := case when app.has(p, 'payment') then p -> 'payment' end;
begin
  perform app.only_keys(p, array['customer', 'deliverOn', 'note', 'items', 'discount', 'delivered', 'payment']);
  customer := app.arg_customer(p);
  delivered := app.arg_bool(p, 'delivered');
  order_discount := coalesce(app.arg_money(p, 'discount', false), 0);
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 50 then
    perform app.invalid('items');
  end if;

  insert into app.tabs (business_id, kind, label, customer_phone, customer_address, deliver_on, note,
                        opened_by, opened_at, occurred_at)
  values (c.business_id, 'order', customer ->> 'name', customer ->> 'phone', customer ->> 'address',
          app.arg_date(p, 'deliverOn', false), app.arg_text(p, 'note', 300, false), c.staff_id, now(), now())
  returning * into t;

  for item in select * from jsonb_array_elements(items) loop
    perform app.only_keys(item, array['productId', 'quantity', 'discount']);
    select * into product from app.products pr
    where pr.business_id = c.business_id and pr.id = app.arg_uuid(item, 'productId');
    if product.id is null or not product.active or product.is_combo then
      perform app.fail(422, 'invalid_reference');
    end if;
    if coalesce(app.arg_money(item, 'discount', false), 0) > 0 then any_discount := true; end if;
    insert into app.order_items (business_id, tab_id, product_id, quantity, unit_price, discount, status,
                                 delivered_at, delivered_by, created_by, occurred_at)
    values (c.business_id, t.id, product.id, app.arg_int(item, 'quantity', 1, 99), product.price,
            coalesce(app.arg_money(item, 'discount', false), 0),
            case when delivered then 'delivered' else 'pending' end,
            case when delivered then now() end, case when delivered then c.staff_id end, c.staff_id, now());
  end loop;

  -- Descuento al pedido: reparto proporcional con el resto al centavo para las líneas con mayor resto.
  if order_discount > 0 then
    any_discount := true;
    select sum(oi.unit_price * oi.quantity - oi.discount) into gross from app.order_items oi where oi.tab_id = t.id;
    if order_discount > gross then perform app.invalid('discount'); end if;
    with lines as (
      select oi.id, oi.unit_price * oi.quantity - oi.discount as net, oi.created_at from app.order_items oi where oi.tab_id = t.id
    ),
    shares as (
      select id, net, created_at, floor(order_discount * 100 * net / gross) as cents,
             (order_discount * 100 * net / gross) - floor(order_discount * 100 * net / gross) as remainder
      from lines
    ),
    ranked as (
      select id, cents, row_number() over (order by remainder desc, created_at, id) as rn from shares
    ),
    missing as (select (order_discount * 100 - sum(cents))::integer as n from shares)
    update app.order_items oi set discount = oi.discount + (r.cents + case when r.rn <= m.n then 1 else 0 end) / 100
    from ranked r, missing m where oi.id = r.id;
  end if;
  if any_discount then
    if not app.can(c, 'counter.discount') then perform app.fail(403, 'forbidden'); end if;
    perform app.audit(c, 'order.discount', 'tab', t.id, null,
      jsonb_build_object('discount', (select sum(oi.discount)::text from app.order_items oi where oi.tab_id = t.id)));
  end if;

  if payment is not null then
    perform app.only_keys(payment, array['amount', 'method']);
    perform app.record_order_payment(c, t, app.arg_money(payment, 'amount', true, true),
                                     app.arg_enum(payment, 'method', array['cash', 'transfer', 'card']));
  end if;
  perform app.close_order_if_done(t);
  perform app.signal(c.business_id, '{tabs,catalog}');
  select * into t from app.tabs where id = t.id;
  return app.order_detail(t);
end $$;

-- Pedidos por pestaña: apartados (por entregar), por cobrar, listos y cancelados (los últimos 100).
create function public.orders_list(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('counter.use');
  wanted text;
begin
  perform app.only_keys(p, array['state']);
  wanted := app.arg_enum(p, 'state', array['reserved', 'unpaid', 'done', 'cancelled']);
  return coalesce((
    select jsonb_agg(v order by coalesce((v ->> 'deliverOn'), '9999-12-31'), v ->> 'createdAt' desc)
    from (
      select app.order_view(t) as v
      from app.tabs t
      where t.business_id = c.business_id and t.kind = 'order'
        and (case when wanted in ('reserved', 'unpaid') then t.status = 'open'
                  when wanted = 'done' then t.status = 'closed'
                  else t.status = 'cancelled' end)
      order by t.created_at desc
      limit 100
    ) x
    where v ->> 'state' = wanted
  ), '[]');
end $$;

create function public.order_get(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('counter.use');
  t app.tabs;
begin
  perform app.only_keys(p, array['id']);
  select * into t from app.tabs x where x.business_id = c.business_id and x.id = app.arg_uuid(p, 'id') and x.kind = 'order';
  if t.id is null then perform app.fail(404, 'not_found'); end if;
  return app.order_detail(t);
end $$;

create function public.order_pay(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('counter.use');
  t app.tabs;
begin
  perform app.only_keys(p, array['id', 'amount', 'method']);
  t := app.lock_order(c.business_id, app.arg_uuid(p, 'id'));
  perform app.record_order_payment(c, t, app.arg_money(p, 'amount', true, true),
                                   app.arg_enum(p, 'method', array['cash', 'transfer', 'card']));
  perform app.close_order_if_done(t);
  perform app.signal(c.business_id, '{tabs}');
  select * into t from app.tabs where id = t.id;
  return app.order_detail(t);
end $$;

create function public.order_deliver(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('counter.use');
  t app.tabs;
begin
  perform app.only_keys(p, array['id']);
  t := app.lock_order(c.business_id, app.arg_uuid(p, 'id'));
  update app.order_items set status = 'delivered', delivered_at = now(), delivered_by = c.staff_id
  where business_id = c.business_id and tab_id = t.id and status = 'pending';
  perform app.close_order_if_done(t);
  perform app.signal(c.business_id, '{tabs}');
  select * into t from app.tabs where id = t.id;
  return app.order_detail(t);
end $$;

-- Datos de la clienta, fecha de entrega y nota: se corrigen sin tocar productos ni pagos.
create function public.order_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('counter.use');
  t app.tabs;
  customer jsonb;
begin
  perform app.only_keys(p, array['id', 'customer', 'deliverOn', 'note']);
  t := app.lock_order(c.business_id, app.arg_uuid(p, 'id'));
  customer := case when p ? 'customer' then app.arg_customer(p) end;
  update app.tabs set
    label = case when customer is null then label else customer ->> 'name' end,
    customer_phone = case when customer is null then customer_phone else customer ->> 'phone' end,
    customer_address = case when customer is null then customer_address else customer ->> 'address' end,
    deliver_on = case when p ? 'deliverOn' then app.arg_date(p, 'deliverOn', false) else deliver_on end,
    note = case when p ? 'note' then app.arg_text(p, 'note', 300, false) else note end
  where id = t.id returning * into t;
  perform app.signal(c.business_id, '{tabs}');
  return app.order_detail(t);
end $$;

-- Cancelar: los productos vuelven a existencias (anulados) y lo cobrado se marca devuelto
-- (no cuenta como ingreso). Un pedido ya listo no se cancela.
create function public.order_cancel(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('counter.use');
  t app.tabs;
  reason text;
begin
  perform app.only_keys(p, array['id', 'reason']);
  reason := app.arg_text(p, 'reason', 200);
  t := app.lock_order(c.business_id, app.arg_uuid(p, 'id'));
  update app.order_items set status = 'voided', void_reason = reason, voided_by = c.staff_id, voided_at = now()
  where business_id = c.business_id and tab_id = t.id and status <> 'voided';
  update app.payments set status = 'rejected', rejected_by = c.staff_id, rejected_at = now(),
                          reject_reason = 'Devuelto al cancelar: ' || reason
  where business_id = c.business_id and tab_id = t.id and status <> 'rejected';
  update app.tabs set status = 'cancelled', closed_at = now(), cancelled_by = c.staff_id, cancel_reason = reason
  where id = t.id returning * into t;
  perform app.audit(c, 'order.cancelled', 'tab', t.id, null, jsonb_build_object('reason', reason));
  perform app.signal(c.business_id, '{tabs,catalog}');
  return app.order_detail(t);
end $$;

-- ── Reportes: una tienda cuenta los pagos por fecha (no hay jornadas) y los descuentos restan ───

create or replace function public.report_monthly(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.reports.read');
  first_day date;
  range_from timestamptz;
  range_to timestamptz;
  by_date boolean;
begin
  perform app.only_keys(p, array['month']);
  first_day := app.arg_month(p);
  range_from := app.day_start(first_day, c.timezone);
  range_to := app.day_start((first_day + interval '1 month')::date, c.timezone);
  by_date := app.module_active(c.business_id, 'counter');
  return (
    with shifts as (
      select cc.opened_at as from_at, cc.closed_at as to_at from app.cash_closures cc
      where cc.business_id = c.business_id and cc.opened_at >= range_from and cc.opened_at < range_to
    ),
    pays as (
      select pa.* from app.payments pa
      where pa.business_id = c.business_id
        and (case when by_date then pa.occurred_at >= range_from and pa.occurred_at < range_to
                  else exists (select 1 from shifts s
                               where pa.occurred_at >= s.from_at and (s.to_at is null or pa.occurred_at < s.to_at)) end)
    ),
    tab_ids as (select distinct tab_id from pays),
    lines as (
      select oi.tab_id, app.category_name(pr.business_id, pr.category_id) as category, pr.area_id,
             coalesce(a.name, case when pr.is_combo then 'Combos' else 'Sin área' end) as area_name,
             sum(oi.unit_price * oi.quantity - oi.discount) as amount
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
             coalesce(sum(oi.unit_price * oi.quantity - oi.discount), 0) as total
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

-- ── Alta: categorías de gasto propias (una tienda no tiene "Insumos de cocina") ─────────────────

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
  expense_categories text[] := coalesce(
    (select array_agg(value) from jsonb_array_elements_text(coalesce(p -> 'expenseCategories', '[]'))),
    array['Insumos de cocina', 'Bebidas', 'Limpieza y consumibles', 'Servicios', 'Sueldos', 'Mantenimiento', 'Equipo']);
begin
  perform app.only_keys(p, array['name', 'slug', 'ownerName', 'modules', 'categories', 'expenseCategories',
                                 'timezone', 'currency', 'theme', 'settings']);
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
  select business, trim(x) from unnest(expense_categories) x;

  insert into app.staff (business_id, name, role)
  values (business, coalesce(app.arg_text(p, 'ownerName', 80, false), 'Dueño'), 'owner')
  returning id into owner;
  select * into invitation from app.issue_invitation(business, owner, owner);

  return jsonb_build_object(
    'businessId', business, 'ownerStaffId', owner,
    'code', invitation.code, 'expiresAt', app.iso(invitation.expires_at));
end $$;

-- Las cuentas del restaurante no incluyen pedidos de tienda.
create or replace function public.tabs_list(p jsonb default '{}') returns jsonb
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
    where t.business_id = c.business_id and t.kind = 'tab'
      and (case when closure is null then t.status = 'open' else t.cash_closure_id = closure end)
  ), '[]');
end $$;

select app.lock_down_functions();
