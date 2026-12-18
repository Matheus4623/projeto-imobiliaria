create table public.owner_expenses (
  organization_id uuid not null,
  entry_id uuid not null,
  property_id uuid not null,
  owner_id uuid not null,
  request_id uuid not null,
  primary key (organization_id, entry_id),
  unique (organization_id, request_id),
  foreign key (organization_id, entry_id) references public.finance_entries(organization_id, id),
  foreign key (organization_id, property_id) references public.registry_records(organization_id, id),
  foreign key (organization_id, owner_id) references public.registry_records(organization_id, id)
);
create index owner_expenses_property_idx on public.owner_expenses (organization_id, property_id, owner_id);

create table public.owner_expense_deductions (
  organization_id uuid not null,
  payout_entry_id uuid not null,
  expense_entry_id uuid not null,
  amount_cents bigint not null check (amount_cents > 0),
  paid_through date not null,
  primary key (organization_id, payout_entry_id, expense_entry_id),
  foreign key (organization_id, payout_entry_id) references public.lease_payouts(organization_id, entry_id),
  foreign key (organization_id, expense_entry_id) references public.owner_expenses(organization_id, entry_id)
);
create index owner_expense_deductions_expense_idx on public.owner_expense_deductions (organization_id, expense_entry_id);
alter table public.owner_expenses enable row level security;
alter table public.owner_expense_deductions enable row level security;
revoke all on public.owner_expenses, public.owner_expense_deductions from public, anon, authenticated;

alter table public.lease_payouts add column gross_before_expenses bigint
  check (gross_before_expenses between 1 and 9007199254740991);

alter table public.finance_entries add column fully_offset boolean not null default false;
alter table public.finance_entries drop constraint finance_entries_expected_cents_check;
alter table public.finance_entries add constraint finance_entries_expected_cents_check
  check ((expected_cents between 1 and 9007199254740991 and not fully_offset)
    or (expected_cents = 0 and fully_offset and direction = 'outflow'));

create function public.owner_expense_create(p_org uuid, p_property uuid, p_key uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_owner uuid;
  v_entry uuid;
  v_existing public.owner_expenses%rowtype;
  v_payload jsonb;
begin
  if not exists (select 1 from public.organization_members
    where organization_id = p_org and user_id = v_actor and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_key is null or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Confira os dados da despesa.' using errcode = '22023';
  end if;
  select owner_id into v_owner from public.registry_records
    where organization_id = p_org and id = p_property and kind = 'property' for share;
  if not found then raise exception 'Selecione um imóvel da organização.' using errcode = '22023'; end if;

  v_payload := jsonb_build_object(
    'direction', 'outflow', 'description', p_data->>'description', 'expected_cents', p_data->>'expected_cents',
    'due_on', p_data->>'due_on', 'reference_month', p_data->>'reference_month', 'category_id', p_data->>'category_id',
    'counterparty', p_data->>'counterparty', 'notes', p_data->>'notes',
    'owner_expense_property', p_property
  );
  v_entry := (public.finance_write(p_org, p_key, 'create', v_payload)->>'id')::uuid;
  insert into public.owner_expenses (organization_id, entry_id, property_id, owner_id, request_id)
    values (p_org, v_entry, p_property, v_owner, p_key) on conflict (organization_id, request_id) do nothing;
  select * into strict v_existing from public.owner_expenses where organization_id = p_org and request_id = p_key;
  if v_existing.entry_id <> v_entry or v_existing.property_id <> p_property then
    raise exception 'Identificador da operação já utilizado.' using errcode = '22023';
  end if;
  return v_entry;
end;
$$;

create view gsi_private.owner_expense_balances as
  select o.organization_id, o.entry_id, o.property_id, o.owner_id, e.description, e.status,
    e.due_on, e.expected_cents, e.settled_cents,
    coalesce(discounts.amount_cents, 0) as deducted_cents,
    e.settled_cents - coalesce(discounts.amount_cents, 0) as available_cents
  from public.owner_expenses o
  join public.finance_entry_status e on e.organization_id = o.organization_id and e.id = o.entry_id
  left join lateral (
    select sum(d.amount_cents) as amount_cents from public.owner_expense_deductions d
    join public.finance_entries p on p.organization_id = d.organization_id and p.id = d.payout_entry_id
    where d.organization_id = o.organization_id and d.expense_entry_id = o.entry_id and p.cancelled_at is null
  ) discounts on true;

-- Reutiliza as validações e a trilha de auditoria do repasse original.
alter function public.lease_payout_create(uuid, uuid, uuid, jsonb) set schema gsi_private;
revoke execute on function gsi_private.lease_payout_create(uuid, uuid, uuid, jsonb) from public, anon, authenticated;

create function public.lease_payout_create(p_org uuid, p_source uuid, p_key uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_expenses jsonb := coalesce(p_data->'deductions', '{}'::jsonb);
  v_gross bigint := (p_data->>'expected_cents')::bigint;
  v_due date := (p_data->>'due_on')::date;
  v_owner uuid;
  v_property uuid;
  v_prior uuid;
  v_id uuid;
  v_expense record;
  v_available numeric;
  v_total numeric := 0;
  v_net bigint;
  v_paid_through date;
  v_offsets jsonb := '{}'::jsonb;
  v_payload jsonb;
begin
  if not exists (select 1 from public.organization_members
    where organization_id = p_org and user_id = v_actor and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_expenses) <> 'object' or octet_length(v_expenses::text) > 4500 then
    raise exception 'Confira as despesas selecionadas.' using errcode = '22023';
  end if;

  -- A mesma entrada é travada pelo fluxo de estorno e pelo repasse original.
  select r.owner_id, r.property_id into v_owner, v_property
    from public.cash_movements m
    join public.finance_entries e on e.organization_id = m.organization_id and e.id = m.finance_entry_id
    join public.lease_forecasts f on f.organization_id = e.organization_id and f.entry_id = e.id
    join public.registry_records r on r.organization_id = f.organization_id and r.id = f.lease_id
    where m.organization_id = p_org and m.id = p_source and m.direction = 'inflow' and m.reverses_id is null
    for update of e;
  if not found then raise exception 'Selecione um recebimento de aluguel confirmado.' using errcode = '22023'; end if;
  select p.entry_id into v_prior from public.lease_payouts p
    join public.finance_commands c on c.organization_id = p.organization_id and c.request_id = p.request_id
    where p.organization_id = p_org and p.request_id = p_key and p.source_movement_id = p_source
      and c.actor_id = v_actor
      and coalesce(p.gross_before_expenses::text, c.payload->>'expected_cents') = v_gross::text
      and c.payload->>'due_on' = v_due::text and c.payload->>'category_id' = (p_data->>'category_id')::uuid::text
      and coalesce((select jsonb_object_agg(d.expense_entry_id, d.amount_cents::text)
        from public.owner_expense_deductions d where d.organization_id = p_org and d.payout_entry_id = p.entry_id), '{}'::jsonb) = v_expenses;
  if found then return v_prior; end if;
  if exists (select 1 from public.finance_commands where organization_id = p_org and request_id = p_key) then
    raise exception 'Identificador da operação já utilizado.' using errcode = '22023';
  end if;
  if v_expenses = '{}'::jsonb then
    return gsi_private.lease_payout_create(p_org, p_source, p_key, p_data);
  end if;

  -- Ordena os bloqueios para que repasses concorrentes vejam o mesmo saldo.
  for v_expense in select key::uuid as id, value::bigint as amount from jsonb_each_text(v_expenses) order by key::uuid loop
    if v_offsets ? v_expense.id::text or v_expense.amount is null or v_expense.amount <= 0 then
      raise exception 'Informe valores positivos para despesas distintas.' using errcode = '22023';
    end if;
    perform 1 from public.finance_entries e join public.owner_expenses o
      on o.organization_id = e.organization_id and o.entry_id = e.id
      where e.organization_id = p_org and e.id = v_expense.id and e.cancelled_at is null
        and o.owner_id = v_owner and o.property_id = v_property for update of e;
    if not found then raise exception 'A despesa precisa pertencer ao proprietário e ao imóvel deste aluguel.' using errcode = '22023'; end if;
    select available_cents into strict v_available from gsi_private.owner_expense_balances
      where organization_id = p_org and entry_id = v_expense.id;
    if v_expense.amount > v_available then
      raise exception 'O desconto ultrapassa o saldo pago e disponível da despesa.' using errcode = '22023';
    end if;
    select max(m.occurred_on) into v_paid_through from public.cash_movements m
      where m.organization_id = p_org and m.finance_entry_id = v_expense.id and m.reverses_id is null
      and not exists (select 1 from public.cash_movements r where r.organization_id = p_org and r.reverses_id = m.id);
    if v_paid_through is null or v_due < v_paid_through then
      raise exception 'O vencimento do repasse deve ser igual ou posterior ao pagamento da despesa.' using errcode = '22023';
    end if;
    v_offsets := v_offsets || jsonb_build_object(v_expense.id, v_paid_through);
    v_total := v_total + v_expense.amount;
  end loop;
  if v_gross is null or v_total > v_gross then
    raise exception 'A soma dos descontos ultrapassa o valor bruto do repasse.' using errcode = '22023';
  end if;
  if v_gross > (select amount_cents from public.cash_movements where organization_id = p_org and id = p_source) then
    raise exception 'O valor bruto do repasse ultrapassa o recebido.' using errcode = '22023';
  end if;
  v_net := v_gross - v_total;
  v_payload := p_data || jsonb_build_object('expected_cents', (case when v_net = 0 then v_gross else v_net end)::text);
  v_id := gsi_private.lease_payout_create(p_org, p_source, p_key, v_payload);
  update public.lease_payouts set gross_before_expenses = v_gross where organization_id = p_org and entry_id = v_id;
  insert into public.owner_expense_deductions (organization_id, payout_entry_id, expense_entry_id, amount_cents, paid_through)
    select p_org, v_id, key::uuid, value::bigint, (v_offsets->>(key::uuid::text))::date from jsonb_each_text(v_expenses);
  if v_net = 0 then
    update public.finance_entries set expected_cents = 0, fully_offset = true
      where organization_id = p_org and id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function gsi_private.guard_lease_payout_edit()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_received_on date;
begin
  select m.occurred_on into v_received_on from public.lease_payouts p
    join public.cash_movements m on m.organization_id = p.organization_id and m.id = p.source_movement_id
    where p.organization_id = old.organization_id and p.entry_id = old.id;
  if not found then return new; end if;
  if new.fully_offset and not old.fully_offset and new.expected_cents = 0 and exists (
    select 1 from public.owner_expense_deductions where organization_id = old.organization_id and payout_entry_id = old.id
  ) then return new; end if;
  if (new.expected_cents, new.counterparty, new.category_id, new.reference_month)
      is distinct from (old.expected_cents, old.counterparty, old.category_id, old.reference_month) then
    raise exception 'Cancele a previsão de repasse e registre outra para corrigir o valor, o beneficiário, a categoria ou a competência.' using errcode = '22023';
  end if;
  if new.due_on < v_received_on or exists (
    select 1 from public.owner_expense_deductions where organization_id = old.organization_id
      and payout_entry_id = old.id and paid_through > new.due_on
  ) then
    raise exception 'O vencimento do repasse deve respeitar as datas do recebimento e do pagamento da despesa.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create function gsi_private.check_owner_expense_movements()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.reverses_id is not null and exists (
    select 1 from public.owner_expense_deductions d
    join public.finance_entries p on p.organization_id = d.organization_id and p.id = d.payout_entry_id
    where d.organization_id = new.organization_id and d.expense_entry_id = new.finance_entry_id and p.cancelled_at is null
  ) then
    raise exception 'Cancele o repasse que usa esta despesa antes de estornar o pagamento. Se o repasse foi pago, estorne seu pagamento primeiro.' using errcode = '22023';
  end if;
  if new.reverses_id is null and exists (
    select 1 from public.owner_expense_deductions where organization_id = new.organization_id
      and payout_entry_id = new.finance_entry_id and paid_through > new.occurred_on
  ) then
    raise exception 'O repasse deve ser pago na data de pagamento da despesa ou depois dela.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger owner_expense_movement_guard before insert on public.cash_movements
for each row execute function gsi_private.check_owner_expense_movements();

create function public.owner_expense_properties(p_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'owner', owner.name, 'owner_id', owner.id)
    order by lower(r.name), r.id), '[]'::jsonb)
  from public.registry_records r
  join public.registry_records owner on owner.organization_id = r.organization_id and owner.id = r.owner_id
  where r.organization_id = p_org and r.kind = 'property'
  and exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid()
    and active and role in ('admin', 'finance'));
$$;

create function public.owner_expense_list(p_org uuid, p_query text, p_owner uuid, p_property uuid, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  return (
    with matched as (
      select b.*, r.name as property, owner.name as owner
      from gsi_private.owner_expense_balances b
      join public.registry_records r on r.organization_id = b.organization_id and r.id = b.property_id
      join public.registry_records owner on owner.organization_id = b.organization_id and owner.id = b.owner_id
      where b.organization_id = p_org and (p_owner is null or b.owner_id = p_owner)
        and (p_property is null or b.property_id = p_property)
        and strpos(lower(concat_ws(' ', b.description, owner.name, r.name)), lower(left(coalesce(p_query, ''), 120))) > 0
    ), page as (
      select entry_id, property, owner, description, status, due_on, expected_cents::text,
        settled_cents::text, deducted_cents::text, available_cents::text
      from matched order by due_on desc, entry_id limit 15 offset (greatest(1, least(coalesce(p_page, 1), 100000)) - 1) * 15
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(page) order by due_on desc, entry_id) from page), '[]'),
      'count', (select count(*) from matched),
      'paid', (select coalesce(sum(settled_cents), 0)::text from matched),
      'deducted', (select coalesce(sum(deducted_cents), 0)::text from matched),
      'remaining', (select coalesce(sum(available_cents), 0)::text from matched)
    )
  );
end;
$$;

create function public.owner_expense_context(p_org uuid, p_entry uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'expense', (select jsonb_build_object('owner', o.name, 'owner_id', b.owner_id, 'property', r.name, 'property_id', b.property_id,
      'deducted', b.deducted_cents::text, 'remaining', b.available_cents::text)
      from gsi_private.owner_expense_balances b
      join public.registry_records o on o.organization_id = b.organization_id and o.id = b.owner_id
      join public.registry_records r on r.organization_id = b.organization_id and r.id = b.property_id
      where b.organization_id = p_org and b.entry_id = p_entry),
    'available', coalesce((select jsonb_agg(jsonb_build_object('id', b.entry_id, 'description', b.description,
        'amount', b.available_cents::text) order by b.due_on, b.entry_id)
      from public.lease_forecasts f
      join public.registry_records r on r.organization_id = f.organization_id and r.id = f.lease_id
      join gsi_private.owner_expense_balances b on b.organization_id = f.organization_id
        and b.owner_id = r.owner_id and b.property_id = r.property_id and b.available_cents > 0
      where f.organization_id = p_org and f.entry_id = p_entry), '[]'::jsonb),
    'deductions', coalesce((select jsonb_agg(jsonb_build_object('id', d.expense_entry_id, 'description', e.description,
        'amount', d.amount_cents::text) order by e.description, e.id)
      from public.owner_expense_deductions d
      join public.finance_entries e on e.organization_id = d.organization_id and e.id = d.expense_entry_id
      where d.organization_id = p_org and d.payout_entry_id = p_entry), '[]'::jsonb)
  ) where exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active);
$$;

revoke execute on function public.owner_expense_create(uuid, uuid, uuid, jsonb),
  public.owner_expense_properties(uuid), public.owner_expense_list(uuid, text, uuid, uuid, integer),
  public.owner_expense_context(uuid, uuid), public.lease_payout_create(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.owner_expense_create(uuid, uuid, uuid, jsonb),
  public.owner_expense_properties(uuid), public.owner_expense_list(uuid, text, uuid, uuid, integer),
  public.owner_expense_context(uuid, uuid), public.lease_payout_create(uuid, uuid, uuid, jsonb) to authenticated;
