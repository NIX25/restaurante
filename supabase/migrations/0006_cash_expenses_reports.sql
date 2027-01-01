-- Jornada (apertura y cierre de caja), gastos y reportes del dueño.

-- ── Jornada ────────────────────────────────────────────────────────────────────────────────────

-- Efectivo que entra y sale de la caja en la jornada: pagos en efectivo confirmados por su hora
-- real (monto + recargo) y gastos activos pagados de la caja.
create function app.closure_view(cc app.cash_closures) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with figures as (
    select
      coalesce((select sum(pa.amount + pa.surcharge) from app.payments pa
                where pa.business_id = cc.business_id and pa.method = 'cash' and pa.status = 'confirmed'
                  and pa.occurred_at >= cc.opened_at and (cc.closed_at is null or pa.occurred_at < cc.closed_at)), 0) as cash,
      coalesce((select sum(e.amount) from app.expenses e
                where e.business_id = cc.business_id and e.cash_closure_id = cc.id
                  and e.paid_from_drawer and e.active), 0) as drawer
  )
  select jsonb_build_object(
    'id', cc.id, 'status', case when cc.closed_at is null then 'open' else 'closed' end,
    'openedAt', app.iso(cc.opened_at), 'openedBy', cc.opened_by,
    'closedAt', app.iso(cc.closed_at), 'closedBy', cc.closed_by,
    'openingCash', cc.opening_cash::text, 'cashPayments', app.money(f.cash),
    'drawerExpenses', app.money(f.drawer),
    -- Una jornada cerrada conserva el esperado con que se cerró; una abierta se calcula en vivo.
    'expectedCash', coalesce(cc.expected_cash::text, app.money(cc.opening_cash + f.cash - f.drawer)),
    'countedCash', cc.counted_cash::text, 'difference', cc.difference::text, 'note', cc.note)
  from figures f
$$;

create function public.cash_current(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.cash.manage');
  cc app.cash_closures;
begin
  perform app.only_keys(p, '{}');
  cc := app.open_closure(c.business_id);
  return case when cc.id is null then 'null'::jsonb else app.closure_view(cc) end;
end $$;

create function public.cash_closures_list(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.reports.read');
  r record;
begin
  perform app.only_keys(p, array['from', 'to']);
  r := app.arg_range(p);
  return coalesce((select jsonb_agg(app.closure_view(cc) order by cc.opened_at)
                   from app.cash_closures cc
                   where cc.business_id = c.business_id
                     and cc.opened_at >= app.day_start(r.from_day, c.timezone)
                     and cc.opened_at < app.day_start(r.to_day + 1, c.timezone)), '[]');
end $$;

-- Una sola jornada abierta; una apertura con hora anterior no puede pisar la jornada anterior.
create function public.cash_open(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.cash.manage');
  opened timestamptz;
  created app.cash_closures;
begin
  perform app.only_keys(p, array['openingCash', 'openedAt']);
  opened := app.occurred_at(jsonb_strip_nulls(jsonb_build_object('occurredAt', p -> 'openedAt')));
  if (app.open_closure(c.business_id)).id is not null then perform app.fail(409, 'cash_closure_already_open'); end if;
  if opened < (select max(cc.closed_at) from app.cash_closures cc where cc.business_id = c.business_id) then
    perform app.fail(422, 'invalid_reference');
  end if;
  begin
    insert into app.cash_closures (business_id, opened_at, opened_by, opening_cash)
    values (c.business_id, opened, c.staff_id, app.arg_money(p, 'openingCash'))
    returning * into created;
  exception when unique_violation then
    perform app.fail(409, 'cash_closure_already_open');
  end;
  perform app.signal(c.business_id, '{cash,tabs}');
  return app.closure_view(created);
end $$;

-- Las cuentas abiertas no se tocan: pasan a la jornada siguiente. El esperado se calcula con la
-- fila bloqueada, así ningún pago se cuela sin verse.
create function public.cash_close(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.cash.manage');
  cc app.cash_closures;
  view_before jsonb;
  expected numeric(12, 2);
  counted numeric(12, 2);
  v_note text;
begin
  perform app.only_keys(p, array['id', 'countedCash', 'note']);
  counted := app.arg_money(p, 'countedCash');
  v_note := app.arg_text(p, 'note', 500, false);
  select * into cc from app.cash_closures x
  where x.business_id = c.business_id and x.id = app.arg_uuid(p, 'id') for update;
  if cc.id is null then perform app.fail(404, 'not_found'); end if;
  if cc.closed_at is not null then perform app.fail(409, 'cash_closure_closed'); end if;
  -- Cobros de meseros sin recibir: el conteo no cuadraría.
  if exists (select 1 from app.payments pa where pa.business_id = c.business_id
             and pa.status = 'pending' and pa.method in ('cash', 'card')) then
    perform app.fail(409, 'pending_collections');
  end if;
  cc.closed_at := now();
  view_before := app.closure_view(cc);
  expected := (view_before ->> 'expectedCash')::numeric;
  if counted <> expected and v_note is null then perform app.fail(422, 'note_required'); end if;
  update app.cash_closures set closed_at = cc.closed_at, closed_by = c.staff_id, expected_cash = expected,
         counted_cash = counted, difference = counted - expected, note = v_note
  where id = cc.id returning * into cc;
  perform app.audit(c, 'cash_closure.closed', 'cash_closure', cc.id,
    jsonb_build_object('status', 'open', 'openingCash', cc.opening_cash::text),
    jsonb_build_object('status', 'closed', 'expectedCash', cc.expected_cash::text,
                       'countedCash', cc.counted_cash::text, 'difference', cc.difference::text, 'note', cc.note));
  perform app.signal(c.business_id, '{cash,tabs}');
  return app.closure_view(cc) || jsonb_build_object(
    'carriedOverTabs', (select count(*) from app.tabs t where t.business_id = c.business_id and t.status = 'open'));
end $$;

-- ── Gastos ─────────────────────────────────────────────────────────────────────────────────────

create function app.category_view(ec app.expense_categories) returns jsonb
language sql stable
as $$ select jsonb_build_object('id', ec.id, 'name', ec.name, 'active', ec.active) $$;

create function app.expense_view(e app.expenses) returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'id', e.id, 'date', e.date::text, 'categoryId', e.category_id, 'description', e.description,
    'amount', e.amount::text, 'supplier', e.supplier, 'paidFromDrawer', e.paid_from_drawer,
    'cashClosureId', e.cash_closure_id, 'createdBy', e.created_by, 'createdAt', app.iso(e.created_at),
    'active', e.active)
$$;

create function app.expense_snapshot(e app.expenses) returns jsonb
language sql stable
as $$
  select jsonb_build_object('date', e.date::text, 'categoryId', e.category_id, 'description', e.description,
                            'amount', e.amount::text, 'supplier', e.supplier, 'active', e.active)
$$;

create function public.expense_categories_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require_any('{core.expenses.manage,core.expenses.drawer}');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(app.category_view(ec) order by ec.name)
                   from app.expense_categories ec where ec.business_id = c.business_id), '[]');
end $$;

create function public.expense_category_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.expenses.manage');
  created app.expense_categories;
begin
  perform app.only_keys(p, array['name']);
  insert into app.expense_categories (business_id, name) values (c.business_id, app.arg_text(p, 'name', 60))
  returning * into created;
  return app.category_view(created);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

create function public.expense_category_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.expenses.manage');
  updated app.expense_categories;
begin
  perform app.only_keys(p, array['id', 'name', 'active']);
  if not (app.has(p, 'name') or app.has(p, 'active')) then perform app.invalid(''); end if;
  update app.expense_categories set
    name = coalesce(app.arg_text(p, 'name', 60, false), name),
    active = coalesce(app.arg_bool(p, 'active', false), active)
  where business_id = c.business_id and id = app.arg_uuid(p, 'id')
  returning * into updated;
  if updated.id is null then perform app.fail(404, 'not_found'); end if;
  return app.category_view(updated);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

-- Registra un gasto (también lo usa Existencias al comprar). Pertenece a la jornada abierta al
-- anotarse; uno pagado de la caja la necesita. La caja solo anota gastos de caja con fecha de hoy.
create function app.record_expense(c app.context, p jsonb) returns app.expenses
language plpgsql security definer set search_path = ''
as $$
declare
  drawer boolean := app.arg_bool(p, 'paidFromDrawer');
  expense_date date := app.arg_date(p, 'date');
  category uuid := app.arg_uuid(p, 'categoryId');
  closure app.cash_closures;
  created app.expenses;
begin
  if not app.can(c, 'core.expenses.manage') then
    if not app.can(c, 'core.expenses.drawer') or not drawer then perform app.fail(403, 'forbidden'); end if;
    expense_date := app.local_date(now(), c.timezone);
  end if;
  if not exists (select 1 from app.expense_categories ec
                 where ec.business_id = c.business_id and ec.id = category and ec.active) then
    perform app.fail(422, 'invalid_reference');
  end if;
  closure := app.open_closure(c.business_id, true);
  if drawer and closure.id is null then perform app.fail(409, 'no_open_cash_closure'); end if;
  insert into app.expenses (business_id, date, category_id, description, amount, supplier,
                            paid_from_drawer, cash_closure_id, created_by)
  values (c.business_id, expense_date, category, app.arg_text(p, 'description', 200),
          app.arg_money(p, 'amount', true, true), app.arg_text(p, 'supplier', 80, false),
          drawer, closure.id, c.staff_id)
  returning * into created;
  perform app.audit(c, 'expense.created', 'expense', created.id, null,
                    app.expense_snapshot(created) || jsonb_build_object('paidFromDrawer', created.paid_from_drawer));
  perform app.signal(c.business_id, '{cash}');
  return created;
end $$;

create function public.expense_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c app.context := app.require_any('{core.expenses.manage,core.expenses.drawer}');
begin
  perform app.only_keys(p, array['date', 'categoryId', 'description', 'amount', 'supplier', 'paidFromDrawer']);
  return app.expense_view(app.record_expense(c, p));
end $$;

create function public.expenses_list(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require_any('{core.expenses.manage,core.expenses.drawer}');
  r record;
  category uuid;
  closure uuid;
  owner boolean := app.can(c, 'core.expenses.manage');
begin
  perform app.only_keys(p, array['from', 'to', 'categoryId', 'cashClosureId']);
  r := app.arg_range(p);
  category := app.arg_uuid(p, 'categoryId', false);
  closure := app.arg_uuid(p, 'cashClosureId', false);
  -- La caja solo ve los gastos de caja de la jornada abierta, no los de días pasados ni los sueldos.
  if not owner and (closure is null or closure is distinct from (app.open_closure(c.business_id)).id) then
    perform app.fail(403, 'forbidden');
  end if;
  return coalesce((
    select jsonb_agg(app.expense_view(e) order by e.date desc, e.created_at desc)
    from app.expenses e
    where e.business_id = c.business_id and e.date between r.from_day and r.to_day
      and (category is null or e.category_id = category)
      and (closure is null or e.cash_closure_id = closure)
      and (owner or e.paid_from_drawer)
  ), '[]');
end $$;

-- Un gasto de caja de una jornada cerrada está congelado: ya entró en un conteo.
create function app.assert_expense_not_frozen(e app.expenses) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if e.paid_from_drawer and e.cash_closure_id is not null and exists (
       select 1 from app.cash_closures cc where cc.id = e.cash_closure_id and cc.closed_at is not null) then
    perform app.fail(409, 'cash_closure_closed');
  end if;
end $$;

create function public.expense_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.expenses.manage');
  current_row app.expenses;
  updated app.expenses;
  category uuid;
begin
  perform app.only_keys(p, array['id', 'date', 'categoryId', 'description', 'amount', 'supplier', 'active']);
  if (select count(*) from jsonb_object_keys(p) k where k <> 'id') = 0 then perform app.invalid(''); end if;
  select * into current_row from app.expenses e
  where e.business_id = c.business_id and e.id = app.arg_uuid(p, 'id') for update;
  if current_row.id is null then perform app.fail(404, 'not_found'); end if;
  perform app.assert_expense_not_frozen(current_row);
  category := app.arg_uuid(p, 'categoryId', false);
  if category is not null and category <> current_row.category_id and not exists (
       select 1 from app.expense_categories ec where ec.business_id = c.business_id and ec.id = category and ec.active) then
    perform app.fail(422, 'invalid_reference');
  end if;
  update app.expenses set
    date = coalesce(app.arg_date(p, 'date', false), date),
    category_id = coalesce(category, category_id),
    description = coalesce(app.arg_text(p, 'description', 200, false), description),
    amount = coalesce(app.arg_money(p, 'amount', false, true), amount),
    supplier = case when p ? 'supplier' then app.arg_text(p, 'supplier', 80, false) else supplier end,
    active = coalesce(app.arg_bool(p, 'active', false), active)
  where id = current_row.id
  returning * into updated;
  perform app.audit(c, 'expense.updated', 'expense', updated.id,
                    app.expense_snapshot(current_row), app.expense_snapshot(updated));
  perform app.signal(c.business_id, '{cash}');
  return app.expense_view(updated);
end $$;

-- Saca un gasto de todas las sumas dentro de otra operación (anular una compra de existencias).
create function app.deactivate_expense(c app.context, expense uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  current_row app.expenses;
  updated app.expenses;
begin
  select * into current_row from app.expenses e where e.business_id = c.business_id and e.id = expense for update;
  if current_row.id is null then perform app.fail(404, 'not_found'); end if;
  perform app.assert_expense_not_frozen(current_row);
  update app.expenses set active = false where id = current_row.id returning * into updated;
  perform app.audit(c, 'expense.updated', 'expense', updated.id,
                    app.expense_snapshot(current_row), app.expense_snapshot(updated));
end $$;

-- ── Reportes (dueño) ───────────────────────────────────────────────────────────────────────────

-- Datos del resumen mensual. El reparto de lo cobrado entre categorías y áreas lo hace el front
-- (src/domain/summary-builder.ts): es solo lectura y así se reutiliza la lógica ya probada.
-- Jornadas abiertas en el mes (zona del negocio) y gastos con fecha del mes.
create function public.report_monthly(p jsonb) returns jsonb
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
      select oi.tab_id, pr.category, pr.area_id, coalesce(a.name, 'Combos') as area_name,
             sum(oi.unit_price * oi.quantity) as amount
      from app.order_items oi
      join app.products pr on pr.business_id = oi.business_id and pr.id = oi.product_id
      left join app.areas a on a.business_id = pr.business_id and a.id = pr.area_id
      where oi.business_id = c.business_id and oi.tab_id in (select tab_id from tab_ids) and oi.status <> 'voided'
      group by oi.tab_id, pr.category, pr.area_id, a.name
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

-- Lo que más y menos se vende en el mes, por la hora real del pedido; solo pedidos de primer
-- nivel (un combo cuenta como combo). Los activos que no vendieron salen con 0.
create function public.report_products(p jsonb) returns jsonb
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
      select pr.id, pr.name, pr.category, pr.is_combo, pr.active,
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

create function public.report_top_expenses(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.reports.read');
  first_day date;
begin
  perform app.only_keys(p, array['month']);
  first_day := app.arg_month(p);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'date', x.date::text, 'description', x.description,
                                        'category', x.category, 'supplier', x.supplier, 'amount', x.amount::text)
                     order by x.amount desc, x.date desc)
    from (
      select e.id, e.date, e.description, ec.name as category, e.supplier, e.amount
      from app.expenses e join app.expense_categories ec on ec.id = e.category_id
      where e.business_id = c.business_id and e.active
        and e.date >= first_day and e.date < (first_day + interval '1 month')::date
      order by e.amount desc, e.date desc
      limit 10
    ) x
  ), '[]');
end $$;

-- Anulaciones y cortesías por empleado (control principal contra fugas). Solo pedidos de primer
-- nivel; el valor de una cortesía es el precio que tenía antes, guardado en la auditoría.
create function public.report_voids_comps(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.reports.read');
  r record;
  range_from timestamptz;
  range_to timestamptz;
begin
  perform app.only_keys(p, array['from', 'to']);
  r := app.arg_range(p);
  range_from := app.day_start(r.from_day, c.timezone);
  range_to := app.day_start(r.to_day + 1, c.timezone);
  return coalesce((
    with voided as (
      select oi.voided_by, oi.created_by, oi.unit_price * oi.quantity as total
      from app.order_items oi
      where oi.business_id = c.business_id and oi.status = 'voided' and oi.parent_item_id is null
        and oi.voided_at >= range_from and oi.voided_at < range_to
    ),
    comped as (
      select oi.comp_by, oi.created_by, (a.before ->> 'unitPrice')::numeric * oi.quantity as total
      from app.audit_log a
      join app.order_items oi on oi.business_id = a.business_id and oi.id = a.entity_id
      where a.business_id = c.business_id and a.action = 'item.comped' and oi.comp_by is not null
        and a.created_at >= range_from and a.created_at < range_to
    ),
    people as (
      select voided_by as id from voided union select created_by from voided
      union select comp_by from comped union select created_by from comped
    )
    select jsonb_agg(jsonb_build_object(
      'staffId', s.id, 'name', s.name,
      'ordered', jsonb_build_object(
        'voided', (select count(*) from voided v where v.created_by = s.id),
        'comped', (select count(*) from comped m where m.created_by = s.id)),
      'voids', jsonb_build_object(
        'count', (select count(*) from voided v where v.voided_by = s.id),
        'amount', app.money(coalesce((select sum(v.total) from voided v where v.voided_by = s.id), 0))),
      'comps', jsonb_build_object(
        'count', (select count(*) from comped m where m.comp_by = s.id),
        'amount', app.money(coalesce((select sum(m.total) from comped m where m.comp_by = s.id), 0))))
      order by s.name)
    from app.staff s
    where s.business_id = c.business_id and s.id in (select id from people where id is not null)
  ), '[]');
end $$;

select app.lock_down_functions();
