create table public.investments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  investment_type text not null,
  institution text,
  currency_code char(3) not null default 'BRL' check (currency_code ~ '^[A-Z]{3}$'),
  opened_at date not null,
  maturity_date date,
  current_value numeric(18,2) not null default 0 check (current_value >= 0),
  annual_rate numeric(9,6),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);

create table public.investment_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  investment_id uuid not null,
  transaction_id uuid,
  event_kind public.investment_event_kind not null,
  amount numeric(18,2) not null check (amount >= 0),
  occurred_at date not null,
  notes text,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, investment_id) references public.investments(organization_id, id) on delete restrict,
  foreign key (organization_id, transaction_id) references public.financial_transactions(organization_id, id) on delete restrict
);
