-- Sesión, personal e invitaciones. Reemplaza al SSO: cada persona entra con su cuenta de Supabase
-- Auth y el dueño la liga a su puesto con un código de un solo uso (7 días).

-- ── Códigos de invitación ──────────────────────────────────────────────────────────────────────

-- 10 caracteres de un alfabeto sin 0/O ni 1/I (50 bits): "K7MQ2-XW9PA".
create function app.new_code() returns text
language plpgsql volatile
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
  code text := '';
begin
  for i in 0..9 loop
    code := code || substr(alphabet, get_byte(bytes, i) % 32 + 1, 1);
  end loop;
  return substr(code, 1, 5) || '-' || substr(code, 6, 5);
end $$;

create function app.code_hash(code text) returns text
language sql immutable
as $$
  select encode(sha256(convert_to(upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex')
$$;

-- Anula los códigos abiertos del puesto y emite uno nuevo. Devuelve el código en claro (única vez).
create function app.issue_invitation(business uuid, staff uuid, issued_by uuid, out code text, out expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  update app.staff_invitations i set revoked_at = now()
  where i.business_id = business and i.staff_id = staff
    and i.redeemed_at is null and i.revoked_at is null;
  code := app.new_code();
  expires_at := now() + interval '7 days';
  insert into app.staff_invitations (business_id, staff_id, code_hash, expires_at, created_by)
  values (business, staff, app.code_hash(code), expires_at, issued_by);
end $$;

-- ── Alta de un negocio (solo scripts con la conexión de la base, nunca desde el navegador) ──────

create function app.create_business(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  business uuid;
  owner uuid;
  invitation record;
  modules text[] := coalesce(
    (select array_agg(value) from jsonb_array_elements_text(coalesce(p -> 'modules', '[]'))), '{}');
begin
  perform app.only_keys(p, array['name', 'slug', 'ownerName', 'modules', 'timezone', 'currency', 'theme', 'settings']);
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

  insert into app.areas (business_id, name) values (business, 'Cocina'), (business, 'Barra');
  insert into app.expense_categories (business_id, name)
  select business, c from unnest(array[
    'Insumos de cocina', 'Bebidas', 'Limpieza y consumibles', 'Servicios', 'Sueldos',
    'Mantenimiento', 'Equipo']) c;

  insert into app.staff (business_id, name, role)
  values (business, coalesce(app.arg_text(p, 'ownerName', 80, false), 'Dueño'), 'owner')
  returning id into owner;
  select * into invitation from app.issue_invitation(business, owner, owner);

  return jsonb_build_object(
    'businessId', business, 'ownerStaffId', owner,
    'code', invitation.code, 'expiresAt', app.iso(invitation.expires_at));
end $$;

-- ── Sesión ─────────────────────────────────────────────────────────────────────────────────────

-- Los negocios de quien llama (para elegir uno si trabaja en varios).
create function public.my_businesses(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then perform app.fail(401, 'unauthenticated'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'role', s.role)
                     order by b.name)
    from app.staff s join app.businesses b on b.id = s.business_id
    where s.user_id = auth.uid() and s.active and b.active
  ), '[]');
end $$;

create function app.business_view(business uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'timezone', b.timezone,
                            'currency', b.currency, 'theme', b.theme)
  from app.businesses b where b.id = business
$$;

-- Lo que el front necesita para dibujarse: negocio, persona, módulos activos, permisos y menú.
create function public.session(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.ctx();
  modules text[];
begin
  perform app.only_keys(p, '{}');
  select coalesce(array_agg(m.module_id order by m.module_id), '{}') into modules
  from app.business_modules m where m.business_id = c.business_id and m.active;
  return jsonb_build_object(
    'business', app.business_view(c.business_id),
    'staff', (select jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role)
              from app.staff s where s.id = c.staff_id),
    'modules', to_jsonb(modules),
    'permissions', coalesce((select jsonb_agg(p.permission order by p.permission)
                             from app.permissions p where app.can(c, p.permission)), '[]'),
    'menu', coalesce((select jsonb_agg(jsonb_build_object('moduleId', e.module_id, 'label', e.label, 'path', e.path)
                                       order by e.sort)
                      from app.menu_entries e
                      where e.module_id = any (modules) and app.can(c, e.permission)), '[]'),
    'settings', (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(c.settings) as s(k, v)
                 where k = 'core' or k = any (modules)),
    'graceDays', null
  );
end $$;

-- Liga la cuenta de quien llama al puesto del código. Un código mal escrito no dice por qué falla.
create function public.redeem_invitation(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  invitation app.staff_invitations;
  target app.staff;
begin
  if uid is null then perform app.fail(401, 'unauthenticated'); end if;
  perform app.only_keys(p, array['code']);
  select * into invitation from app.staff_invitations i
  where i.code_hash = app.code_hash(app.arg_text(p, 'code', 20))
    and i.redeemed_at is null and i.revoked_at is null and i.expires_at > now()
  for update;
  if invitation.id is null then perform app.fail(422, 'invalid_code'); end if;
  select * into target from app.staff s where s.id = invitation.staff_id for update;
  if not target.active then perform app.fail(422, 'invalid_code'); end if;
  if exists (select 1 from app.staff s
             where s.business_id = target.business_id and s.user_id = uid and s.id <> target.id) then
    perform app.fail(409, 'already_staff');
  end if;
  update app.staff set user_id = uid where id = target.id;
  update app.staff_invitations set redeemed_at = now() where id = invitation.id;
  insert into app.audit_log (business_id, staff_id, action, entity, entity_id, before, after)
  values (target.business_id, target.id, 'staff.linked', 'staff', target.id,
          jsonb_build_object('linked', target.user_id is not null), jsonb_build_object('linked', true));
  return app.business_view(target.business_id);
end $$;

-- ── Personal (dueño) ───────────────────────────────────────────────────────────────────────────

create function app.staff_view(s app.staff) returns jsonb
language sql stable
as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role, 'active', s.active,
                            'linked', s.user_id is not null)
$$;

create function public.staff_list(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require('core.staff.manage');
begin
  perform app.only_keys(p, '{}');
  return coalesce((select jsonb_agg(app.staff_view(s) order by s.created_at)
                   from app.staff s where s.business_id = c.business_id), '[]');
end $$;

create function public.staff_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.staff.manage');
  created app.staff;
  invitation record;
begin
  perform app.only_keys(p, array['name', 'role']);
  insert into app.staff (business_id, name, role)
  values (c.business_id, app.arg_text(p, 'name', 80),
          app.arg_enum(p, 'role', array['owner', 'cashier', 'waiter', 'kitchen', 'bar']))
  returning * into created;
  select * into invitation from app.issue_invitation(c.business_id, created.id, c.staff_id);
  insert into app.audit_log (business_id, staff_id, action, entity, entity_id, before, after)
  values (c.business_id, c.staff_id, 'staff.created', 'staff', created.id, null,
          jsonb_build_object('name', created.name, 'role', created.role));
  return jsonb_build_object('staff', app.staff_view(created), 'code', invitation.code,
                            'expiresAt', app.iso(invitation.expires_at));
end $$;

-- Cambiar nombre, rol o activo. El negocio nunca se queda sin un dueño activo.
create function public.staff_update(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.staff.manage');
  current_row app.staff;
  updated app.staff;
begin
  perform app.only_keys(p, array['id', 'name', 'role', 'active']);
  select * into current_row from app.staff s
  where s.id = app.arg_uuid(p, 'id') and s.business_id = c.business_id for update;
  if current_row.id is null then perform app.fail(404, 'not_found'); end if;
  update app.staff set
    name = coalesce(app.arg_text(p, 'name', 80, false), name),
    role = coalesce(app.arg_enum(p, 'role', array['owner', 'cashier', 'waiter', 'kitchen', 'bar'], false), role),
    active = coalesce(app.arg_bool(p, 'active', false), active)
  where id = current_row.id
  returning * into updated;
  if not exists (select 1 from app.staff s
                 where s.business_id = c.business_id and s.role = 'owner' and s.active) then
    perform app.fail(409, 'last_owner');
  end if;
  insert into app.audit_log (business_id, staff_id, action, entity, entity_id, before, after)
  values (c.business_id, c.staff_id, 'staff.updated', 'staff', updated.id,
          jsonb_build_object('name', current_row.name, 'role', current_row.role, 'active', current_row.active),
          jsonb_build_object('name', updated.name, 'role', updated.role, 'active', updated.active));
  return app.staff_view(updated);
end $$;

-- Código nuevo para un puesto: para quien aún no entra o cambió de cuenta (el canje la reemplaza).
create function public.staff_renew_code(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.staff.manage');
  target app.staff;
  invitation record;
begin
  perform app.only_keys(p, array['id']);
  select * into target from app.staff s
  where s.id = app.arg_uuid(p, 'id') and s.business_id = c.business_id;
  if target.id is null then perform app.fail(404, 'not_found'); end if;
  if not target.active then perform app.fail(409, 'staff_inactive'); end if;
  select * into invitation from app.issue_invitation(c.business_id, target.id, c.staff_id);
  return jsonb_build_object('code', invitation.code, 'expiresAt', app.iso(invitation.expires_at));
end $$;

-- ── Auditoría (dueño) ──────────────────────────────────────────────────────────────────────────

create function app.audit(c app.context, action text, entity text, entity_id uuid, before jsonb, after jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into app.audit_log (business_id, staff_id, action, entity, entity_id, before, after)
  values (c.business_id, c.staff_id, action, entity, entity_id, before, after)
$$;

create function public.audit_log(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c app.context := app.require('core.audit.read');
  r record;
  entity_filter text;
begin
  perform app.only_keys(p, array['from', 'to', 'entity']);
  r := app.arg_range(p);
  entity_filter := app.arg_text(p, 'entity', 60, false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'staffId', a.staff_id, 'action', a.action, 'entity', a.entity,
      'entityId', a.entity_id, 'before', a.before, 'after', a.after, 'createdAt', app.iso(a.created_at))
      order by a.created_at desc)
    from app.audit_log a
    where a.business_id = c.business_id
      and a.created_at >= app.day_start(r.from_day, c.timezone)
      and a.created_at < app.day_start(r.to_day + 1, c.timezone)
      and (entity_filter is null or a.entity = entity_filter)
  ), '[]');
end $$;

select app.lock_down_functions();
