create or replace function public.validate_transaction_settlement()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  total_due numeric(18,2);
  settled numeric(18,2);
  refund_total numeric(18,2);
  original_amount numeric(18,2);
  original_kind public.settlement_kind;
  original_transaction uuid;
  original_account uuid;
  already_reversed numeric(18,2);
  operation_type public.transaction_type;
  operation_status public.transaction_status;
  source_id uuid;
  destination_id uuid;
  same_leg_total numeric(18,2);
begin
  if tg_op <> 'INSERT' then
    raise exception 'Liquidações são imutáveis; registre um estorno para corrigir';
  end if;

  select t.total_amount,
         t.transaction_type,
         t.status,
         t.source_account_id,
         t.destination_account_id
    into total_due, operation_type, operation_status, source_id, destination_id
  from public.financial_transactions t
  where t.organization_id = new.organization_id
    and t.id = new.transaction_id
  for update;

  if total_due is null then
    raise exception 'Movimentação não encontrada nesta organização';
  end if;
  if operation_status in ('cancelled','reversed') then
    raise exception 'Não é possível liquidar uma movimentação cancelada ou estornada';
  end if;

  settled := public.transaction_settled_amount(new.transaction_id);
  if operation_type = 'transfer' and new.settlement_kind in ('receipt','payment') then
    if new.settlement_kind = 'payment' and new.account_id <> source_id then
      raise exception 'A saída da transferência deve usar a conta de origem';
    end if;
    if new.settlement_kind = 'receipt' and new.account_id <> destination_id then
      raise exception 'A entrada da transferência deve usar a conta de destino';
    end if;

    select coalesce(sum(s.amount), 0)
      into same_leg_total
    from public.transaction_settlements s
    where s.organization_id = new.organization_id
      and s.transaction_id = new.transaction_id
      and s.settlement_kind = new.settlement_kind;

    if same_leg_total + new.amount > total_due then
      raise exception 'A perna da transferência excede o valor original';
    end if;
  elsif new.settlement_kind in ('receipt','payment') and settled + new.amount > total_due then
    raise exception 'A liquidação excede o valor pendente';
  end if;

  if new.settlement_kind = 'refund' then
    select coalesce(sum(s.amount), 0)
      into refund_total
    from public.transaction_settlements s
    where s.organization_id = new.organization_id
      and s.transaction_id = new.transaction_id
      and s.settlement_kind = 'refund';

    if refund_total + new.amount > settled then
      raise exception 'O estorno excede o valor efetivamente liquidado';
    end if;
  end if;

  if new.settlement_kind = 'reversal' then
    select s.transaction_id, s.account_id, s.settlement_kind, s.amount
      into original_transaction, original_account, original_kind, original_amount
    from public.transaction_settlements s
    where s.organization_id = new.organization_id
      and s.id = new.reverses_settlement_id;

    if original_transaction is distinct from new.transaction_id then
      raise exception 'O estorno deve apontar para uma liquidação da mesma movimentação';
    end if;
    if original_account is distinct from new.account_id then
      raise exception 'O estorno deve usar a conta da liquidação original';
    end if;

    select coalesce(sum(s.amount), 0)
      into already_reversed
    from public.transaction_settlements s
    where s.organization_id = new.organization_id
      and s.reverses_settlement_id = new.reverses_settlement_id
      and s.settlement_kind = 'reversal';

    if already_reversed + new.amount > original_amount then
      raise exception 'O estorno excede a liquidação original';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.record_settled_sale_inventory_movement()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  operation public.financial_transactions%rowtype;
  item record;
  stock numeric(18,4);
  unit_cost numeric(18,4);
begin
  if tg_op <> 'INSERT' then
    return new;
  end if;

  select t.*
    into operation
  from public.financial_transactions t
  where t.organization_id = new.organization_id
    and t.id = new.transaction_id
  for update;

  if not found or operation.transaction_type <> 'sale' then
    return new;
  end if;

  if new.settlement_kind = 'receipt' then
    perform p.id
    from public.commercial_documents cd
    join public.commercial_document_items ci
      on ci.organization_id = cd.organization_id
     and ci.document_id = cd.id
    join public.products_services p
      on p.organization_id = ci.organization_id
     and p.id = ci.product_service_id
    where cd.organization_id = new.organization_id
      and cd.transaction_id = new.transaction_id
      and p.track_inventory
    order by p.id
    for update of p;

    for item in
      select ci.id,
             ci.product_service_id,
             ci.quantity
      from public.commercial_documents cd
      join public.commercial_document_items ci
        on ci.organization_id = cd.organization_id
       and ci.document_id = cd.id
      join public.products_services p
        on p.organization_id = ci.organization_id
       and p.id = ci.product_service_id
      where cd.organization_id = new.organization_id
        and cd.transaction_id = new.transaction_id
        and p.track_inventory
      order by ci.line_number
    loop
      if exists (
        select 1
        from public.inventory_movements m
        where m.organization_id = new.organization_id
          and m.transaction_id = new.transaction_id
          and m.movement_kind = 'sale'
          and m.commercial_item_id = item.id
      ) then
        continue;
      end if;

      select coalesce(sum(m.quantity_delta), 0)
        into stock
      from public.inventory_movements m
      where m.organization_id = new.organization_id
        and m.product_service_id = item.product_service_id;

      if stock < item.quantity then
        raise exception 'Estoque insuficiente para concluir esta venda';
      end if;

      unit_cost := public.calculate_weighted_average_cost(
        new.organization_id,
        item.product_service_id
      );

      update public.commercial_document_items
        set unit_cost_snapshot = unit_cost
      where organization_id = new.organization_id
        and id = item.id;

      update public.financial_transactions
        set cost_amount = cost_amount + round(unit_cost * item.quantity, 2)
      where organization_id = new.organization_id
        and id = new.transaction_id;

      insert into public.inventory_movements (
        organization_id,
        product_service_id,
        commercial_item_id,
        transaction_id,
        movement_kind,
        quantity_delta,
        unit_cost,
        occurred_at,
        notes
      ) values (
        new.organization_id,
        item.product_service_id,
        item.id,
        new.transaction_id,
        'sale',
        -item.quantity,
        unit_cost,
        clock_timestamp(),
        'Saída registrada pela liquidação da venda'
      );
    end loop;

  elsif new.settlement_kind = 'reversal' then
    for item in
      select m.product_service_id,
             m.commercial_item_id,
             m.quantity_delta,
             m.unit_cost
      from public.inventory_movements m
      where m.organization_id = new.organization_id
        and m.transaction_id = new.transaction_id
        and m.movement_kind = 'sale'
    loop
      if exists (
        select 1
        from public.inventory_movements reversal
        where reversal.organization_id = new.organization_id
          and reversal.transaction_id = new.transaction_id
          and reversal.movement_kind = 'reversal'
          and reversal.commercial_item_id is not distinct from item.commercial_item_id
      ) then
        continue;
      end if;

      insert into public.inventory_movements (
        organization_id,
        product_service_id,
        commercial_item_id,
        transaction_id,
        movement_kind,
        quantity_delta,
        unit_cost,
        occurred_at,
        notes
      ) values (
        new.organization_id,
        item.product_service_id,
        item.commercial_item_id,
        new.transaction_id,
        'reversal',
        -item.quantity_delta,
        item.unit_cost,
        clock_timestamp(),
        'Estorno da liquidação da venda'
      );
    end loop;
  end if;

  return new;
end;
$$;

create or replace function public.record_inventory_movement_from_commercial_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  doc_kind public.commercial_kind;
  transaction_key uuid;
  tracked boolean;
  unit_cost numeric(18,4);
begin
  select d.commercial_kind, d.transaction_id
    into doc_kind, transaction_key
  from public.commercial_documents d
  where d.organization_id = new.organization_id
    and d.id = new.document_id;

  select p.track_inventory, p.default_purchase_cost
    into tracked, unit_cost
  from public.products_services p
  where p.organization_id = new.organization_id
    and p.id = new.product_service_id
  for update;

  if not found then
    raise exception 'Produto ou serviço não encontrado nesta organização';
  end if;

  if doc_kind = 'purchase' and coalesce(tracked, false) then
    unit_cost := round(new.line_total / new.quantity, 4);
    insert into public.inventory_movements (
      organization_id,
      product_service_id,
      commercial_item_id,
      transaction_id,
      movement_kind,
      quantity_delta,
      unit_cost,
      occurred_at
    ) values (
      new.organization_id,
      new.product_service_id,
      new.id,
      transaction_key,
      'purchase',
      new.quantity,
      unit_cost,
      clock_timestamp()
    );
  end if;

  return new;
end;
$$;

create or replace function public.validate_inventory_movement_balance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  stock_before numeric(18,4);
begin
  perform p.id
  from public.products_services p
  where p.organization_id = new.organization_id
    and p.id = new.product_service_id
  for update;

  if not found then
    raise exception 'Produto não encontrado nesta organização';
  end if;

  select coalesce(sum(m.quantity_delta), 0)
    into stock_before
  from public.inventory_movements m
  where m.organization_id = new.organization_id
    and m.product_service_id = new.product_service_id;

  if stock_before + new.quantity_delta < 0 then
    raise exception 'A movimentação deixaria o estoque negativo';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_inventory_movement_balance
  on public.inventory_movements;
create trigger validate_inventory_movement_balance
  before insert on public.inventory_movements
  for each row execute function public.validate_inventory_movement_balance();
