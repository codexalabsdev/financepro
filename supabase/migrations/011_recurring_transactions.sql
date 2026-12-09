create table public.recurring_transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  template_transaction_id uuid not null,
  frequency text not null check (frequency in ('daily', 'weekly', 'biweekly', 'monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual')),
  interval_count smallint not null default 1 check (interval_count > 0),
  starts_on date not null,
  ends_on date,
  next_occurrence_on date not null,
  is_active boolean not null default true,
  last_generated_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, template_transaction_id) references public.financial_transactions(organization_id, id) on delete restrict,
  check (ends_on is null or ends_on >= starts_on)
);

create table public.recurring_transaction_occurrences (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  recurring_transaction_id uuid not null,
  transaction_id uuid not null,
  occurrence_on date not null,
  created_at timestamptz not null default now(),
  unique (organization_id, recurring_transaction_id, occurrence_on),
  foreign key (organization_id, recurring_transaction_id) references public.recurring_transactions(organization_id, id) on delete restrict,
  foreign key (organization_id, transaction_id) references public.financial_transactions(organization_id, id) on delete restrict
);
