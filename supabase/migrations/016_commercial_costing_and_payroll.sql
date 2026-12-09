alter table public.inventory_movements
  add column movement_sequence bigint generated always as identity;

create index inventory_movements_cost_order_idx
  on public.inventory_movements (organization_id, product_service_id, occurred_at, movement_sequence);

alter table public.financial_transactions
  add column replaced_by_transaction_id uuid;

alter table public.financial_transactions
  add constraint financial_transactions_replaced_by_fk
  foreign key (organization_id, replaced_by_transaction_id)
  references public.financial_transactions (organization_id, id)
  on delete restrict;

alter table public.commercial_document_items
  add column line_number integer;

with ordered_items as (
  select id, row_number() over (partition by organization_id, document_id order by created_at, id)::integer as line_number
  from public.commercial_document_items
)
update public.commercial_document_items i
set line_number = ordered_items.line_number
from ordered_items
where i.id = ordered_items.id;

alter table public.commercial_document_items
  alter column line_number set not null,
  add constraint commercial_document_items_line_number_check check (line_number > 0),
  add constraint commercial_document_items_line_number_unique unique (organization_id, document_id, line_number);

create or replace function public.calculate_weighted_average_cost(target_org uuid, target_product uuid)
returns numeric(18,4) language plpgsql stable security invoker set search_path = ''
as $$
declare movement record; on_hand numeric(18,4) := 0; inventory_value numeric(22,8) := 0; next_quantity numeric(18,4);
begin
  for movement in
    select movement_kind, quantity_delta, unit_cost
    from public.inventory_movements
    where organization_id = target_org and product_service_id = target_product
    order by occurred_at, movement_sequence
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

  if on_hand = 0 then return 0; end if;
  return round(inventory_value / on_hand, 4)::numeric(18,4);
end;
$$;

create or replace function public.record_inventory_movement_from_commercial_item()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  doc_kind public.commercial_kind;
  transaction_key uuid;
  tracked boolean;
  stock numeric(18,4);
  unit_cost numeric(18,4);
begin
  select d.commercial_kind, d.transaction_id
    into doc_kind, transaction_key
  from public.commercial_documents d
  where d.organization_id = new.organization_id and d.id = new.document_id;

  select p.track_inventory, p.default_purchase_cost
    into tracked, unit_cost
  from public.products_services p
  where p.organization_id = new.organization_id and p.id = new.product_service_id;
  if not found then raise exception 'Produto ou serviço não encontrado nesta organização'; end if;

  if doc_kind = 'purchase' then
    if coalesce(tracked, false) then
      unit_cost := round(new.line_total / new.quantity, 4);
      insert into public.inventory_movements
        (organization_id, product_service_id, commercial_item_id, transaction_id, movement_kind, quantity_delta, unit_cost, occurred_at)
      values
        (new.organization_id, new.product_service_id, new.id, transaction_key, 'purchase', new.quantity, unit_cost, clock_timestamp());
    end if;
    return new;
  end if;

  if doc_kind = 'sale' then
    if coalesce(tracked, false) then
      select coalesce(sum(m.quantity_delta), 0)
        into stock
      from public.inventory_movements m
      where m.organization_id = new.organization_id and m.product_service_id = new.product_service_id;
      if stock < new.quantity then raise exception 'Estoque insuficiente para concluir esta venda'; end if;
      unit_cost := public.calculate_weighted_average_cost(new.organization_id, new.product_service_id);
    end if;

    update public.commercial_document_items
      set unit_cost_snapshot = unit_cost
    where organization_id = new.organization_id and id = new.id;

    update public.financial_transactions
      set cost_amount = cost_amount + round(unit_cost * new.quantity, 2)
    where organization_id = new.organization_id and id = transaction_key;

    if coalesce(tracked, false) then
      insert into public.inventory_movements
        (organization_id, product_service_id, commercial_item_id, transaction_id, movement_kind, quantity_delta, unit_cost, occurred_at)
      values
        (new.organization_id, new.product_service_id, new.id, transaction_key, 'sale', -new.quantity, unit_cost, clock_timestamp());
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.create_commercial_transaction(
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
  target_items jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  operation_id uuid;
  document_id uuid;
  item jsonb;
  product_id uuid;
  product_name text;
  item_description text;
  quantity numeric(18,4);
  unit_price numeric(18,4);
  discount numeric(18,2);
  tax numeric(18,2);
  item_gross numeric(18,2);
  item_total numeric(18,2);
  item_number integer := 0;
  gross_total numeric(18,2) := 0;
  discount_total numeric(18,2) := 0;
  tax_total numeric(18,2) := 0;
  total numeric(18,2);
begin
  if target_transaction_type is null or target_transaction_type not in ('purchase', 'sale') then
    raise exception 'Tipo de operação comercial inválido';
  end if;
  if target_organization_id is null or not public.has_organization_role(target_organization_id, array['owner','admin','editor']) then
    raise exception 'Sem permissão para registrar operações nesta organização';
  end if;
  if length(trim(coalesce(target_description, ''))) not between 1 and 240 then
    raise exception 'Informe uma descrição de até 240 caracteres';
  end if;
  if target_items is null or jsonb_typeof(target_items) is distinct from 'array' then
    raise exception 'Inclua pelo menos um item na operação';
  end if;
  if jsonb_array_length(target_items) = 0 then
    raise exception 'Inclua pelo menos um item na operação';
  end if;

  for item in select value from jsonb_array_elements(target_items)
  loop
    product_id := nullif(item ->> 'product_service_id', '')::uuid;
    quantity := nullif(item ->> 'quantity', '')::numeric;
    unit_price := nullif(item ->> 'unit_price', '')::numeric;
    discount := coalesce(nullif(item ->> 'discount_amount', '')::numeric, 0);
    tax := coalesce(nullif(item ->> 'tax_amount', '')::numeric, 0);
    if product_id is null or quantity is null or quantity <= 0 or unit_price is null or unit_price < 0 or discount < 0 or tax < 0 then
      raise exception 'Confira produto, quantidade, preço, desconto e imposto de cada item';
    end if;
    select p.name into product_name
    from public.products_services p
    where p.organization_id = target_organization_id and p.id = product_id and p.is_active;
    if not found then raise exception 'Produto ou serviço inexistente ou inativo'; end if;
    if target_transaction_type = 'purchase' and not exists (
      select 1 from public.products_services p
      where p.organization_id = target_organization_id and p.id = product_id and p.kind = 'product'
    ) then
      raise exception 'Compras de estoque devem usar itens cadastrados como produto';
    end if;
    item_gross := round(quantity * unit_price, 2);
    item_total := item_gross - discount + tax;
    if discount > item_gross or item_total < 0 then
      raise exception 'O desconto não pode superar o valor bruto do item';
    end if;
    gross_total := gross_total + item_gross;
    discount_total := discount_total + discount;
    tax_total := tax_total + tax;
  end loop;

  total := gross_total - discount_total + tax_total;
  if total <= 0 then raise exception 'O total da operação deve ser maior que zero'; end if;

  insert into public.financial_transactions (
    organization_id, transaction_type, status, description, category_id, account_id,
    transaction_date, competence_date, due_date, gross_amount, discount_amount,
    tax_amount, fee_amount, total_amount, notes
  ) values (
    target_organization_id, target_transaction_type, 'pending', trim(target_description),
    target_category_id, target_account_id, target_transaction_date, target_competence_date,
    target_due_date, gross_total, discount_total, tax_total, 0, total, nullif(trim(target_notes), '')
  ) returning id into operation_id;

  insert into public.commercial_documents (
    organization_id, transaction_id, commercial_kind, counterparty_name, document_number, issued_at
  ) values (
    target_organization_id, operation_id, target_transaction_type::text::public.commercial_kind,
    nullif(trim(target_counterparty_name), ''), nullif(trim(target_document_number), ''), target_transaction_date
  ) returning id into document_id;

  item_number := 0;
  for item in select value from jsonb_array_elements(target_items)
  loop
    item_number := item_number + 1;
    product_id := nullif(item ->> 'product_service_id', '')::uuid;
    quantity := nullif(item ->> 'quantity', '')::numeric;
    unit_price := nullif(item ->> 'unit_price', '')::numeric;
    discount := coalesce(nullif(item ->> 'discount_amount', '')::numeric, 0);
    tax := coalesce(nullif(item ->> 'tax_amount', '')::numeric, 0);
    select p.name into product_name
    from public.products_services p
    where p.organization_id = target_organization_id and p.id = product_id;
    item_description := coalesce(nullif(trim(item ->> 'description'), ''), product_name);
    item_gross := round(quantity * unit_price, 2);
    item_total := item_gross - discount + tax;

    insert into public.commercial_document_items (
      organization_id, document_id, line_number, product_service_id, description, quantity,
      unit_price, discount_amount, tax_amount, line_total
    ) values (
      target_organization_id, document_id, item_number, product_id, item_description,
      quantity, unit_price, discount, tax, item_total
    );
  end loop;

  return operation_id;
end;
$$;

create or replace function public.replace_pending_commercial_transaction(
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
  target_items jsonb
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  original record;
  movement record;
  later_movement_exists boolean;
  replacement_id uuid;
begin
  if not public.has_organization_role(target_organization_id, array['owner','admin','editor']) then
    raise exception 'Sem permissão para editar operações nesta organização';
  end if;
  select t.id, t.status, t.transaction_type
    into original
  from public.financial_transactions t
  where t.organization_id = target_organization_id and t.id = target_transaction_id
    and t.deleted_at is null
  for update;
  if not found or original.status in ('cancelled','reversed') then
    raise exception 'A operação não está disponível para edição';
  end if;
  if original.transaction_type not in ('purchase','sale') or target_transaction_type <> original.transaction_type then
    raise exception 'O tipo de uma operação comercial não pode ser alterado';
  end if;
  if public.transaction_settled_amount(target_transaction_id) <> 0 then
    raise exception 'Estorne as liquidações antes de corrigir esta operação';
  end if;
  if not exists (
    select 1 from public.commercial_documents d
    where d.organization_id = target_organization_id and d.transaction_id = target_transaction_id
  ) then raise exception 'Documento comercial não encontrado'; end if;

  for movement in
    select m.id, m.product_service_id, m.commercial_item_id, m.quantity_delta, m.unit_cost, m.movement_sequence
    from public.inventory_movements m
    where m.organization_id = target_organization_id and m.transaction_id = target_transaction_id
  loop
    select exists (
      select 1 from public.inventory_movements later
      where later.organization_id = target_organization_id
        and later.product_service_id = movement.product_service_id
        and later.movement_sequence > movement.movement_sequence
        and later.transaction_id is distinct from target_transaction_id
    ) into later_movement_exists;
    if later_movement_exists then
      raise exception 'Não é seguro editar: há movimentações posteriores deste produto. Revise o histórico de estoque antes de corrigir esta operação.';
    end if;
    insert into public.inventory_movements (
      organization_id, product_service_id, commercial_item_id, transaction_id,
      movement_kind, quantity_delta, unit_cost, occurred_at, notes
    ) values (
      target_organization_id, movement.product_service_id, movement.commercial_item_id,
      target_transaction_id, 'reversal', -movement.quantity_delta, movement.unit_cost,
      clock_timestamp(), 'Reversão da edição da operação comercial'
    );
  end loop;

  update public.financial_transactions
    set status = 'cancelled'
  where organization_id = target_organization_id and id = target_transaction_id;

  replacement_id := public.create_commercial_transaction(
    target_organization_id, target_transaction_type, target_description,
    target_transaction_date, target_competence_date, target_due_date,
    target_category_id, target_account_id, target_counterparty_name,
    target_document_number, target_notes, target_items
  );
  update public.financial_transactions
    set replaced_by_transaction_id = replacement_id
  where organization_id = target_organization_id and id = target_transaction_id;
  return replacement_id;
end;
$$;

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 180),
  job_title text,
  monthly_salary numeric(18,2) not null default 0 check (monthly_salary >= 0),
  hire_date date,
  payment_day smallint not null default 5 check (payment_day between 1 and 28),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);

create table public.employee_payroll_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null,
  financial_transaction_id uuid not null,
  period_start date not null check (extract(day from period_start) = 1),
  base_amount numeric(18,2) not null check (base_amount >= 0),
  additions numeric(18,2) not null default 0 check (additions >= 0),
  deductions numeric(18,2) not null default 0 check (deductions >= 0),
  net_amount numeric(18,2) not null check (net_amount > 0),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, employee_id, period_start),
  foreign key (organization_id, employee_id) references public.employees(organization_id, id) on delete restrict,
  foreign key (organization_id, financial_transaction_id) references public.financial_transactions(organization_id, id) on delete restrict
);

create index employee_payroll_records_period_idx
  on public.employee_payroll_records (organization_id, period_start desc);

alter table public.employees enable row level security;
create policy employees_member_select on public.employees
  for select to authenticated using (public.is_organization_member(organization_id));
create policy employees_editor_insert on public.employees
  for insert to authenticated with check (public.has_organization_role(organization_id, array['owner','admin','editor']));
create policy employees_editor_update on public.employees
  for update to authenticated using (public.has_organization_role(organization_id, array['owner','admin','editor']))
  with check (public.has_organization_role(organization_id, array['owner','admin','editor']));
create policy employees_manager_delete on public.employees
  for delete to authenticated using (public.has_organization_role(organization_id, array['owner','admin']));

alter table public.employee_payroll_records enable row level security;
create policy payroll_member_select on public.employee_payroll_records
  for select to authenticated using (public.is_organization_member(organization_id));

grant select, insert, update, delete on public.employees to authenticated;
grant select on public.employee_payroll_records to authenticated;
revoke all on public.employees, public.employee_payroll_records from anon;

create trigger employees_set_updated_at
  before update on public.employees
  for each row execute function public.touch_updated_at();

create or replace function public.create_employee_payroll_transaction(
  target_organization_id uuid,
  target_employee_id uuid,
  target_period date,
  target_additions numeric,
  target_deductions numeric,
  target_account_id uuid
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
      and p.employee_id = target_employee_id and p.period_start = period_start
  ) then raise exception 'Já existe um lançamento de salário para este funcionário neste mês'; end if;

  payroll_total := employee_row.monthly_salary + coalesce(target_additions, 0) - coalesce(target_deductions, 0);
  if payroll_total <= 0 then raise exception 'O salário líquido deve ser maior que zero'; end if;
  payment_date := period_start + (employee_row.payment_day - 1);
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

create or replace function public.reverse_transaction_settlements(
  target_organization_id uuid,
  target_transaction_id uuid
)
returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  original record;
  already_reversed numeric(18,2);
  reversal_count integer := 0;
begin
  if not public.has_organization_role(target_organization_id, array['owner','admin','editor']) then
    raise exception 'Sem permissão para estornar liquidações nesta organização';
  end if;
  perform 1 from public.financial_transactions t
  where t.organization_id = target_organization_id and t.id = target_transaction_id
    and t.deleted_at is null and t.status not in ('cancelled','reversed')
  for update;
  if not found then raise exception 'Movimentação não encontrada ou indisponível'; end if;

  for original in
    select s.id, s.account_id, s.settlement_kind, s.amount, s.settled_at
    from public.transaction_settlements s
    where s.organization_id = target_organization_id
      and s.transaction_id = target_transaction_id
      and s.settlement_kind in ('receipt','payment','refund')
    order by s.settled_at, s.id
  loop
    select coalesce(sum(r.amount), 0) into already_reversed
    from public.transaction_settlements r
    where r.organization_id = target_organization_id
      and r.reverses_settlement_id = original.id
      and r.settlement_kind = 'reversal';
    if original.amount > already_reversed then
      insert into public.transaction_settlements (
        organization_id, transaction_id, account_id, settlement_kind,
        amount, settled_at, reverses_settlement_id
      ) values (
        target_organization_id, target_transaction_id, original.account_id, 'reversal',
        original.amount - already_reversed, clock_timestamp(), original.id
      );
      reversal_count := reversal_count + 1;
    end if;
  end loop;
  if reversal_count = 0 then raise exception 'Não há liquidações disponíveis para estorno'; end if;
  return reversal_count;
end;
$$;

revoke all on function public.create_commercial_transaction(uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb) from public;
grant execute on function public.create_commercial_transaction(uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb) to authenticated;
revoke all on function public.replace_pending_commercial_transaction(uuid, uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb) from public;
grant execute on function public.replace_pending_commercial_transaction(uuid, uuid, public.transaction_type, text, date, date, date, uuid, uuid, text, text, text, jsonb) to authenticated;
revoke all on function public.create_employee_payroll_transaction(uuid, uuid, date, numeric, numeric, uuid) from public;
grant execute on function public.create_employee_payroll_transaction(uuid, uuid, date, numeric, numeric, uuid) to authenticated;
revoke all on function public.reverse_transaction_settlements(uuid, uuid) from public;
grant execute on function public.reverse_transaction_settlements(uuid, uuid) to authenticated;
