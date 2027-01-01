-- Tablas del núcleo y de los módulos. Mismo modelo que la plataforma (docs/migracion.md), con
-- `business_id` en cada fila. Las FK son compuestas (business_id, id): la base misma impide que
-- un pedido apunte a la cuenta de otro negocio.

-- ── Catálogo ───────────────────────────────────────────────────────────────────────────────────

create table app.areas (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  name text not null check (length(trim(name)) between 1 and 60),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index areas_name_active_key on app.areas (business_id, name) where active;

create table app.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  name text not null check (length(trim(name)) between 1 and 80),
  price numeric(12, 2) not null check (price >= 0),
  category text not null check (category in ('food', 'drinks')),
  area_id uuid,
  is_combo boolean not null default false,
  track_stock boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, area_id) references app.areas (business_id, id),
  constraint products_area_combo_check
    check ((is_combo and area_id is null) or (not is_combo and area_id is not null))
);
create index products_area_idx on app.products (business_id, area_id);
create index products_business_name_idx on app.products (business_id, name);

create table app.combo_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  combo_id uuid not null,
  product_id uuid not null,
  quantity integer not null default 1 check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (business_id, combo_id, product_id),
  foreign key (business_id, combo_id) references app.products (business_id, id),
  foreign key (business_id, product_id) references app.products (business_id, id),
  check (combo_id <> product_id)
);
create index combo_items_product_idx on app.combo_items (business_id, product_id);

create table app.combo_choices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  combo_id uuid not null,
  label text not null check (length(trim(label)) between 1 and 40),
  quantity integer not null check (quantity between 1 and 20),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, combo_id) references app.products (business_id, id)
);
create index combo_choices_combo_idx on app.combo_choices (business_id, combo_id);

create table app.combo_choice_options (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  choice_id uuid not null,
  product_id uuid not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (business_id, choice_id, product_id),
  foreign key (business_id, choice_id) references app.combo_choices (business_id, id),
  foreign key (business_id, product_id) references app.products (business_id, id)
);
create index combo_choice_options_product_idx on app.combo_choice_options (business_id, product_id);

-- ── Mesas (módulo orders) ──────────────────────────────────────────────────────────────────────

create table app.dining_tables (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  number integer not null check (number > 0),
  label text not null check (length(trim(label)) between 1 and 40),
  zone text not null check (length(trim(zone)) between 1 and 40),
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, label),
  unique (business_id, zone, number)
);

-- ── Jornada, cuentas, pedidos y pagos ──────────────────────────────────────────────────────────

create table app.cash_closures (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  opened_at timestamptz not null,
  closed_at timestamptz,
  opened_by uuid not null,
  closed_by uuid,
  opening_cash numeric(12, 2) not null check (opening_cash >= 0),
  expected_cash numeric(12, 2),
  counted_cash numeric(12, 2),
  difference numeric(12, 2),
  note text,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, opened_by) references app.staff (business_id, id),
  foreign key (business_id, closed_by) references app.staff (business_id, id),
  constraint cash_closures_closed_check check (
    (closed_at is null and closed_by is null and counted_cash is null)
    or (closed_at is not null and closed_by is not null and counted_cash is not null)
  )
);
create unique index cash_closures_single_open_key on app.cash_closures (business_id) where closed_at is null;
create index cash_closures_opened_at_idx on app.cash_closures (business_id, opened_at);
create index cash_closures_opened_by_idx on app.cash_closures (business_id, opened_by);
create index cash_closures_closed_by_idx on app.cash_closures (business_id, closed_by);

create table app.tabs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  table_id uuid,
  label text check (label is null or length(trim(label)) between 1 and 60),
  opened_by uuid not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null,
  closed_at timestamptz,
  cash_closure_id uuid not null,
  occurred_at timestamptz not null,
  late_entry boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, table_id) references app.dining_tables (business_id, id),
  foreign key (business_id, opened_by) references app.staff (business_id, id),
  foreign key (business_id, cash_closure_id) references app.cash_closures (business_id, id),
  constraint tabs_closed_at_check check (
    (status = 'open' and closed_at is null) or (status = 'closed' and closed_at is not null)
  )
);
create unique index tabs_open_table_key on app.tabs (business_id, table_id)
  where status = 'open' and table_id is not null;
create index tabs_status_idx on app.tabs (business_id, status);
create index tabs_cash_closure_idx on app.tabs (business_id, cash_closure_id);
create index tabs_opened_by_idx on app.tabs (business_id, opened_by);

create table app.order_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  tab_id uuid not null,
  product_id uuid not null,
  parent_item_id uuid,
  combo_choice_id uuid,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  note text,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'voided')),
  void_reason text,
  voided_by uuid,
  voided_at timestamptz,
  comp_by uuid,
  comp_reason text,
  delivered_at timestamptz,
  delivered_by uuid,
  created_by uuid not null,
  occurred_at timestamptz not null,
  late_entry boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, tab_id) references app.tabs (business_id, id),
  foreign key (business_id, product_id) references app.products (business_id, id),
  foreign key (business_id, parent_item_id) references app.order_items (business_id, id),
  foreign key (business_id, combo_choice_id) references app.combo_choices (business_id, id),
  foreign key (business_id, voided_by) references app.staff (business_id, id),
  foreign key (business_id, comp_by) references app.staff (business_id, id),
  foreign key (business_id, delivered_by) references app.staff (business_id, id),
  foreign key (business_id, created_by) references app.staff (business_id, id),
  constraint order_items_combo_choice_check check (combo_choice_id is null or parent_item_id is not null),
  constraint order_items_comp_check check ((comp_by is null) = (comp_reason is null)),
  constraint order_items_void_check check (
    status <> 'voided' or (void_reason is not null and voided_by is not null and voided_at is not null)
  )
);
create index order_items_tab_idx on app.order_items (business_id, tab_id);
create index order_items_product_idx on app.order_items (business_id, product_id);
create index order_items_parent_idx on app.order_items (business_id, parent_item_id);
create index order_items_status_created_idx on app.order_items (business_id, status, created_at);
create index order_items_occurred_idx on app.order_items (business_id, occurred_at);
create index order_items_combo_choice_idx on app.order_items (business_id, combo_choice_id);
create index order_items_voided_by_idx on app.order_items (business_id, voided_by);
create index order_items_comp_by_idx on app.order_items (business_id, comp_by);
create index order_items_delivered_by_idx on app.order_items (business_id, delivered_by);
create index order_items_created_by_idx on app.order_items (business_id, created_by);

create table app.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  tab_id uuid not null,
  amount numeric(12, 2) not null check (amount > 0),
  method text not null check (method in ('cash', 'card', 'transfer')),
  surcharge numeric(12, 2) not null default 0 check (surcharge >= 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'pending', 'rejected')),
  reference text,
  received_by uuid not null,
  occurred_at timestamptz not null,
  late_entry boolean not null default false,
  rejected_by uuid,
  rejected_at timestamptz,
  reject_reason text,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, tab_id) references app.tabs (business_id, id),
  foreign key (business_id, received_by) references app.staff (business_id, id),
  foreign key (business_id, rejected_by) references app.staff (business_id, id),
  constraint payments_surcharge_card_check check (method = 'card' or surcharge = 0),
  constraint payments_rejected_check check (
    (status = 'rejected') = (rejected_by is not null and rejected_at is not null and reject_reason is not null)
  )
);
create index payments_tab_idx on app.payments (business_id, tab_id);
create index payments_occurred_idx on app.payments (business_id, occurred_at);
create index payments_status_idx on app.payments (business_id, status);
create index payments_received_by_idx on app.payments (business_id, received_by);
create index payments_rejected_by_idx on app.payments (business_id, rejected_by);

-- ── Gastos ─────────────────────────────────────────────────────────────────────────────────────

create table app.expense_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  name text not null check (length(trim(name)) between 1 and 60),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index expense_categories_name_active_key on app.expense_categories (business_id, name) where active;

create table app.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  date date not null,
  category_id uuid not null,
  description text not null check (length(trim(description)) between 1 and 200),
  amount numeric(12, 2) not null check (amount > 0),
  supplier text,
  paid_from_drawer boolean not null default false,
  cash_closure_id uuid,
  created_by uuid not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, category_id) references app.expense_categories (business_id, id),
  foreign key (business_id, cash_closure_id) references app.cash_closures (business_id, id),
  foreign key (business_id, created_by) references app.staff (business_id, id),
  constraint expenses_drawer_closure_check check (not paid_from_drawer or cash_closure_id is not null)
);
create index expenses_date_idx on app.expenses (business_id, date);
create index expenses_category_idx on app.expenses (business_id, category_id);
create index expenses_cash_closure_idx on app.expenses (business_id, cash_closure_id);
create index expenses_created_by_idx on app.expenses (business_id, created_by);

-- ── Auditoría (solo se agrega) ─────────────────────────────────────────────────────────────────

create table app.audit_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  staff_id uuid not null,
  action text not null,
  entity text not null,
  entity_id uuid not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now(),
  foreign key (business_id, staff_id) references app.staff (business_id, id)
);
create index audit_log_created_idx on app.audit_log (business_id, created_at);
create index audit_log_entity_idx on app.audit_log (business_id, entity, entity_id);
create index audit_log_staff_idx on app.audit_log (business_id, staff_id);

-- ── Tiempo (módulo timer) ──────────────────────────────────────────────────────────────────────

create table app.timed_resources (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  name text not null check (length(trim(name)) between 1 and 60),
  table_id uuid,
  hourly_rate numeric(12, 2) not null check (hourly_rate >= 0),
  block_minutes integer[] not null check (cardinality(block_minutes) between 1 and 6),
  grace_minutes integer not null default 10 check (grace_minutes between 0 and 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, name),
  foreign key (business_id, table_id) references app.dining_tables (business_id, id)
);
create index timed_resources_table_idx on app.timed_resources (business_id, table_id);

create table app.time_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  resource_id uuid not null,
  tab_id uuid not null,
  started_at timestamptz not null,
  started_by uuid not null,
  ended_at timestamptz,
  ended_by uuid,
  extra_minutes integer check (extra_minutes is null or extra_minutes >= 0),
  needs_review boolean not null default false,
  reviewed_by uuid,
  reviewed_at timestamptz,
  late_entry boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, resource_id) references app.timed_resources (business_id, id),
  foreign key (business_id, tab_id) references app.tabs (business_id, id),
  foreign key (business_id, started_by) references app.staff (business_id, id),
  foreign key (business_id, ended_by) references app.staff (business_id, id),
  foreign key (business_id, reviewed_by) references app.staff (business_id, id),
  constraint time_sessions_end_check check ((ended_at is null) = (ended_by is null and extra_minutes is null))
);
create unique index time_sessions_open_resource_key on app.time_sessions (business_id, resource_id)
  where ended_at is null;
create index time_sessions_tab_idx on app.time_sessions (business_id, tab_id);
create index time_sessions_started_by_idx on app.time_sessions (business_id, started_by);
create index time_sessions_ended_by_idx on app.time_sessions (business_id, ended_by);
create index time_sessions_reviewed_by_idx on app.time_sessions (business_id, reviewed_by);

create table app.time_blocks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  tab_id uuid not null,
  session_id uuid,
  order_item_id uuid,
  minutes integer not null check (minutes between 1 and 600),
  amount numeric(12, 2) not null,
  from_combo boolean not null default false,
  started_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, tab_id) references app.tabs (business_id, id),
  foreign key (business_id, session_id) references app.time_sessions (business_id, id),
  foreign key (business_id, order_item_id) references app.order_items (business_id, id),
  foreign key (business_id, created_by) references app.staff (business_id, id),
  constraint time_blocks_amount_check check (amount >= 0 and (not from_combo or amount = 0)),
  constraint time_blocks_started_check check ((session_id is null) = (started_at is null))
);
create index time_blocks_tab_idx on app.time_blocks (business_id, tab_id);
create index time_blocks_session_idx on app.time_blocks (business_id, session_id);
create index time_blocks_order_item_idx on app.time_blocks (business_id, order_item_id);
create index time_blocks_created_by_idx on app.time_blocks (business_id, created_by);

create table app.timer_combo_rules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  combo_id uuid not null,
  minutes integer not null check (minutes between 1 and 600),
  created_at timestamptz not null default now(),
  unique (business_id, combo_id),
  foreign key (business_id, combo_id) references app.products (business_id, id)
);

-- ── Existencias (módulo stock) ─────────────────────────────────────────────────────────────────

create table app.supplies (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  name text not null check (length(trim(name)) between 1 and 60),
  unit text not null check (unit in ('unidad', 'onza', 'tira', 'libra', 'gramo', 'porcion', 'pieza', 'rodaja', 'botella')),
  min_quantity integer not null default 0 check (min_quantity >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index supplies_name_active_key on app.supplies (business_id, name) where active;

create table app.stock_product_minimums (
  business_id uuid not null references app.businesses (id),
  product_id uuid not null,
  min_quantity integer not null check (min_quantity >= 0),
  created_at timestamptz not null default now(),
  primary key (business_id, product_id),
  foreign key (business_id, product_id) references app.products (business_id, id)
);

create table app.stock_closures (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  closed_at timestamptz not null,
  note text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, created_by) references app.staff (business_id, id)
);
create index stock_closures_closed_at_idx on app.stock_closures (business_id, closed_at);
create index stock_closures_created_by_idx on app.stock_closures (business_id, created_by);

create table app.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id),
  product_id uuid,
  supply_id uuid,
  type text not null check (type in ('purchase', 'sale', 'waste', 'count', 'purchase_void')),
  quantity integer not null,
  counted integer,
  total_cost numeric(12, 2),
  average_cost numeric(12, 4),
  order_item_id uuid,
  expense_id uuid,
  closure_id uuid,
  voids_movement_id uuid,
  note text,
  created_by uuid not null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, product_id) references app.products (business_id, id),
  foreign key (business_id, supply_id) references app.supplies (business_id, id),
  foreign key (business_id, order_item_id) references app.order_items (business_id, id),
  foreign key (business_id, expense_id) references app.expenses (business_id, id),
  foreign key (business_id, closure_id) references app.stock_closures (business_id, id),
  foreign key (business_id, voids_movement_id) references app.stock_movements (business_id, id),
  foreign key (business_id, created_by) references app.staff (business_id, id),
  constraint stock_movements_item_check check ((product_id is null) <> (supply_id is null)),
  constraint stock_movements_order_item_check check ((type = 'sale') = (order_item_id is not null)),
  constraint stock_movements_sale_product_check check (type <> 'sale' or product_id is not null),
  constraint stock_movements_quantity_check check (quantity <> 0 or type = 'count'),
  constraint stock_movements_sign_check check (
    (type <> 'purchase' or quantity > 0) and (type not in ('waste', 'purchase_void') or quantity < 0)
  ),
  constraint stock_movements_cost_check check (
    (total_cost is null and expense_id is null)
    or (type = 'purchase' and total_cost > 0 and expense_id is not null)
  ),
  constraint stock_movements_average_cost_check check (
    average_cost is null or (average_cost >= 0 and (type = 'purchase' or closure_id is not null))
  ),
  constraint stock_movements_closure_check check (closure_id is null or type = 'count'),
  constraint stock_movements_counted_check check (counted is null or (type = 'count' and counted >= 0)),
  constraint stock_movements_void_check check ((type = 'purchase_void') = (voids_movement_id is not null))
);
create index stock_movements_product_idx on app.stock_movements (business_id, product_id, occurred_at);
create index stock_movements_supply_idx on app.stock_movements (business_id, supply_id, occurred_at);
create index stock_movements_order_item_idx on app.stock_movements (business_id, order_item_id);
create index stock_movements_expense_idx on app.stock_movements (business_id, expense_id);
create index stock_movements_closure_idx on app.stock_movements (business_id, closure_id);
create index stock_movements_created_by_idx on app.stock_movements (business_id, created_by);
create unique index stock_movements_voids_key on app.stock_movements (voids_movement_id);

-- RLS activa en todo: sin políticas, nadie entra por la API (solo las funciones SECURITY DEFINER).
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
  end loop;
end $$;

-- Auditoría y movimientos solo se agregan: ni el dueño de las funciones los cambia por error.
create function app.reject_change() returns trigger
language plpgsql
as $$
begin
  raise exception using errcode = 'PT409', message = 'append_only';
end $$;

create trigger audit_log_append_only before update or delete on app.audit_log
  for each row execute function app.reject_change();
create trigger stock_movements_append_only before update or delete on app.stock_movements
  for each row execute function app.reject_change();

select app.lock_down_functions();
