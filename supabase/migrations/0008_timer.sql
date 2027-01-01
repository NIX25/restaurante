-- Módulo Tiempo (timer): recursos cobrados por bloques, como el billar.

-- ── Cargos en la cuenta: los bloques ya usados (los de combo van en cero) ──────────────────────

create function app.duration_text(minutes integer) returns text
language sql immutable
as $$
  select case
    when minutes < 60 then minutes || ' min'
    when minutes % 60 = 0 then (minutes / 60) || ' h'
    else (minutes / 60) || ' h ' || (minutes % 60) || ' min'
  end
$$;

create or replace view app.charge_lines as
select tb.business_id, tb.tab_id, 'timer'::text as source, 'billiards'::text as category,
       r.name || ': ' || app.duration_text(tb.minutes) || case when tb.from_combo then ' (combo)' else '' end as description,
       tb.amount, tb.started_at as occurred_at
from app.time_blocks tb
join app.time_sessions s on s.business_id = tb.business_id and s.id = tb.session_id
join app.timed_resources r on r.business_id = s.business_id and r.id = s.resource_id
where tb.started_at is not null;

-- ── Un combo con billar deja su tiempo como crédito en la cuenta ───────────────────────────────

create function app.timer_on_item_created() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare rule_minutes integer;
begin
  if not app.module_active(new.business_id, 'timer') then return null; end if;
  select r.minutes into rule_minutes from app.timer_combo_rules r
  where r.business_id = new.business_id and r.combo_id = new.product_id;
  if rule_minutes is null then return null; end if;
  -- Por unidad: al usarlo se multiplica por la cantidad vigente del pedido.
  insert into app.time_blocks (business_id, tab_id, order_item_id, minutes, amount, from_combo, created_by)
  values (new.business_id, new.tab_id, new.id, rule_minutes, 0, true, new.created_by);
  return null;
end $$;

create trigger order_items_timer_credit after insert on app.order_items
  for each row execute function app.timer_on_item_created();

-- ── Vistas ─────────────────────────────────────────────────────────────────────────────────────

create function app.block_view(tb app.time_blocks, minutes integer default null) returns jsonb
language sql stable
as $$
  select jsonb_build_object('id', tb.id, 'minutes', coalesce(minutes, tb.minutes), 'amount', tb.amount::text,
                            'fromCombo', tb.from_combo, 'startedAt', app.iso(tb.started_at))
$$;

-- Fin del tiempo pedido: el bloque activado que termina más tarde (null = sin bloques).
create function app.session_ends_at(business uuid, session uuid) returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select max(tb.started_at + make_interval(mins => tb.minutes)) from app.time_blocks tb
  where tb.business_id = business and tb.session_id = session and tb.started_at is not null
$$;

create function app.resource_view(r app.timed_resources) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'name', r.name, 'tableId', r.table_id, 'hourlyRate', r.hourly_rate::text,
    'blockMinutes', to_jsonb(r.block_minutes), 'graceMinutes', r.grace_minutes,
    'session', (
      select jsonb_build_object(
        'id', s.id, 'tabId', s.tab_id, 'startedAt', app.iso(s.started_at),
        'endsAt', app.iso(app.session_ends_at(s.business_id, s.id)),
        'blocks', coalesce((select jsonb_agg(app.block_view(tb) order by tb.started_at)
                            from app.time_blocks tb
                            where tb.business_id = s.business_id and tb.session_id = s.id), '[]'))
      from app.time_sessions s
      where s.business_id = r.business_id and s.resource_id = r.id and s.ended_at is null))
$$;

create function app.resource_row(r app.timed_resources) returns jsonb
language sql stable
as $$
  select jsonb_build_object('id', r.id, 'name', r.name, 'tableId', r.table_id, 'hourlyRate', r.hourly_rate::text,
                            'blockMinutes', to_jsonb(r.block_minutes), 'graceMinutes', r.grace_minutes,
                            'active', r.active)
$$;

-- Créditos de combo vigentes de las cuentas abiertas: minutos por unidad × cantidad actual del
-- pedido; un crédito muere si su pedido se anula.
create function public.timer_board(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('timer.use');
begin
  perform app.only_keys(p, '{}');
  return jsonb_build_object(
    'now', app.iso(now()),
    'resources', coalesce((select jsonb_agg(app.resource_view(r) order by r.name)
                           from app.timed_resources r where r.business_id = c.business_id and r.active), '[]'),
    'credits', coalesce((
      select jsonb_agg(app.block_view(tb, tb.minutes * coalesce(oi.quantity, 1)) || jsonb_build_object('tabId', tb.tab_id)
                       order by tb.created_at)
      from app.time_blocks tb
      join app.tabs t on t.business_id = tb.business_id and t.id = tb.tab_id and t.status = 'open'
      left join app.order_items oi on oi.business_id = tb.business_id and oi.id = tb.order_item_id
      where tb.business_id = c.business_id and tb.session_id is null
        and (oi.id is null or oi.status <> 'voided')), '[]'));
end $$;

-- ── Sesiones y bloques ─────────────────────────────────────────────────────────────────────────

-- Termina una sesión: registra los minutos completos pasados del tiempo pedido; pasada la
-- tolerancia, la marca para que el dueño la revise. Nunca cobra sola.
create function app.end_session(c app.context, s app.time_sessions, grace integer) returns app.time_sessions
language plpgsql security definer set search_path = ''
as $$
declare
  ends timestamptz := app.session_ends_at(c.business_id, s.id);
  extra integer := case when ends is null then 0
                        else greatest(0, floor(extract(epoch from now() - ends) / 60))::integer end;
  ended app.time_sessions;
begin
  update app.time_sessions set ended_at = now(), ended_by = c.staff_id, extra_minutes = extra,
                               needs_review = extra > grace
  where id = s.id returning * into ended;
  return ended;
end $$;

-- Empieza la sesión o agrega un bloque después del actual. Un bloque es uno de los tamaños del
-- recurso, o un crédito de combo de la misma cuenta (gratis). Una sesión abierta por recurso.
create function public.timer_add_block(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('timer.use');
  minutes integer;
  credit_id uuid;
  t app.tabs;
  r app.timed_resources;
  s app.time_sessions;
  credit record;
  start_at timestamptz;
begin
  perform app.only_keys(p, array['resourceId', 'tabId', 'minutes', 'creditId']);
  minutes := app.arg_int(p, 'minutes', 1, 600, false);
  credit_id := app.arg_uuid(p, 'creditId', false);
  if (minutes is null) = (credit_id is null) then perform app.invalid('minutes'); end if;
  select * into t from app.tabs x where x.business_id = c.business_id and x.id = app.arg_uuid(p, 'tabId');
  if t.id is null or t.status <> 'open' then perform app.fail(409, 'tab_closed'); end if;
  -- La cuenta se bloquea primero: si la caja la está cerrando, el bloque no se cuela.
  t := app.lock_open_tab(c.business_id, t.id);
  select * into r from app.timed_resources x
  where x.business_id = c.business_id and x.id = app.arg_uuid(p, 'resourceId') and x.active for update;
  if r.id is null then perform app.fail(404, 'not_found'); end if;
  if r.table_id is not null and t.table_id is distinct from r.table_id then
    perform app.fail(422, 'invalid_reference');
  end if;

  select * into s from app.time_sessions x
  where x.business_id = c.business_id and x.resource_id = r.id and x.ended_at is null;
  if s.id is not null and s.tab_id <> t.id then
    if exists (select 1 from app.tabs x where x.id = s.tab_id and x.status = 'open') then
      perform app.fail(409, 'resource_busy');
    end if;
    -- La cuenta de esa sesión ya se cerró sin terminar el billar: se termina ahora.
    perform app.end_session(c, s, r.grace_minutes);
    s := null;
  end if;
  if s.id is null then
    begin
      insert into app.time_sessions (business_id, resource_id, tab_id, started_at, started_by)
      values (c.business_id, r.id, t.id, now(), c.staff_id) returning * into s;
    exception when unique_violation then
      perform app.fail(409, 'resource_busy');
    end;
  end if;
  -- Los bloques van seguidos: uno nuevo empieza al terminar el anterior, o ahora si ya venció.
  start_at := greatest(coalesce(app.session_ends_at(c.business_id, s.id), now()), now());

  if credit_id is not null then
    select tb.id, tb.minutes * coalesce(oi.quantity, 1) as effective into credit
    from app.time_blocks tb
    left join app.order_items oi on oi.business_id = tb.business_id and oi.id = tb.order_item_id
    where tb.business_id = c.business_id and tb.id = credit_id and tb.tab_id = t.id
      and tb.session_id is null and (oi.id is null or oi.status <> 'voided')
    for update of tb;
    if credit.id is null then perform app.fail(422, 'invalid_reference'); end if;
    update app.time_blocks set session_id = s.id, started_at = start_at, minutes = credit.effective
    where id = credit.id;
  else
    if not minutes = any (r.block_minutes) then perform app.fail(422, 'invalid_block'); end if;
    -- Tarifa por hora × minutos / 60, medio centavo hacia arriba.
    insert into app.time_blocks (business_id, tab_id, session_id, minutes, amount, started_at, created_by)
    values (c.business_id, t.id, s.id, minutes,
            floor((r.hourly_rate * 100 * minutes + 30) / 60) / 100, start_at, c.staff_id);
  end if;
  perform app.signal(c.business_id, '{timer,tabs,tables}');
  return app.resource_view(r);
end $$;

create function public.timer_end(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('timer.use');
  s app.time_sessions;
  grace integer;
begin
  perform app.only_keys(p, array['id']);
  select * into s from app.time_sessions x
  where x.business_id = c.business_id and x.id = app.arg_uuid(p, 'id') and x.ended_at is null for update;
  if s.id is null then perform app.fail(409, 'session_ended'); end if;
  select r.grace_minutes into grace from app.timed_resources r where r.id = s.resource_id;
  s := app.end_session(c, s, coalesce(grace, 0));
  perform app.signal(c.business_id, '{timer,tables}');
  return jsonb_build_object('id', s.id, 'extraMinutes', s.extra_minutes, 'needsReview', s.needs_review);
end $$;

-- ── Recursos (dueño): tarifas, bloques y tolerancia; nada se borra ─────────────────────────────

create function app.arg_blocks(p jsonb, required boolean) returns integer[]
language plpgsql
as $$
declare blocks integer[];
begin
  if not app.has(p, 'blockMinutes') then
    if required then perform app.invalid('blockMinutes'); end if;
    return null;
  end if;
  if jsonb_typeof(p -> 'blockMinutes') <> 'array' or jsonb_array_length(p -> 'blockMinutes') not between 1 and 6 then
    perform app.invalid('blockMinutes');
  end if;
  select array_agg(app.arg_int(jsonb_build_object('v', x), 'v', 5, 600)) into blocks
  from jsonb_array_elements(p -> 'blockMinutes') x;
  return blocks;
end $$;

create function public.timer_resources(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('timer.manage');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(app.resource_row(r) order by r.name)
                   from app.timed_resources r where r.business_id = c.business_id), '[]');
end $$;

create function public.timer_resource_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('timer.manage');
  created app.timed_resources;
begin
  perform app.only_keys(p, array['name', 'tableId', 'hourlyRate', 'blockMinutes', 'graceMinutes']);
  if not (p ? 'tableId') then perform app.invalid('tableId'); end if;
  insert into app.timed_resources (business_id, name, table_id, hourly_rate, block_minutes, grace_minutes)
  values (c.business_id, app.arg_text(p, 'name', 60), app.arg_uuid(p, 'tableId', false),
          app.arg_money(p, 'hourlyRate'), app.arg_blocks(p, true), app.arg_int(p, 'graceMinutes', 0, 120))
  returning * into created;
  perform app.signal(c.business_id, '{timer}');
  return app.resource_row(created);
exception when unique_violation then
  perform app.fail(409, 'name_taken');
  return null;
end $$;

-- Las tarifas son dinero: el cambio queda en la auditoría con el antes y el después.
create function public.timer_resource_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('timer.manage');
  before_row app.timed_resources;
  updated app.timed_resources;
begin
  perform app.only_keys(p, array['id', 'name', 'tableId', 'hourlyRate', 'blockMinutes', 'graceMinutes', 'active']);
  if (select count(*) from jsonb_object_keys(p) k where k <> 'id') = 0 then perform app.invalid(''); end if;
  select * into before_row from app.timed_resources r
  where r.business_id = c.business_id and r.id = app.arg_uuid(p, 'id') for update;
  if before_row.id is null then perform app.fail(404, 'not_found'); end if;
  begin
    update app.timed_resources set
      name = coalesce(app.arg_text(p, 'name', 60, false), name),
      table_id = case when p ? 'tableId' then app.arg_uuid(p, 'tableId', false) else table_id end,
      hourly_rate = coalesce(app.arg_money(p, 'hourlyRate', false), hourly_rate),
      block_minutes = coalesce(app.arg_blocks(p, false), block_minutes),
      grace_minutes = coalesce(app.arg_int(p, 'graceMinutes', 0, 120, false), grace_minutes),
      active = coalesce(app.arg_bool(p, 'active', false), active)
    where id = before_row.id returning * into updated;
  exception when unique_violation then
    perform app.fail(409, 'name_taken');
  end;
  perform app.audit(c, 'timer_resource.updated', 'timed_resource', updated.id,
                    app.resource_row(before_row) - 'id' - 'tableId', app.resource_row(updated) - 'id' - 'tableId');
  perform app.signal(c.business_id, '{timer}');
  return app.resource_row(updated);
end $$;

-- ── Revisión del tiempo extra (dueño): revisar = visto; nunca cobra ────────────────────────────

create function public.timer_review_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('timer.review');
begin
  perform app.only_keys(p, '{}');
  return coalesce((
    select jsonb_agg(jsonb_build_object('sessionId', s.id, 'resourceName', r.name, 'tabId', s.tab_id,
                                        'startedAt', app.iso(s.started_at), 'endedAt', app.iso(coalesce(s.ended_at, s.started_at)),
                                        'extraMinutes', coalesce(s.extra_minutes, 0))
                     order by s.ended_at)
    from app.time_sessions s join app.timed_resources r on r.business_id = s.business_id and r.id = s.resource_id
    where s.business_id = c.business_id and s.needs_review and s.reviewed_at is null), '[]');
end $$;

create function public.timer_review(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('timer.review');
  s app.time_sessions;
begin
  perform app.only_keys(p, array['id']);
  update app.time_sessions set reviewed_by = c.staff_id, reviewed_at = now()
  where business_id = c.business_id and id = app.arg_uuid(p, 'id') and needs_review and reviewed_at is null
  returning * into s;
  if s.id is null then perform app.fail(409, 'nothing_to_review'); end if;
  return jsonb_build_object('sessionId', s.id, 'reviewedAt', app.iso(s.reviewed_at));
end $$;

select app.lock_down_functions();
