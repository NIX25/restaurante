-- Si la jornada está abierta, para quien ve mesas o cuentas (el mesero no tiene `core.cash.manage`).
-- Así la pantalla de Mesas avisa antes de intentar ocupar una mesa.

create function public.shift_status(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c app.context := app.require_any('{core.tabs.read,orders.tables.read}');
begin
  perform app.only_keys(p, '{}');
  return jsonb_build_object('open', (app.open_closure(c.business_id)).id is not null);
end $$;

select app.lock_down_functions();
