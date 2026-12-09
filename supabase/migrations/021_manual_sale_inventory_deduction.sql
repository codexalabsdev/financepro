create or replace function public.record_settled_sale_inventory_movement()
returns trigger language plpgsql security invoker set search_path = ''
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

drop trigger if exists record_settled_sale_inventory_movement
  on public.transaction_settlements;
create trigger record_settled_sale_inventory_movement
  after insert on public.transaction_settlements
  for each row execute function public.record_settled_sale_inventory_movement();

create or replace function public.record_inventory_movement_from_commercial_item()
returns trigger language plpgsql security invoker set search_path = ''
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
    and p.id = new.product_service_id;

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
