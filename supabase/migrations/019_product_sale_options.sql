create table public.product_sale_options (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_service_id uuid not null,
  quantity numeric(18,4) not null check (quantity > 0),
  sale_price numeric(18,2) not null check (sale_price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, product_service_id, quantity),
  foreign key (organization_id, product_service_id)
    references public.products_services(organization_id, id)
    on delete cascade
);

alter table public.product_sale_options enable row level security;

create policy product_sale_options_member_select
  on public.product_sale_options
  for select to authenticated
  using (public.is_organization_member(organization_id));

create policy product_sale_options_member_insert
  on public.product_sale_options
  for insert to authenticated
  with check (public.has_organization_role(organization_id, array['owner','admin','editor']));

create policy product_sale_options_member_update
  on public.product_sale_options
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner','admin','editor']))
  with check (public.has_organization_role(organization_id, array['owner','admin','editor']));

create policy product_sale_options_member_delete
  on public.product_sale_options
  for delete to authenticated
  using (public.has_organization_role(organization_id, array['owner','admin','editor']));

create trigger set_updated_at
  before update on public.product_sale_options
  for each row execute function public.touch_updated_at();
