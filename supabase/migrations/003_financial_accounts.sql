create table public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  kind public.account_kind not null default 'checking',
  institution text,
  opening_balance numeric(18,2) not null default 0,
  opening_balance_date date not null default current_date,
  currency_code char(3) not null default 'BRL' check (currency_code ~ '^[A-Z]{3}$'),
  credit_limit numeric(18,2) not null default 0 check (credit_limit >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  check (length(currency_code) = 3)
);
