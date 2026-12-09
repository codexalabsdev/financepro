alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
create policy organizations_member_select on public.organizations for select to authenticated using (public.is_organization_member(id));
create policy organizations_manager_update on public.organizations for update to authenticated using (public.has_organization_role(id, array['owner','admin'])) with check (public.has_organization_role(id, array['owner','admin']));
create policy organization_members_member_select on public.organization_members for select to authenticated using (public.is_organization_member(organization_id));

-- Todas as entidades abaixo carregam organization_id e usam o mesmo predicado de isolamento.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'financial_accounts','financial_categories','payment_methods','financial_transactions',
    'transaction_settlements','products_services','product_price_history','commercial_documents','commercial_document_items',
    'inventory_movements','investments','investment_events','recurring_transactions',
    'recurring_transaction_occurrences'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('create policy organization_member_select on public.%I for select to authenticated using (public.is_organization_member(organization_id))', table_name);
    execute format('create policy organization_editor_insert on public.%I for insert to authenticated with check (public.has_organization_role(organization_id, array[''owner'',''admin'',''editor'']))', table_name);
    execute format('create policy organization_editor_update on public.%I for update to authenticated using (public.has_organization_role(organization_id, array[''owner'',''admin'',''editor''])) with check (public.has_organization_role(organization_id, array[''owner'',''admin'',''editor'']))', table_name);
    execute format('create policy organization_manager_delete on public.%I for delete to authenticated using (public.has_organization_role(organization_id, array[''owner'',''admin'']))', table_name);
  end loop;
end $$;

revoke all on
  public.organizations, public.organization_members, public.financial_accounts,
  public.financial_categories, public.payment_methods, public.financial_transactions,
  public.transaction_settlements, public.products_services, public.product_price_history,
  public.commercial_documents, public.commercial_document_items, public.inventory_movements,
  public.investments, public.investment_events, public.recurring_transactions,
  public.recurring_transaction_occurrences, public.financial_transaction_report,
  public.financial_account_balances
from anon;
grant select, insert, update, delete on
  public.financial_accounts, public.financial_categories, public.payment_methods,
  public.financial_transactions, public.products_services, public.product_price_history,
  public.commercial_documents, public.commercial_document_items, public.inventory_movements,
  public.investments, public.investment_events, public.recurring_transactions,
  public.recurring_transaction_occurrences to authenticated;
grant select, insert on public.transaction_settlements to authenticated;
grant select on public.organizations, public.organization_members to authenticated;
grant update on public.organizations to authenticated;
