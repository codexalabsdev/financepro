create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_service_id uuid not null,
  commercial_item_id uuid,
  transaction_id uuid,
  movement_kind text not null check (movement_kind in ('purchase', 'sale', 'adjustment', 'return', 'reversal')),
  quantity_delta numeric(18,4) not null check (quantity_delta <> 0),
  unit_cost numeric(18,4) not null default 0 check (unit_cost >= 0),
  occurred_at timestamptz not null,
  notes text,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, product_service_id) references public.products_services(organization_id, id) on delete restrict,
  foreign key (organization_id, commercial_item_id) references public.commercial_document_items(organization_id, id) on delete restrict,
  foreign key (organization_id, transaction_id) references public.financial_transactions(organization_id, id) on delete restrict
);
