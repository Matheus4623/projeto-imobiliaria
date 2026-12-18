create schema gsi_private;
revoke all on schema gsi_private from public, anon, authenticated;

create type public.finance_option_kind as enum (
  'income_category', 'expense_category', 'cost_center', 'payment_method', 'bank_account'
);

create table public.finance_options (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  kind public.finance_option_kind not null,
  name text not null check (char_length(trim(name)) between 1 and 90),
  active boolean not null default true,
  unique (organization_id, id)
);
create unique index finance_option_name_idx
  on public.finance_options (organization_id, kind, lower(name));

create table public.finance_recurring (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  description text not null check (char_length(trim(description)) between 1 and 200),
  expected_cents bigint not null check (expected_cents between 1 and 9007199254740991),
  category_id uuid not null,
  cost_center_id uuid,
  bank_account_id uuid,
  payment_method_id uuid,
  counterparty text check (char_length(counterparty) <= 120),
  notes text check (char_length(notes) <= 2000),
  due_day smallint not null check (due_day between 1 and 31),
  interval_months smallint not null check (interval_months between 1 and 24),
  start_month date not null check (extract(day from start_month) = 1 and start_month between date '2000-01-01' and date '2099-12-01'),
  end_month date check (extract(day from end_month) = 1 and end_month between start_month and date '2099-12-01'),
  active boolean not null default true,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.finance_options(organization_id, id),
  foreign key (organization_id, cost_center_id) references public.finance_options(organization_id, id),
  foreign key (organization_id, bank_account_id) references public.finance_options(organization_id, id),
  foreign key (organization_id, payment_method_id) references public.finance_options(organization_id, id)
);

create table public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  direction public.cash_direction not null,
  description text not null check (char_length(trim(description)) between 1 and 200),
  expected_cents bigint not null check (expected_cents between 1 and 9007199254740991),
  settled_cents bigint not null default 0 check (settled_cents between 0 and expected_cents),
  due_on date not null check (due_on between date '2000-01-01' and date '2099-12-31'),
  reference_month date not null check (
    extract(day from reference_month) = 1 and reference_month between date '2000-01-01' and date '2099-12-01'
  ),
  category_id uuid not null,
  cost_center_id uuid,
  recurring_id uuid,
  default_bank_id uuid,
  default_method_id uuid,
  counterparty text check (char_length(counterparty) <= 120),
  notes text check (char_length(notes) <= 2000),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancellation_reason text,
  version integer not null default 1 check (version > 0),
  check ((cancelled_at is null and cancellation_reason is null) or
    (cancelled_at is not null and settled_cents = 0 and cancellation_reason is not null
      and char_length(trim(cancellation_reason)) between 3 and 240)),
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.finance_options(organization_id, id),
  foreign key (organization_id, cost_center_id) references public.finance_options(organization_id, id),
  foreign key (organization_id, recurring_id) references public.finance_recurring(organization_id, id),
  foreign key (organization_id, default_bank_id) references public.finance_options(organization_id, id),
  foreign key (organization_id, default_method_id) references public.finance_options(organization_id, id)
);
create index finance_entries_period_idx
  on public.finance_entries (organization_id, direction, reference_month, due_on, id);
create index finance_entries_pending_idx
  on public.finance_entries (organization_id, direction, due_on, id)
  where cancelled_at is null and settled_cents < expected_cents;
create unique index finance_entries_recurring_once_idx
  on public.finance_entries (organization_id, recurring_id, reference_month)
  where recurring_id is not null;

create table public.finance_commands (
  organization_id uuid not null references public.organizations(id),
  request_id uuid not null,
  actor_id uuid not null,
  action text not null,
  payload jsonb not null,
  result jsonb,
  performed_at timestamptz not null default now(),
  primary key (organization_id, request_id)
);

alter table public.cash_movements
  add column finance_entry_id uuid,
  add column bank_account_id uuid,
  add column payment_method_id uuid,
  add column finance_category_id uuid,
  add column finance_cost_center_id uuid,
  add column reverses_id uuid,
  add column reversal_reason text,
  add column recorded_by uuid,
  add constraint cash_movement_entry_fk foreign key (organization_id, finance_entry_id)
    references public.finance_entries(organization_id, id),
  add constraint cash_movement_bank_fk foreign key (organization_id, bank_account_id)
    references public.finance_options(organization_id, id),
  add constraint cash_movement_method_fk foreign key (organization_id, payment_method_id)
    references public.finance_options(organization_id, id),
  add constraint cash_movement_category_fk foreign key (organization_id, finance_category_id)
    references public.finance_options(organization_id, id),
  add constraint cash_movement_cost_center_fk foreign key (organization_id, finance_cost_center_id)
    references public.finance_options(organization_id, id),
  add constraint cash_movement_reversal_fk foreign key (organization_id, reverses_id)
    references public.cash_movements(organization_id, id),
  add constraint cash_movement_finance_fields_check check (
    finance_entry_id is null or
    (bank_account_id is not null and payment_method_id is not null and finance_category_id is not null and recorded_by is not null)
  ),
  add constraint cash_movement_reversal_fields_check check (
    (reverses_id is null and reversal_reason is null) or
    (reverses_id is not null and finance_entry_id is not null
      and reversal_reason is not null and char_length(trim(reversal_reason)) between 3 and 240)
  );
create index cash_movement_entry_idx on public.cash_movements (organization_id, finance_entry_id, occurred_on);
create unique index cash_movement_reversed_once_idx on public.cash_movements (organization_id, reverses_id)
  where reverses_id is not null;

alter table public.finance_options enable row level security;
alter table public.finance_entries enable row level security;
alter table public.finance_recurring enable row level security;
alter table public.finance_commands enable row level security;
revoke all on public.finance_options, public.finance_entries, public.finance_recurring, public.finance_commands
  from public, anon, authenticated;
grant select on public.finance_options, public.finance_entries, public.finance_recurring to authenticated;
create policy member_finance_options on public.finance_options for select to authenticated
  using (exists(select 1 from public.organization_members m where m.organization_id = finance_options.organization_id));
create policy member_finance_entries on public.finance_entries for select to authenticated
  using (exists(select 1 from public.organization_members m where m.organization_id = finance_entries.organization_id));
create policy member_finance_recurring on public.finance_recurring for select to authenticated
  using (exists(select 1 from public.organization_members m where m.organization_id = finance_recurring.organization_id));

create function gsi_private.seed_finance_options(p_org uuid) returns void
language sql set search_path = '' as $$
  insert into public.finance_options (organization_id, kind, name)
  select p_org, kind::public.finance_option_kind, name from (values
    ('income_category', 'Entradas avulsas'), ('income_category', 'Aluguéis'),
    ('income_category', 'Acordos'), ('income_category', 'Primeiro aluguel'),
    ('income_category', 'Aluguéis antecipados'), ('income_category', 'Taxas de boletos compensados'),
    ('income_category', 'Taxas administrativas'), ('income_category', 'Comissões recebidas'),
    ('income_category', 'Reembolsos recebidos'), ('income_category', 'Outras receitas'),
    ('expense_category', 'Despesas fixas Gran Sul'), ('expense_category', 'Despesas variáveis'),
    ('expense_category', 'Despesas avulsas'), ('expense_category', 'Despesas Vanilson'),
    ('expense_category', 'Taxas bancárias'), ('expense_category', 'Guias jurídicas'),
    ('expense_category', 'IPTU'), ('expense_category', 'Corretagens'),
    ('expense_category', 'Comissões'), ('expense_category', 'Repasses aos proprietários'),
    ('expense_category', 'Outras despesas'),
    ('cost_center', 'Gran Sul'), ('cost_center', 'Vanilson'),
    ('payment_method', 'Pix'), ('payment_method', 'Boleto'),
    ('payment_method', 'Transferência'), ('payment_method', 'Dinheiro'),
    ('payment_method', 'Cartão')
  ) as defaults(kind, name)
  on conflict do nothing;
$$;
create function gsi_private.seed_finance_on_org_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform gsi_private.seed_finance_options(new.id);
  return new;
end;
$$;
create trigger seed_finance_on_org_insert after insert on public.organizations
  for each row execute function gsi_private.seed_finance_on_org_insert();
select gsi_private.seed_finance_options(id) from public.organizations;

create function gsi_private.require_finance_option(
  p_org uuid, p_id uuid, p_kind public.finance_option_kind, p_existing uuid default null
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.finance_options
    where organization_id = p_org and id = p_id and kind = p_kind
    and (active or id = p_existing) for share;
  if not found then raise exception 'Opção indisponível para este lançamento.' using errcode = '22023'; end if;
end;
$$;

create function gsi_private.kind_for_direction(p_direction public.cash_direction)
returns public.finance_option_kind language sql immutable set search_path = '' as $$
  select (case when p_direction = 'inflow' then 'income_category' else 'expense_category' end)::public.finance_option_kind;
$$;

create function gsi_private.write_finance_entry(
  p_org uuid, p_actor uuid, p_action text, p_payload jsonb
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_entry public.finance_entries%rowtype;
  v_direction public.cash_direction;
  v_category uuid := (p_payload->>'category_id')::uuid;
  v_center uuid := (p_payload->>'cost_center_id')::uuid;
begin
  if p_action = 'edit' then
    select * into v_entry from public.finance_entries
      where organization_id = p_org and id = (p_payload->>'id')::uuid for update;
    if not found then raise exception 'Lançamento indisponível.' using errcode = 'P0002'; end if;
    if v_entry.cancelled_at is not null then raise exception 'Este lançamento foi cancelado.' using errcode = '22023'; end if;
    if v_entry.version is distinct from (p_payload->>'version')::integer then
      raise exception 'O lançamento mudou. Atualize a página e tente novamente.' using errcode = 'GSI01';
    end if;
    if (p_payload->>'expected_cents')::bigint < v_entry.settled_cents then
      raise exception 'O valor previsto não pode ser menor que o valor confirmado.' using errcode = '22023';
    end if;
  end if;

  v_direction := coalesce(v_entry.direction, (p_payload->>'direction')::public.cash_direction);
  perform gsi_private.require_finance_option(p_org, v_category, gsi_private.kind_for_direction(v_direction), v_entry.category_id);
  if v_center is not null then
    perform gsi_private.require_finance_option(p_org, v_center, 'cost_center', v_entry.cost_center_id);
  end if;

  if p_action = 'create' then
    insert into public.finance_entries (
      organization_id, direction, description, expected_cents, due_on, reference_month,
      category_id, cost_center_id, counterparty, notes, created_by
    ) values (
      p_org, v_direction, trim(p_payload->>'description'), (p_payload->>'expected_cents')::bigint,
      (p_payload->>'due_on')::date, (p_payload->>'reference_month')::date,
      v_category, v_center, nullif(trim(p_payload->>'counterparty'), ''),
      nullif(trim(p_payload->>'notes'), ''), p_actor
    ) returning id into v_entry.id;
  else
    update public.finance_entries set
      description = trim(p_payload->>'description'), expected_cents = (p_payload->>'expected_cents')::bigint,
      due_on = (p_payload->>'due_on')::date, reference_month = (p_payload->>'reference_month')::date,
      category_id = v_category, cost_center_id = v_center,
      counterparty = nullif(trim(p_payload->>'counterparty'), ''), notes = nullif(trim(p_payload->>'notes'), ''),
      version = version + 1
    where organization_id = p_org and id = v_entry.id;
  end if;
  return v_entry.id;
end;
$$;

create function gsi_private.apply_finance_event(
  p_org uuid, p_actor uuid, p_key uuid, p_action text, p_data jsonb
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_entry public.finance_entries%rowtype;
  v_original public.cash_movements%rowtype;
  v_date date := (p_data->>'occurred_on')::date;
  v_amount bigint;
  v_bank uuid;
  v_method uuid;
  v_direction public.cash_direction;
  v_reason text;
begin
  select * into v_entry from public.finance_entries
    where organization_id = p_org and id = (p_data->>'id')::uuid for update;
  if not found then raise exception 'Lançamento indisponível.' using errcode = 'P0002'; end if;
  if v_entry.cancelled_at is not null then raise exception 'Este lançamento foi cancelado.' using errcode = '22023'; end if;

  if p_action = 'cancel' then
    if char_length(trim(coalesce(p_data->>'reason', ''))) not between 3 and 240 then
      raise exception 'Informe um motivo para o cancelamento.' using errcode = '22023';
    end if;
    if v_entry.settled_cents <> 0 then
      raise exception 'Estorne as confirmações antes de cancelar.' using errcode = '22023';
    end if;
    update public.finance_entries set cancelled_at = now(), cancellation_reason = trim(p_data->>'reason'), version = version + 1
      where organization_id = p_org and id = v_entry.id;
    return v_entry.id;
  end if;

  if v_date is null or v_date < date '2000-01-01'
    or v_date > least(date '2099-12-31', (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'Informe uma data de movimentação válida e efetivada.' using errcode = '22023';
  end if;

  if p_action = 'settle' then
    v_amount := (p_data->>'amount_cents')::bigint;
    if v_amount is null or v_amount <= 0 or v_amount > v_entry.expected_cents - v_entry.settled_cents then
      raise exception 'O valor ultrapassa o saldo pendente ou é inválido.' using errcode = '22023';
    end if;
    v_bank := (p_data->>'bank_account_id')::uuid;
    v_method := (p_data->>'payment_method_id')::uuid;
    perform gsi_private.require_finance_option(p_org, v_bank, 'bank_account');
    perform gsi_private.require_finance_option(p_org, v_method, 'payment_method');
    v_direction := v_entry.direction;
  else
    select * into v_original from public.cash_movements
      where organization_id = p_org and finance_entry_id = v_entry.id and reverses_id is null
      and id = (p_data->>'movement_id')::uuid;
    if not found then raise exception 'Confirmação indisponível.' using errcode = 'P0002'; end if;
    if exists(select 1 from public.cash_movements where organization_id = p_org and reverses_id = v_original.id) then
      raise exception 'Esta confirmação já foi estornada.' using errcode = '22023';
    end if;
    if v_date < v_original.occurred_on then
      raise exception 'A data do estorno deve ser igual ou posterior à confirmação.' using errcode = '22023';
    end if;
    v_amount := v_original.amount_cents;
    v_bank := v_original.bank_account_id;
    v_method := v_original.payment_method_id;
    v_direction := case when v_original.direction = 'inflow' then 'outflow' else 'inflow' end;
    v_reason := trim(p_data->>'reason');
  end if;

  insert into public.cash_movements (
    organization_id, direction, amount_cents, occurred_on, description, idempotency_key,
    finance_entry_id, bank_account_id, payment_method_id, finance_category_id, finance_cost_center_id,
    reverses_id, reversal_reason, recorded_by
  ) values (
    p_org, v_direction, v_amount, v_date,
    case when p_action = 'reverse' then 'Estorno · ' || v_original.description else v_entry.description end,
    p_key, v_entry.id, v_bank, v_method,
    case when p_action = 'reverse' then v_original.finance_category_id else v_entry.category_id end,
    case when p_action = 'reverse' then v_original.finance_cost_center_id else v_entry.cost_center_id end,
    v_original.id, v_reason, p_actor
  );
  update public.finance_entries set
    settled_cents = settled_cents + case when p_action = 'reverse' then -v_amount else v_amount end,
    version = version + 1
    where organization_id = p_org and id = v_entry.id;
  return v_entry.id;
end;
$$;

create function gsi_private.generate_finance_recurring(
  p_org uuid, p_actor uuid, p_month date, p_count integer, p_template uuid default null
) returns integer language plpgsql set search_path = '' as $$
declare
  v_inserted integer;
begin
  if p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01' then
    raise exception 'Informe um mês de referência válido.' using errcode = '22023';
  end if;

  with selected as materialized (
    select r.* from public.finance_recurring r
    join public.finance_options c on (c.organization_id, c.id) = (r.organization_id, r.category_id) and c.active
    left join public.finance_options cc on (cc.organization_id, cc.id) = (r.organization_id, r.cost_center_id)
    where r.organization_id = p_org and r.active and (p_template is null or r.id = p_template)
      and (r.cost_center_id is null or cc.active)
    order by r.id for share of r
  ), periods as (
    select day::date as month from generate_series(
      p_month::timestamp,
      least(date '2099-12-01', p_month + (p_count - 1) * interval '1 month'),
      interval '1 month'
    ) as day
  )
  insert into public.finance_entries (
    organization_id, direction, description, expected_cents, due_on, reference_month, category_id,
    cost_center_id, recurring_id, default_bank_id, default_method_id, counterparty, notes, created_by
  )
  select p_org, 'outflow', r.description, r.expected_cents,
    least(p.month + (r.due_day - 1), (p.month + interval '1 month - 1 day')::date),
    p.month, r.category_id, r.cost_center_id, r.id, r.bank_account_id, r.payment_method_id,
    r.counterparty, r.notes, p_actor
  from selected r cross join periods p
  where p.month >= r.start_month and (r.end_month is null or p.month <= r.end_month)
    and (extract(year from p.month)::integer * 12 + extract(month from p.month)::integer
      - extract(year from r.start_month)::integer * 12 - extract(month from r.start_month)::integer) % r.interval_months = 0
  order by r.id, p.month
  on conflict (organization_id, recurring_id, reference_month) where recurring_id is not null do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

create function gsi_private.write_finance_recurring(
  p_org uuid, p_actor uuid, p_action text, p_data jsonb
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_id uuid := (p_data->>'id')::uuid;
  v_recurring public.finance_recurring%rowtype;
  v_category uuid := (p_data->>'category_id')::uuid;
  v_center uuid := (p_data->>'cost_center_id')::uuid;
  v_bank uuid := (p_data->>'bank_account_id')::uuid;
  v_method uuid := (p_data->>'payment_method_id')::uuid;
  v_initial date := (p_data->>'start_month')::date;
  v_this_month date := date_trunc('month', now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_id is not null then
    select * into v_recurring from public.finance_recurring where organization_id = p_org and id = v_id for update;
    if not found then raise exception 'Despesa recorrente indisponível.' using errcode = 'P0002'; end if;
    if v_recurring.version is distinct from (p_data->>'version')::integer then
      raise exception 'A despesa recorrente mudou. Atualize a página.' using errcode = 'GSI01';
    end if;
  end if;

  if p_action = 'recurring_toggle' then
    if v_id is null then raise exception 'Despesa recorrente indisponível.' using errcode = 'P0002'; end if;
    update public.finance_recurring
      set active = (p_data->>'active')::boolean, version = version + 1
      where organization_id = p_org and id = v_id;
    if (p_data->>'active')::boolean then
      perform gsi_private.generate_finance_recurring(p_org, p_actor, greatest(v_this_month, v_recurring.start_month), 12, v_id);
    end if;
    return v_id;
  end if;

  perform gsi_private.require_finance_option(p_org, v_category, 'expense_category', v_recurring.category_id);
  if v_center is not null then perform gsi_private.require_finance_option(p_org, v_center, 'cost_center', v_recurring.cost_center_id); end if;
  if v_bank is not null then perform gsi_private.require_finance_option(p_org, v_bank, 'bank_account', v_recurring.bank_account_id); end if;
  if v_method is not null then perform gsi_private.require_finance_option(p_org, v_method, 'payment_method', v_recurring.payment_method_id); end if;

  if v_id is null then
    insert into public.finance_recurring (
      organization_id, description, expected_cents, category_id, cost_center_id, bank_account_id, payment_method_id,
      counterparty, notes, due_day, interval_months, start_month, end_month
    ) values (
      p_org, trim(p_data->>'description'), (p_data->>'expected_cents')::bigint, v_category, v_center, v_bank, v_method,
      nullif(trim(p_data->>'counterparty'), ''), nullif(trim(p_data->>'notes'), ''), (p_data->>'due_day')::smallint,
      (p_data->>'interval_months')::smallint, v_initial, (p_data->>'end_month')::date
    ) returning id into v_id;
  else
    update public.finance_recurring set
      description = trim(p_data->>'description'), expected_cents = (p_data->>'expected_cents')::bigint,
      category_id = v_category, cost_center_id = v_center, bank_account_id = v_bank, payment_method_id = v_method,
      counterparty = nullif(trim(p_data->>'counterparty'), ''), notes = nullif(trim(p_data->>'notes'), ''),
      due_day = (p_data->>'due_day')::smallint, interval_months = (p_data->>'interval_months')::smallint,
      start_month = v_initial, end_month = (p_data->>'end_month')::date, version = version + 1
    where organization_id = p_org and id = v_id;
  end if;

  perform gsi_private.generate_finance_recurring(p_org, p_actor, greatest(v_this_month, v_initial), 12, v_id);
  return v_id;
end;
$$;

create function public.finance_write(p_org uuid, p_key uuid, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_role public.organization_role;
  v_command public.finance_commands%rowtype;
  v_id uuid;
  v_result jsonb;
begin
  select role into v_role from public.organization_members
    where organization_id = p_org and user_id = v_actor and active for share;
  if v_role is null or v_role = 'viewer' or (p_action like 'option_%' and v_role <> 'admin') then
    raise exception 'Você não tem permissão para esta operação.' using errcode = '42501';
  end if;
  if p_action is null or p_action not in (
    'create', 'edit', 'settle', 'reverse', 'cancel', 'option_save', 'option_toggle',
    'recurring_save', 'recurring_toggle', 'recurring_generate'
  )
    or p_key is null or p_data is null or jsonb_typeof(p_data) <> 'object' or octet_length(p_data::text) > 12000 then
    raise exception 'Operação financeira inválida.' using errcode = '22023';
  end if;

  insert into public.finance_commands (organization_id, request_id, actor_id, action, payload)
    values (p_org, p_key, v_actor, p_action, p_data) on conflict do nothing;
  if not found then
    select * into v_command from public.finance_commands where organization_id = p_org and request_id = p_key;
    if v_command.actor_id <> v_actor or v_command.action <> p_action or v_command.payload <> p_data then
      raise exception 'O identificador já foi usado em outra solicitação.' using errcode = 'GSI02';
    end if;
    return v_command.result;
  end if;

  if p_action in ('create', 'edit') then
    v_id := gsi_private.write_finance_entry(p_org, v_actor, p_action, p_data);
  elsif p_action in ('cancel', 'settle', 'reverse') then
    v_id := gsi_private.apply_finance_event(p_org, v_actor, p_key, p_action, p_data);
  elsif p_action in ('recurring_save', 'recurring_toggle') then
    v_id := gsi_private.write_finance_recurring(p_org, v_actor, p_action, p_data);
  elsif p_action = 'recurring_generate' then
    v_result := jsonb_build_object('count', gsi_private.generate_finance_recurring(p_org, v_actor, (p_data->>'month')::date, 1));
  elsif p_action = 'option_save' and not (p_data ? 'id') then
    insert into public.finance_options (organization_id, kind, name)
      values (p_org, (p_data->>'kind')::public.finance_option_kind, trim(p_data->>'name'))
      returning id into v_id;
  else
    update public.finance_options set
      name = case when p_action = 'option_save' then trim(p_data->>'name') else name end,
      active = case when p_action = 'option_toggle' then (p_data->>'active')::boolean else active end
      where organization_id = p_org and id = (p_data->>'id')::uuid returning id into v_id;
    if not found then raise exception 'Cadastro financeiro indisponível.' using errcode = 'P0002'; end if;
  end if;
  v_result := coalesce(v_result, jsonb_build_object('id', v_id));
  update public.finance_commands set result = v_result where organization_id = p_org and request_id = p_key;
  return v_result;
end;
$$;

create view public.finance_entry_status with (security_invoker = true) as
  select e.*, c.name as category_name, cc.name as cost_center_name,
    case
      when e.cancelled_at is not null then 'cancelled'
      when e.settled_cents = e.expected_cents then 'completed'
      when e.due_on < (now() at time zone 'America/Sao_Paulo')::date then 'overdue'
      when e.settled_cents > 0 then 'partial'
      else 'pending'
    end as status
  from public.finance_entries e
  join public.finance_options c on (c.organization_id, c.id) = (e.organization_id, e.category_id)
  left join public.finance_options cc on (cc.organization_id, cc.id) = (e.organization_id, e.cost_center_id);
revoke all on public.finance_entry_status from public, anon, authenticated;
grant select on public.finance_entry_status to authenticated;

create function public.finance_options_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'active', active)
    order by kind, name, id), '[]'::jsonb)
  from public.finance_options where organization_id = p_org;
$$;

create function public.finance_recurring_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(
    to_jsonb(r) || jsonb_build_object('expected', r.expected_cents::text, 'category_name', o.name)
    order by r.active desc, r.description, r.id
  ), '[]'::jsonb)
  from public.finance_recurring r join public.finance_options o
    on (o.organization_id, o.id) = (r.organization_id, r.category_id)
  where r.organization_id = p_org;
$$;

create function public.finance_list(
  p_org uuid, p_direction public.cash_direction, p_open_only boolean, p_month date,
  p_search text, p_status text, p_category uuid, p_page integer, p_recurring uuid default null
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with filtered as materialized (
    select id, description, category_name, counterparty, due_on, reference_month,
      expected_cents, settled_cents, status
    from public.finance_entry_status
    where organization_id = p_org and direction = p_direction
      and (not p_open_only or (cancelled_at is null and settled_cents < expected_cents))
      and (p_month is null or (case when p_open_only then
        due_on >= p_month and due_on < p_month + interval '1 month' else reference_month = p_month end))
      and (p_status is null or status = p_status)
      and (p_category is null or category_id = p_category)
      and (p_recurring is null or recurring_id = p_recurring)
      and (coalesce(p_search, '') = '' or
        strpos(lower(concat_ws(' ', description, counterparty, category_name)), lower(left(p_search, 100))) > 0)
  ), totals as (
    select count(*) as count,
      coalesce(sum(expected_cents) filter (where status <> 'cancelled'), 0)::text as expected,
      coalesce(sum(settled_cents) filter (where status <> 'cancelled'), 0)::text as settled,
      coalesce(sum(expected_cents - settled_cents) filter (where status <> 'cancelled'), 0)::text as pending
    from filtered
  ), results as (
    select id, description, category_name, counterparty, due_on, reference_month, status,
      expected_cents::text as expected, settled_cents::text as settled
    from filtered order by due_on, id limit 15
    offset ((greatest(1, least(10000, p_page, ceil((select count from totals) / 15.0)::integer)) - 1) * 15)
  )
  select jsonb_build_object(
    'totals', (select to_jsonb(t) from totals t),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.due_on, r.id) from results r), '[]'::jsonb),
    'page', greatest(1, least(10000, p_page, ceil((select count from totals) / 15.0)::integer))
  );
$$;

create function public.finance_detail(p_org uuid, p_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'entry', to_jsonb(e) || jsonb_build_object('expected', e.expected_cents::text, 'settled', e.settled_cents::text),
    'movements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'amount', m.amount_cents::text, 'occurred_on', m.occurred_on, 'direction', m.direction,
        'bank_account', b.name, 'payment_method', pm.name,
        'reverses_id', m.reverses_id, 'reason', m.reversal_reason
      ) order by m.occurred_on desc, m.created_at desc, m.id desc)
      from public.cash_movements m
      join public.finance_options b on (b.organization_id, b.id) = (m.organization_id, m.bank_account_id)
      join public.finance_options pm on (pm.organization_id, pm.id) = (m.organization_id, m.payment_method_id)
      where m.organization_id = e.organization_id and m.finance_entry_id = e.id
    ), '[]'::jsonb)
  ) from public.finance_entry_status e where e.organization_id = p_org and e.id = p_id;
$$;

revoke execute on all functions in schema gsi_private from public, anon, authenticated;
revoke execute on function public.finance_write(uuid, uuid, text, jsonb),
  public.finance_options_list(uuid), public.finance_detail(uuid, uuid), public.finance_recurring_list(uuid),
  public.finance_list(uuid, public.cash_direction, boolean, date, text, text, uuid, integer, uuid)
  from public, anon, authenticated;
grant execute on function public.finance_write(uuid, uuid, text, jsonb),
  public.finance_options_list(uuid), public.finance_detail(uuid, uuid), public.finance_recurring_list(uuid),
  public.finance_list(uuid, public.cash_direction, boolean, date, text, text, uuid, integer, uuid)
  to authenticated;
