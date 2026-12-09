create or replace function public.set_product_stock_at_date(
  target_organization_id uuid,
  target_product_service_id uuid,
  target_stock_quantity numeric,
  target_occurred_at timestamptz,
  target_use_current_time boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  tracked boolean;
  purchase_cost numeric(18,4);
  adjustment_at timestamptz;
  stock_before numeric(18,4);
  delta numeric(18,4);
  minimum_future_stock numeric(18,4);
  unit_cost numeric(18,4);
  movement record;
  on_hand numeric(18,4) := 0;
  inventory_value numeric(22,8) := 0;
  next_quantity numeric(18,4);
begin
  if target_stock_quantity is null or target_stock_quantity < 0 then
    raise exception 'A quantidade em estoque não pode ser negativa';
  end if;
  if target_occurred_at is null or target_use_current_time is null then
    raise exception 'Data ou modo do ajuste inválido';
  end if;
  if not target_use_current_time and target_occurred_at > clock_timestamp() then
    raise exception 'A data do ajuste não pode estar no futuro';
  end if;

  select p.track_inventory, p.default_purchase_cost
    into tracked, purchase_cost
  from public.products_services p
  where p.organization_id = target_organization_id
    and p.id = target_product_service_id
  for update;

  if not found or not coalesce(tracked, false) then
    raise exception 'Produto não encontrado ou sem controle de estoque';
  end if;

  adjustment_at := case
    when target_use_current_time then clock_timestamp()
    else target_occurred_at
  end;

  select coalesce(sum(m.quantity_delta), 0)::numeric(18,4)
    into stock_before
  from public.inventory_movements m
  where m.organization_id = target_organization_id
    and m.product_service_id = target_product_service_id
    and m.occurred_at <= adjustment_at;

  delta := round(target_stock_quantity - stock_before, 4);
  if delta = 0 then
    return;
  end if;

  select min(future.balance)::numeric(18,4)
    into minimum_future_stock
  from (
    select target_stock_quantity
      + sum(m.quantity_delta) over (
          order by m.occurred_at, m.movement_sequence
          rows between unbounded preceding and current row
        ) as balance
    from public.inventory_movements m
    where m.organization_id = target_organization_id
      and m.product_service_id = target_product_service_id
      and m.occurred_at > adjustment_at
  ) future;

  if coalesce(minimum_future_stock, target_stock_quantity) < 0 then
    raise exception 'O ajuste retroativo deixaria o estoque negativo após a data informada';
  end if;

  if delta > 0 then
    unit_cost := purchase_cost;
  else
    for movement in
      select m.movement_kind, m.quantity_delta, m.unit_cost
      from public.inventory_movements m
      where m.organization_id = target_organization_id
        and m.product_service_id = target_product_service_id
        and m.occurred_at <= adjustment_at
      order by m.occurred_at, m.movement_sequence
    loop
      if movement.quantity_delta > 0 then
        on_hand := on_hand + movement.quantity_delta;
        inventory_value := inventory_value + (movement.quantity_delta * movement.unit_cost);
      else
        next_quantity := on_hand + movement.quantity_delta;
        if next_quantity < 0 then
          raise exception 'O histórico de estoque contém saldo negativo para o produto';
        end if;
        if movement.movement_kind = 'reversal' then
          inventory_value := greatest(0, inventory_value + (movement.quantity_delta * movement.unit_cost));
        elsif next_quantity = 0 then
          inventory_value := 0;
        elsif on_hand > 0 then
          inventory_value := inventory_value * next_quantity / on_hand;
        end if;
        on_hand := next_quantity;
      end if;
    end loop;

    unit_cost := case when on_hand = 0 then 0 else round(inventory_value / on_hand, 4) end;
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
    target_organization_id,
    target_product_service_id,
    null,
    null,
    'adjustment',
    delta,
    unit_cost,
    adjustment_at,
    'Ajuste de estoque por contagem na data informada'
  );
end;
$$;

create or replace function public.set_product_stock_at_date(
  target_organization_id uuid,
  target_product_service_id uuid,
  target_stock_quantity numeric,
  target_occurred_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.set_product_stock_at_date(
    target_organization_id,
    target_product_service_id,
    target_stock_quantity,
    target_occurred_at,
    false
  );
end;
$$;

revoke all on function public.set_product_stock_at_date(uuid, uuid, numeric, timestamptz, boolean) from public;
grant execute on function public.set_product_stock_at_date(uuid, uuid, numeric, timestamptz, boolean) to authenticated;
