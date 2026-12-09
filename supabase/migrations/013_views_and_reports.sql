create or replace view public.financial_transaction_report
with (security_invoker = true) as
select
  t.organization_id,
  t.id as transaction_id,
  t.transaction_type,
  original.transaction_type as reverses_transaction_type,
  case when t.status in ('pending','partially_settled') and t.due_date < current_date
    then 'overdue'::public.transaction_status else t.status end as status,
  t.description,
  t.category_id,
  t.account_id,
  t.transaction_date,
  t.competence_date,
  t.due_date,
  t.gross_amount,
  t.discount_amount,
  t.tax_amount,
  t.fee_amount,
  t.total_amount,
  t.cost_amount,
  coalesce(s.settled_amount, 0)::numeric(18,2) as settled_amount,
  greatest(t.total_amount - coalesce(s.settled_amount, 0)::numeric(18,2), 0)::numeric(18,2) as remaining_amount,
  case when t.transaction_type in ('income','sale')
    then public.transaction_net_revenue(t.gross_amount, t.discount_amount, t.tax_amount, t.fee_amount)
    else 0::numeric(18,2) end as net_revenue_amount
from public.financial_transactions t
left join public.financial_transactions original on original.organization_id = t.organization_id and original.id = t.reverses_transaction_id
left join lateral (
  select sum(case
    when t.transaction_type = 'transfer' and ts.settlement_kind = 'receipt' then 0
    when ts.settlement_kind in ('receipt','payment') then ts.amount
    when ts.settlement_kind = 'reversal' and original_settlement.settlement_kind in ('receipt','payment')
      and not (t.transaction_type = 'transfer' and original_settlement.settlement_kind = 'receipt') then -ts.amount
    else 0 end) as settled_amount
  from public.transaction_settlements ts
  left join public.transaction_settlements original_settlement on original_settlement.organization_id = ts.organization_id and original_settlement.id = ts.reverses_settlement_id
  where ts.organization_id = t.organization_id and ts.transaction_id = t.id
) s on true
where t.deleted_at is null and t.status not in ('cancelled','reversed');

grant select on public.financial_transaction_report to authenticated;

create or replace view public.financial_account_balances
with (security_invoker = true) as
select
  a.organization_id,
  a.id as account_id,
  a.name as account_name,
  a.currency_code,
  a.opening_balance,
  a.opening_balance_date,
  a.opening_balance + coalesce(sum(case
    when s.settlement_kind = 'receipt' then s.amount
    when s.settlement_kind in ('payment','refund') then -s.amount
    when s.settlement_kind = 'reversal' and original.settlement_kind = 'receipt' then -s.amount
    when s.settlement_kind = 'reversal' and original.settlement_kind in ('payment','refund') then s.amount
    else 0 end), 0)::numeric(18,2) as current_balance
from public.financial_accounts a
left join public.transaction_settlements s on s.organization_id = a.organization_id and s.account_id = a.id and s.settled_at::date >= a.opening_balance_date
left join public.transaction_settlements original on original.organization_id = s.organization_id and original.id = s.reverses_settlement_id
left join public.financial_transactions t on t.organization_id = s.organization_id and t.id = s.transaction_id
where a.is_active = true
group by a.organization_id, a.id, a.name, a.currency_code, a.opening_balance, a.opening_balance_date;

grant select on public.financial_account_balances to authenticated;
