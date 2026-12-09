create table public.transaction_settlements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  transaction_id uuid not null,
  account_id uuid not null,
  settlement_kind public.settlement_kind not null,
  amount numeric(18,2) not null check (amount > 0),
  settled_at timestamptz not null,
  reference_code text,
  notes text,
  reverses_settlement_id uuid,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, transaction_id) references public.financial_transactions(organization_id, id) on delete restrict,
  foreign key (organization_id, account_id) references public.financial_accounts(organization_id, id) on delete restrict,
  foreign key (organization_id, reverses_settlement_id) references public.transaction_settlements(organization_id, id) on delete restrict,
  check (settlement_kind <> 'reversal' or reverses_settlement_id is not null)
);
