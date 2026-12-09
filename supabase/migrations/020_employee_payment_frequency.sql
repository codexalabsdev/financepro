alter table public.employees
  add column if not exists payment_frequency text not null default 'monthly'
  check (payment_frequency in (
    'daily',
    'weekly',
    'biweekly',
    'monthly',
    'bimonthly',
    'quarterly',
    'semiannual',
    'annual'
  ));
