create table public.commercial_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  transaction_id uuid not null,
  commercial_kind public.commercial_kind not null,
  counterparty_name text,
  document_number text,
  issued_at date not null,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, transaction_id),
  foreign key (organization_id, transaction_id) references public.financial_transactions(organization_id, id) on delete restrict
);

create table public.commercial_document_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  document_id uuid not null,
  product_service_id uuid,
  description text not null check (length(trim(description)) between 1 and 240),
  quantity numeric(18,4) not null check (quantity > 0),
  unit_price numeric(18,4) not null check (unit_price >= 0),
  discount_amount numeric(18,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(18,2) not null default 0 check (tax_amount >= 0),
  unit_cost_snapshot numeric(18,4) not null default 0 check (unit_cost_snapshot >= 0),
  line_total numeric(18,2) not null check (line_total >= 0),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, document_id) references public.commercial_documents(organization_id, id) on delete cascade,
  foreign key (organization_id, product_service_id) references public.products_services(organization_id, id) on delete restrict
);
