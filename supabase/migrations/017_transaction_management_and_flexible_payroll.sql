alter table public.employees
  alter column payment_day drop not null;

alter table public.employees
  drop constraint if exists employees_payment_day_check,
  add constraint employees_payment_day_check
    check (payment_day is null or payment_day between 1 and 28);

alter table public.employee_payroll_records
  add column deleted_at timestamptz;

do $$
declare payroll_period_constraint text;
begin
  select conname into payroll_period_constraint
  from pg_constraint
  where conrelid = 'public.employee_payroll_records'::regclass
    and contype = 'u'
    and pg_get_constraintdef(oid) = 'UNIQUE (organization_id, employee_id, period_start)';

  if payroll_period_constraint is not null then
    execute format('alter table public.employee_payroll_records drop constraint %I', payroll_period_constraint);
  end if;
end;
$$;

create unique index employee_payroll_records_active_period_idx
  on public.employee_payroll_records (organization_id, employee_id, period_start)
  where deleted_at is null;

drop function if exists public.create_employee_payroll_transaction(uuid, uuid, date, numeric, numeric, uuid);

create function public.create_employee_payroll_transaction(
  target_organization_id uuid,
  target_employee_id uuid,
  target_period date,
  target_additions numeric,
  target_deductions numeric,
  target_account_id uuid,
  target_payment_date date
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  employee_row public.employees%rowtype;
  period_start date;
  payment_date date;
  payroll_total numeric(18,2);
  category_key uuid;
  operation_id uuid;
begin
  if not public.has_organization_role(target_organization_id, array['owner','admin','editor']) then
    raise exception 'Sem permissão para registrar folha nesta organização';
  end if;
  period_start := date_trunc('month', target_period)::date;
  if coalesce(target_additions, 0) < 0 or coalesce(target_deductions, 0) < 0 then
    raise exception 'Adicionais e descontos devem ser valores não negativos';
  end if;
  select * into employee_row
  from public.employees e
  where e.organization_id = target_organization_id and e.id = target_employee_id and e.is_active
  for update;
  if not found then raise exception 'Funcionário não encontrado ou inativo'; end if;
  if exists (
    select 1 from public.employee_payroll_records p
    where p.organization_id = target_organization_id
      and p.employee_id = target_employee_id
      and p.period_start = period_start
      and p.deleted_at is null
  ) then raise exception 'Já existe um lançamento de salário para este funcionário neste mês'; end if;

  payroll_total := employee_row.monthly_salary + coalesce(target_additions, 0) - coalesce(target_deductions, 0);
  if payroll_total <= 0 then raise exception 'O salário líquido deve ser maior que zero'; end if;
  if employee_row.payment_day is null then
    if target_payment_date is null
      or target_payment_date < period_start
      or target_payment_date >= (period_start + interval '1 month')::date then
      raise exception 'Informe uma data de pagamento dentro da competência selecionada';
    end if;
    payment_date := target_payment_date;
  else
    payment_date := period_start + (employee_row.payment_day - 1);
    if target_payment_date is not null and target_payment_date <> payment_date then
      raise exception 'A data informada não corresponde ao dia de pagamento cadastrado';
    end if;
  end if;

  select c.id into category_key
  from public.financial_categories c
  where c.organization_id = target_organization_id and c.name = 'Salários'
  order by c.created_at
  limit 1;
  if category_key is null then
    insert into public.financial_categories (organization_id, name, direction)
    values (target_organization_id, 'Salários', 'expense')
    returning id into category_key;
  end if;

  insert into public.financial_transactions (
    organization_id, transaction_type, status, description, category_id,
    account_id, transaction_date, competence_date, due_date, gross_amount,
    discount_amount, tax_amount, fee_amount, total_amount, notes
  ) values (
    target_organization_id, 'operating_cost', 'pending',
    'Salário: ' || employee_row.name || ' - ' || to_char(period_start, 'YYYY-MM'),
    category_key, target_account_id, payment_date, period_start, payment_date, payroll_total,
    0, 0, 0, payroll_total, 'Folha simples; sem cálculo de encargos legais.'
  ) returning id into operation_id;

  insert into public.employee_payroll_records (
    organization_id, employee_id, financial_transaction_id, period_start,
    base_amount, additions, deductions, net_amount
  ) values (
    target_organization_id, target_employee_id, operation_id, period_start,
    employee_row.monthly_salary, coalesce(target_additions, 0),
    coalesce(target_deductions, 0), payroll_total
  );
  return operation_id;
end;
$$;

create or replace function public.delete_financial_transaction(
  target_organization_id uuid,
  target_transaction_id uuid
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  transaction_row public.financial_transactions%rowtype;
  movement record;
  product_stock numeric(18,4);
begin
  if not public.has_organization_role(target_organization_id, array['owner','admin','editor']) then
    raise exception 'Sem permissão para excluir movimentações nesta organização';
  end if;

  select * into transaction_row
  from public.financial_transactions t
  where t.organization_id = target_organization_id
    and t.id = target_transaction_id
    and t.deleted_at is null
  for update;
  if not found then raise exception 'Movimentação não encontrada ou já excluída'; end if;
  if transaction_row.replaced_by_transaction_id is not null then
    raise exception 'Esta movimentação foi substituída; exclua a versão atual para preservar o histórico';
  end if;
  if exists (
    select 1 from public.financial_transactions child
    where child.organization_id = target_organization_id
      and child.reverses_transaction_id = target_transaction_id
      and child.deleted_at is null
  ) then raise exception 'Há outra movimentação vinculada a esta; remova primeiro o vínculo relacionado'; end if;

  if exists (
    select 1
    from public.transaction_settlements s
    where s.organization_id = target_organization_id
      and s.transaction_id = target_transaction_id
      and s.settlement_kind in ('receipt','payment','refund')
      and s.amount > coalesce((
        select sum(r.amount)
        from public.transaction_settlements r
        where r.organization_id = s.organization_id
          and r.reverses_settlement_id = s.id
          and r.settlement_kind = 'reversal'
      ), 0)
  ) then raise exception 'Estorne as liquidações antes de excluir esta movimentação'; end if;

  if exists (
    select 1
    from public.inventory_movements original
    join public.inventory_movements later
      on later.organization_id = original.organization_id
      and later.product_service_id = original.product_service_id
      and (later.occurred_at, later.movement_sequence) > (original.occurred_at, original.movement_sequence)
      and later.transaction_id is distinct from target_transaction_id
    where original.organization_id = target_organization_id
      and original.transaction_id = target_transaction_id
  ) then raise exception 'Há movimentações posteriores de estoque; corrija a sequência do estoque antes de excluir'; end if;

  for movement in
    select product_service_id, sum(quantity_delta)::numeric(18,4) as transaction_quantity
    from public.inventory_movements
    where organization_id = target_organization_id
      and transaction_id = target_transaction_id
    group by product_service_id
  loop
    select coalesce(sum(quantity_delta), 0)
      into product_stock
    from public.inventory_movements
    where organization_id = target_organization_id
      and product_service_id = movement.product_service_id;
    if product_stock - movement.transaction_quantity < 0 then
      raise exception 'A exclusão deixaria o estoque negativo; registre uma devolução ou ajuste de estoque';
    end if;
  end loop;

  for movement in
    select product_service_id, commercial_item_id, quantity_delta, unit_cost
    from public.inventory_movements
    where organization_id = target_organization_id
      and transaction_id = target_transaction_id
  loop
    insert into public.inventory_movements (
      organization_id, product_service_id, commercial_item_id, transaction_id,
      movement_kind, quantity_delta, unit_cost, occurred_at, notes
    ) values (
      target_organization_id, movement.product_service_id, movement.commercial_item_id,
      target_transaction_id, 'reversal', -movement.quantity_delta, movement.unit_cost,
      clock_timestamp(), 'Reversão automática por exclusão da movimentação'
    );
  end loop;

  update public.employee_payroll_records
  set deleted_at = clock_timestamp()
  where organization_id = target_organization_id
    and financial_transaction_id = target_transaction_id
    and deleted_at is null;

  update public.financial_transactions
  set deleted_at = clock_timestamp()
  where organization_id = target_organization_id
    and id = target_transaction_id;
end;
$$;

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
    when t.id is null then 0
    when s.settlement_kind = 'receipt' then s.amount
    when s.settlement_kind in ('payment','refund') then -s.amount
    when s.settlement_kind = 'reversal' and original.settlement_kind = 'receipt' then -s.amount
    when s.settlement_kind = 'reversal' and original.settlement_kind in ('payment','refund') then s.amount
    else 0 end), 0)::numeric(18,2) as current_balance
from public.financial_accounts a
left join public.transaction_settlements s
  on s.organization_id = a.organization_id
  and s.account_id = a.id
  and s.settled_at::date >= a.opening_balance_date
left join public.transaction_settlements original
  on original.organization_id = s.organization_id and original.id = s.reverses_settlement_id
left join public.financial_transactions t
  on t.organization_id = s.organization_id
  and t.id = s.transaction_id
  and t.deleted_at is null
where a.is_active = true
group by a.organization_id, a.id, a.name, a.currency_code, a.opening_balance, a.opening_balance_date;

revoke all on function public.create_employee_payroll_transaction(uuid, uuid, date, numeric, numeric, uuid, date) from public;
grant execute on function public.create_employee_payroll_transaction(uuid, uuid, date, numeric, numeric, uuid, date) to authenticated;
revoke all on function public.delete_financial_transaction(uuid, uuid) from public;
grant execute on function public.delete_financial_transaction(uuid, uuid) to authenticated;
