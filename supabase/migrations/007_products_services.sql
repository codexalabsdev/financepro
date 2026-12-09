create table public.products_services (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 180),
  sku text,
  kind public.product_kind not null,
  description text,
  unit_name text not null default 'un',
  default_sale_price numeric(18,2) not null default 0 check (default_sale_price >= 0),
  default_purchase_cost numeric(18,2) not null default 0 check (default_purchase_cost >= 0),
  track_inventory boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, sku)
);

create table public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_service_id uuid not null,
  price_kind text not null check (price_kind in ('sale', 'purchase')),
  unit_price numeric(18,4) not null check (unit_price >= 0),
  valid_from date not null,
  valid_until date,
  recorded_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, product_service_id) references public.products_services(organization_id, id) on delete restrict,
  check (valid_until is null or valid_until >= valid_from)
);
