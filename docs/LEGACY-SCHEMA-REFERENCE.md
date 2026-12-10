# Historical schema reference

Code-only documentation extracted from the archival branch; contains no customer records or credentials. These declarations are not a complete live-schema export or active migration requirements. The following preservation guide describes the later extensions and operating data. All complete migrations remain in the archive.

### store_products

Original declaration from `supabase/migrations/202611300001_storefront.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_products (
  sku text primary key,
  name text not null,
  unit_amount integer not null check (unit_amount between 50 and 1000000),
  available integer not null default 0 check (available >= 0),
  active boolean not null default false
);
```

### store_orders

Original declaration from `supabase/migrations/202611300001_storefront.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_orders (
  id uuid primary key,
  sku text not null references public.store_products,
  product_name text not null,
  quantity integer not null check (quantity between 1 and 5),
  unit_amount integer not null,
  status text not null default 'reserved' check (status in ('reserved', 'paid', 'expired')),
  created_at timestamptz not null default now(),
  stripe_session text unique,
  payment_intent text unique,
  delivery jsonb
);
```

### store_events

Original declaration from `supabase/migrations/202611300001_storefront.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_events (
  id text primary key,
  received_at timestamptz not null default now()
);
```

### store_refunds

Original declaration from `supabase/migrations/202611300001_storefront.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_refunds (
  id text primary key,
  order_id uuid not null references public.store_orders,
  amount integer not null check (amount > 0),
  status text not null,
  event_created bigint not null
);
```

### store_administrators

Original declaration from `supabase/migrations/202611300002_admin_foundation.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_administrators (
  user_id uuid primary key references auth.users(id) on delete restrict,
  role text not null check (role in ('owner', 'administrator')),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
```

### store_collections

Original declaration from `supabase/migrations/202611300003_catalog.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_collections (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null
);
```

### store_product_costs

Original declaration from `supabase/migrations/202611300003_catalog.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_product_costs (
  sku text primary key references public.store_products,
  amount integer not null check (amount >= 0),
  notes text not null default ''
);
```

### store_inventory_changes

Original declaration from `supabase/migrations/202611300003_catalog.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_inventory_changes (
  id bigint generated always as identity primary key,
  sku text not null references public.store_products,
  actor uuid not null references auth.users(id),
  delta integer not null,
  reason text not null,
  available_after integer not null,
  created_at timestamptz not null default now()
);
```

### store_order_mail

Original declaration from `supabase/migrations/202612010003_order_mail.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_order_mail (
  id text primary key,
  payload jsonb not null,
  queued_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  attempts integer not null default 0,
  sent_at timestamptz
);
```

### store_order_history

Original declaration from `supabase/migrations/202612030001_order_operations.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_order_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.store_orders(id),
  event text not null,
  actor uuid,
  occurred_at timestamptz not null default now()
);
```

### store_order_cost_snapshots

Original declaration from `supabase/migrations/202612030004_paid_order_cost_snapshots.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_order_cost_snapshots (
  order_id uuid not null references public.store_orders(id),
  line_number integer not null check (line_number > 0),
  sku text not null,
  product_name text not null,
  collection text,
  quantity integer not null check (quantity > 0),
  unit_amount integer not null check (unit_amount >= 0),
  recorded_unit_cost integer check (recorded_unit_cost >= 0),
  tax_amount integer,
  discount_amount integer,
  shipping_amount integer,
  amount_paid integer,
  captured_at timestamptz not null default now(),
  primary key (order_id, line_number)
);
```

### store_expenses

Original declaration from `supabase/migrations/202612040001_financial_reports.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_expenses (
  id uuid primary key,
  expense_date date not null,
  vendor text not null check (length(trim(vendor)) between 1 and 200),
  description text not null check (length(trim(description)) between 1 and 1000),
  category text not null check (category in ('CAD and design','Manufacturing','Gemstones','Packaging','Shipping','Marketing','Software','Photography','Professional services','Insurance','Office supplies','Registration','Other')),
  treatment text not null check (treatment in ('inventory','product_cost','development','operating')),
  amount integer not null check (amount > 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  payment_method text not null check (length(trim(payment_method)) between 1 and 100),
  sku text references public.store_products(sku),
  included_in_cost boolean not null default false,
  notes text not null default '' check (length(notes) <= 4000),
  actor uuid not null,
  created_at timestamptz not null default now(),
  check (treatment <> 'operating' or not included_in_cost)
);
```

### store_vendors

Original declaration from `supabase/migrations/202612040002_production_operations.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 180),
  category text not null check (category in ('manufacturer','gemstone','cad','packaging','appraisal','repair','shipping','other')),
  contact text, email text, phone text, website text, address text, services text,
  payment_terms text, lead_days integer check (lead_days > 0), minimum_quantity integer check (minimum_quantity > 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  preferred boolean not null default false,
  active boolean not null default true,
  notes text
);
```

### store_production_orders

Original declaration from `supabase/migrations/202612040002_production_operations.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_production_orders (
  id bigint generated always as identity primary key,
  vendor_id uuid not null references public.store_vendors,
  collection text references public.store_collections,
  status text not null default 'design_concept' check (status in (
    'design_concept','quote_requested','quote_received','cad_development','cad_revision_requested',
    'cad_approved','awaiting_deposit','approved_for_production','in_production','manufacturer_qc',
    'ready_to_ship','shipped','received','internal_qc','completed','on_hold','canceled'
  )),
  eta date,
  completed_at timestamptz,
  tracking text,
  notes text,
  created_at timestamptz not null default now()
);
```

### store_production_items

Original declaration from `supabase/migrations/202612040002_production_operations.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_production_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.store_production_orders,
  sku text references public.store_products,
  design_name text not null check (length(trim(design_name)) between 1 and 180),
  quantity integer not null check (quantity between 1 and 100000),
  metal text,
  gemstones text,
  instructions text
);
```

### store_production_receipts

Original declaration from `supabase/migrations/202612040002_production_operations.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_production_receipts (
  id uuid primary key,
  item_id bigint not null references public.store_production_items,
  received integer not null check (received > 0),
  accepted integer not null check (accepted >= 0),
  rejected integer not null check (rejected >= 0),
  acquisition_cost integer not null check (acquisition_cost >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  disposition text not null check (disposition in ('accepted','rejected','repair_required','replacement_required')),
  inspection text not null check (length(trim(inspection)) between 1 and 4000),
  actor uuid not null,
  inspected_at timestamptz not null default now(),
  check (accepted = received - rejected),
  check ((rejected = 0) = (disposition = 'accepted')),
  check (accepted > 0 or acquisition_cost = 0)
);
```

### store_production_history

Original declaration from `supabase/migrations/202612040002_production_operations.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_production_history (
  id bigint generated always as identity primary key,
  event text not null,
  order_id bigint references public.store_production_orders,
  vendor_id uuid references public.store_vendors,
  actor uuid not null,
  detail jsonb not null,
  occurred_at timestamptz not null default now()
);
```

### store_owner_guard

Original declaration from `supabase/migrations/202612040003_protect_final_owner.sql` (later ALTER statements may extend it; see archive):

```sql
create table public.store_owner_guard (
  singleton boolean primary key default true check (singleton),
  active_owners bigint not null check (active_owners >= 0)
);
```

## Source-defined schema extensions

These are the historical column/constraint changes after initial declarations. They document the archived implementation; do not execute them against the replacement.

From `supabase/migrations/202611300003_catalog.sql`:

```sql
alter table public.store_products
  add column slug text,
  add column collection text references public.store_collections,
  add column description text not null default '',
  add column specifications text not null default '',
  add column seo_title text not null default '',
  add column seo_description text not null default '',
  add column images jsonb not null default '[]',
  add column one_of_a_kind boolean not null default false,
  add column low_stock integer not null default 0 check (low_stock between 0 and 1000000),
  add column archived boolean not null default false,
  add column revision integer not null default 0;
```

From `supabase/migrations/202611300003_catalog.sql`:

```sql
alter table public.store_products alter column slug set not null,
  add unique (slug), add check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 64),
  add check (not archived or not active), add check (not one_of_a_kind or available <= 1);
```

From `supabase/migrations/202612010002_bag_orders.sql`:

```sql
alter table public.store_orders
  add column bag_items jsonb check (bag_items is null or jsonb_typeof(bag_items) = 'array'),
  add column amount_paid integer,
  add column tax_amount integer,
  add column discount_amount integer,
  add column shipping_amount integer,
  add column fulfillment text not null default 'unfulfilled'
    check (fulfillment in ('unfulfilled','processing','shipped','fulfilled')),
  add column carrier text,
  add column tracking text,
  add column admin_notes text;
```

From `supabase/migrations/202612030001_order_operations.sql`:

```sql
alter table public.store_orders
  drop constraint store_orders_fulfillment_check,
  add constraint store_orders_fulfillment_check check (
    fulfillment in ('unfulfilled','processing','ready_to_ship','shipped','fulfilled','delivered','canceled')
  ),
  add column tracking_url text,
  add column shipped_at timestamptz,
  add column delivered_at timestamptz,
  add column canceled_at timestamptz,
  add column cancellation_reason text;
```

From `supabase/migrations/202612030001_order_operations.sql`:

```sql
alter table public.store_order_mail
  add column order_id uuid references public.store_orders(id),
  add column email_type text,
  add column recipient text,
  add column template_reference text,
  add column resend_message_id text,
  add column last_failure text,
  add column attempt_history jsonb not null default '[]';
```

From `supabase/migrations/202612030001_order_operations.sql`:

```sql
alter table public.store_order_mail add column provider_request jsonb;
```
