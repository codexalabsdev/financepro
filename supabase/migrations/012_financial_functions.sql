create or replace function public.transaction_settled_amount(target_transaction uuid)
returns numeric(18,2) language sql stable security invoker set search_path = ''
as $$
  select coalesce(sum(case
    when t.transaction_type = 'transfer' and s.settlement_kind = 'receipt' then 0
    when s.settlement_kind in ('receipt','payment') then s.amount
    when s.settlement_kind = 'reversal' and original.settlement_kind in ('receipt','payment')
      and not (t.transaction_type = 'transfer' and original.settlement_kind = 'receipt') then -s.amount
    else 0 end), 0)::numeric(18,2)
  from public.financial_transactions t
  join public.transaction_settlements s on s.organization_id = t.organization_id and s.transaction_id = t.id
  left join public.transaction_settlements original on original.organization_id = s.organization_id and original.id = s.reverses_settlement_id
  where t.id = target_transaction
$$;

create or replace function public.refresh_transaction_settlement_status()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare target_id uuid; total_due numeric(18,2); settled numeric(18,2); due_on date; affected_ids uuid[];
begin
  if tg_op = 'DELETE' then affected_ids := array[old.transaction_id];
  elsif tg_op = 'UPDATE' and old.transaction_id <> new.transaction_id then affected_ids := array[old.transaction_id, new.transaction_id];
  else affected_ids := array[new.transaction_id]; end if;

  foreach target_id in array affected_ids loop
    select total_amount, due_date into total_due, due_on from public.financial_transactions where id = target_id;
    if total_due is null then continue; end if;
    settled := public.transaction_settled_amount(target_id);
    update public.financial_transactions set
      status = case
        when status in ('cancelled','reversed') then status
        when settled >= total_due then 'settled'::public.transaction_status
        when due_on < current_date then 'overdue'::public.transaction_status
        when settled > 0 then 'partially_settled'::public.transaction_status
        else 'pending'::public.transaction_status end,
      updated_at = now()
    where id = target_id;
  end loop;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;
create or replace function public.validate_transaction_settlement()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare total_due numeric(18,2); settled numeric(18,2); refund_total numeric(18,2); original_amount numeric(18,2); original_kind public.settlement_kind; original_transaction uuid; original_account uuid; already_reversed numeric(18,2); operation_type public.transaction_type; operation_status public.transaction_status; source_id uuid; destination_id uuid; same_leg_total numeric(18,2);
begin
  if tg_op <> 'INSERT' then raise exception 'Liquidações são imutáveis; registre um estorno para corrigir'; end if;
  select total_amount, transaction_type, status, source_account_id, destination_account_id
    into total_due, operation_type, operation_status, source_id, destination_id
    from public.financial_transactions where organization_id = new.organization_id and id = new.transaction_id;
  if total_due is null then raise exception 'Movimentação não encontrada nesta organização'; end if;
  if operation_status in ('cancelled','reversed') then raise exception 'Não é possível liquidar uma movimentação cancelada ou estornada'; end if;
  settled := public.transaction_settled_amount(new.transaction_id);
  if operation_type = 'transfer' and new.settlement_kind in ('receipt','payment') then
    if new.settlement_kind = 'payment' and new.account_id <> source_id then raise exception 'A saída da transferência deve usar a conta de origem'; end if;
    if new.settlement_kind = 'receipt' and new.account_id <> destination_id then raise exception 'A entrada da transferência deve usar a conta de destino'; end if;
    select coalesce(sum(amount),0) into same_leg_total from public.transaction_settlements
      where organization_id = new.organization_id and transaction_id = new.transaction_id and settlement_kind = new.settlement_kind;
    if same_leg_total + new.amount > total_due then raise exception 'A perna da transferência excede o valor original'; end if;
  elsif new.settlement_kind in ('receipt','payment') and settled + new.amount > total_due then
    raise exception 'A liquidação excede o valor pendente';
  end if;
  if new.settlement_kind = 'refund' then
    select coalesce(sum(amount),0) into refund_total from public.transaction_settlements where organization_id = new.organization_id and transaction_id = new.transaction_id and settlement_kind = 'refund';
    if refund_total + new.amount > settled then raise exception 'O estorno excede o valor efetivamente liquidado'; end if;
  end if;
  if new.settlement_kind = 'reversal' then
    select transaction_id, account_id, settlement_kind, amount into original_transaction, original_account, original_kind, original_amount
    from public.transaction_settlements where organization_id = new.organization_id and id = new.reverses_settlement_id;
    if original_transaction is distinct from new.transaction_id then raise exception 'O estorno deve apontar para uma liquidação da mesma movimentação'; end if;
    if original_account is distinct from new.account_id then raise exception 'O estorno deve usar a conta da liquidação original'; end if;
    select coalesce(sum(amount),0) into already_reversed from public.transaction_settlements where organization_id = new.organization_id and reverses_settlement_id = new.reverses_settlement_id and settlement_kind = 'reversal';
    if already_reversed + new.amount > original_amount then raise exception 'O estorno excede a liquidação original'; end if;
  end if;
  return new;
end;
$$;
create trigger transaction_settlement_validation
  before insert or update or delete on public.transaction_settlements
  for each row execute function public.validate_transaction_settlement();
create trigger transaction_settlements_refresh_status
  after insert on public.transaction_settlements
  for each row execute function public.refresh_transaction_settlement_status();

create or replace function public.calculate_weighted_average_cost(target_org uuid, target_product uuid)
returns numeric(18,4) language sql stable security invoker set search_path = ''
as $$
  select coalesce(sum(case when quantity_delta > 0 then quantity_delta * unit_cost else 0 end) /
    nullif(sum(case when quantity_delta > 0 then quantity_delta else 0 end), 0), 0)::numeric(18,4)
  from public.inventory_movements
  where organization_id = target_org and product_service_id = target_product
$$;

create or replace function public.record_inventory_movement_from_commercial_item()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare doc_kind public.commercial_kind; transaction_key uuid; tracked boolean; stock numeric(18,4); unit_cost numeric(18,4);
begin
  select d.commercial_kind, d.transaction_id into doc_kind, transaction_key
  from public.commercial_documents d where d.organization_id = new.organization_id and d.id = new.document_id;
  select p.track_inventory into tracked from public.products_services p
  where p.organization_id = new.organization_id and p.id = new.product_service_id;
  if not coalesce(tracked, false) then return new; end if;

  if doc_kind = 'purchase' then
    unit_cost := round(new.line_total / new.quantity, 4);
    insert into public.inventory_movements (organization_id, product_service_id, commercial_item_id, transaction_id, movement_kind, quantity_delta, unit_cost, occurred_at)
    values (new.organization_id, new.product_service_id, new.id, transaction_key, 'purchase', new.quantity, unit_cost, now());
  elsif doc_kind = 'sale' then
    select coalesce(sum(m.quantity_delta), 0) into stock from public.inventory_movements m
    where m.organization_id = new.organization_id and m.product_service_id = new.product_service_id;
    if stock < new.quantity then raise exception 'Estoque insuficiente para concluir esta venda'; end if;
    unit_cost := public.calculate_weighted_average_cost(new.organization_id, new.product_service_id);
    update public.commercial_document_items set unit_cost_snapshot = unit_cost
    where organization_id = new.organization_id and id = new.id;
    update public.financial_transactions set cost_amount = cost_amount + round(unit_cost * new.quantity, 2)
    where organization_id = new.organization_id and id = transaction_key;
    insert into public.inventory_movements (organization_id, product_service_id, commercial_item_id, transaction_id, movement_kind, quantity_delta, unit_cost, occurred_at)
    values (new.organization_id, new.product_service_id, new.id, transaction_key, 'sale', -new.quantity, unit_cost, now());
  end if;
  return new;
end;
$$;
create trigger commercial_item_inventory_movement
  after insert on public.commercial_document_items
  for each row execute function public.record_inventory_movement_from_commercial_item();

create or replace function public.transaction_net_revenue(gross numeric, discounts numeric, taxes numeric, fees numeric)
returns numeric(18,2) language sql immutable
as $$ select greatest(coalesce(gross,0) - coalesce(discounts,0) - coalesce(taxes,0) - coalesce(fees,0), 0)::numeric(18,2) $$;

create or replace function public.investment_roi_percent(target_org uuid, target_investment uuid)
returns numeric(12,4) language sql stable security invoker set search_path = ''
as $$
  select case when capital.applied_amount <= 0 then null else
    ((i.current_value + capital.redemptions + capital.yields - capital.applied_amount - capital.fees) / capital.applied_amount * 100)::numeric(12,4)
  end
  from public.investments i
  cross join lateral (
    select
      coalesce(sum(amount) filter (where event_kind in ('application','contribution')), 0) as applied_amount,
      coalesce(sum(amount) filter (where event_kind = 'redemption'), 0) as redemptions,
      coalesce(sum(amount) filter (where event_kind = 'yield'), 0) as yields,
      coalesce(sum(amount) filter (where event_kind = 'fee'), 0) as fees
    from public.investment_events e where e.organization_id = i.organization_id and e.investment_id = i.id
  ) capital
  where i.organization_id = target_org and i.id = target_investment
$$;
revoke all on function public.investment_roi_percent(uuid, uuid) from public;
grant execute on function public.investment_roi_percent(uuid, uuid) to authenticated;

create or replace function public.normalize_transaction_status()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare settled numeric(18,2);
begin
  if new.status in ('cancelled','reversed') then return new; end if;
  if tg_op = 'INSERT' then settled := 0;
  else settled := public.transaction_settled_amount(old.id); end if;
  new.status := case
    when settled >= new.total_amount then 'settled'::public.transaction_status
    when new.due_date < current_date then 'overdue'::public.transaction_status
    when settled > 0 then 'partially_settled'::public.transaction_status
    else 'pending'::public.transaction_status end;
  return new;
end;
$$;
create trigger financial_transaction_status_normalization
  before insert or update of total_amount, due_date, status on public.financial_transactions
  for each row execute function public.normalize_transaction_status();

create or replace function public.force_created_by_user()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then new.created_by := auth.uid();
  elsif new.created_by is distinct from old.created_by then raise exception 'O autor do registro não pode ser alterado'; end if;
  return new;
end;
$$;
create trigger transaction_created_by_guard
  before insert or update on public.financial_transactions
  for each row execute function public.force_created_by_user();
create trigger settlement_created_by_guard
  before insert or update on public.transaction_settlements
  for each row execute function public.force_created_by_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;

do $$
declare table_name text;
begin
  foreach table_name in array array['organizations','financial_accounts','financial_transactions','products_services','investments','recurring_transactions'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.touch_updated_at()', table_name);
  end loop;
end $$;
