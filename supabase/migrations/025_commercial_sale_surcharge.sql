create or replace function public.create_commercial_transaction_with_fee(
  target_organization_id uuid,
  target_transaction_type public.transaction_type,
  target_description text,
  target_transaction_date date,
  target_competence_date date,
  target_due_date date,
  target_category_id uuid,
  target_account_id uuid,
  target_counterparty_name text,
  target_document_number text,
  target_notes text,
  target_items jsonb,
  target_fee_amount numeric
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  operation_id uuid;
begin
  if target_fee_amount is null or target_fee_amount < 0 then
    raise exception 'A taxa adicional deve ser um valor não negativo';
  end if;
  if target_transaction_type <> 'sale' and target_fee_amount <> 0 then
    raise exception 'A taxa adicional só pode ser aplicada a vendas';
  end if;

  operation_id := public.create_commercial_transaction(
    target_organization_id, target_transaction_type, target_description,
    target_transaction_date, target_competence_date, target_due_date,
    target_category_id, target_account_id, target_counterparty_name,
    target_document_number, target_notes, target_items
  );
  if target_fee_amount > 0 then
    update public.financial_transactions
      set fee_amount = target_fee_amount,
          total_amount = total_amount + target_fee_amount
    where organization_id = target_organization_id and id = operation_id;
    if not found then raise exception 'Não foi possível aplicar a taxa adicional à venda'; end if;
  end if;
  return operation_id;
end;
$$;

create or replace function public.replace_pending_commercial_transaction_with_fee(
  target_organization_id uuid,
  target_transaction_id uuid,
  target_transaction_type public.transaction_type,
  target_description text,
  target_transaction_date date,
  target_competence_date date,
  target_due_date date,
  target_category_id uuid,
  target_account_id uuid,
  target_counterparty_name text,
  target_document_number text,
  target_notes text,
  target_items jsonb,
  target_fee_amount numeric
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  replacement_id uuid;
begin
  if target_fee_amount is null or target_fee_amount < 0 then
    raise exception 'A taxa adicional deve ser um valor não negativo';
  end if;
  if target_transaction_type <> 'sale' and target_fee_amount <> 0 then
    raise exception 'A taxa adicional só pode ser aplicada a vendas';
  end if;

  replacement_id := public.replace_pending_commercial_transaction(
    target_organization_id, target_transaction_id, target_transaction_type,
    target_description, target_transaction_date, target_competence_date,
    target_due_date, target_category_id, target_account_id,
    target_counterparty_name, target_document_number, target_notes, target_items
  );
  if target_fee_amount > 0 then
    update public.financial_transactions
      set fee_amount = target_fee_amount,
          total_amount = total_amount + target_fee_amount
    where organization_id = target_organization_id and id = replacement_id;
    if not found then raise exception 'Não foi possível aplicar a taxa adicional à venda'; end if;
  end if;
  return replacement_id;
end;
$$;

revoke all on function public.create_commercial_transaction_with_fee(uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb, numeric) from public;
grant execute on function public.create_commercial_transaction_with_fee(uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb, numeric) to authenticated;
revoke all on function public.replace_pending_commercial_transaction_with_fee(uuid, uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb, numeric) from public;
grant execute on function public.replace_pending_commercial_transaction_with_fee(uuid, uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb, numeric) to authenticated;
