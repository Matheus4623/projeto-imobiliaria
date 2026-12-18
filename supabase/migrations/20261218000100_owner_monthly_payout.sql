-- Um único repasse financeiro por proprietário e competência, com a composição
-- dos aluguéis, IPTU e despesas registrada no momento da transferência.
create table public.owner_monthly_payouts (
  organization_id uuid not null,
  owner_id uuid not null,
  reference_month date not null,
  entry_id uuid not null,
  request_id uuid not null,
  subtotal_cents numeric not null,
  iptu_cents numeric not null check (iptu_cents >= 0),
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, entry_id),
  unique (organization_id, request_id),
  foreign key (organization_id, owner_id) references public.registry_records(organization_id, id),
  foreign key (organization_id, entry_id, reference_month) references public.finance_entries(organization_id, id, reference_month)
);
create index owner_monthly_payouts_owner_month_idx on public.owner_monthly_payouts(organization_id, owner_id, reference_month);
alter table public.owner_monthly_payouts enable row level security;
revoke all on public.owner_monthly_payouts from public, anon, authenticated;

create table public.owner_monthly_payout_sources (
  organization_id uuid not null,
  payout_entry_id uuid not null,
  source_entry_id uuid not null,
  kind text not null check (kind in ('rent', 'iptu', 'expense')),
  amount_cents bigint not null check (amount_cents > 0),
  primary key (organization_id, payout_entry_id, source_entry_id),
  foreign key (organization_id, payout_entry_id) references public.owner_monthly_payouts(organization_id, entry_id),
  foreign key (organization_id, source_entry_id) references public.finance_entries(organization_id, id)
);
create index owner_monthly_payout_sources_entry_idx on public.owner_monthly_payout_sources(organization_id, source_entry_id);
alter table public.owner_monthly_payout_sources enable row level security;
revoke all on public.owner_monthly_payout_sources from public, anon, authenticated;

-- As despesas compensadas no repasse mensal também consomem seu saldo disponível.
create or replace view gsi_private.owner_expense_balances as
  select o.organization_id, o.entry_id, o.property_id, o.owner_id, e.description, e.status,
    e.due_on, e.expected_cents, e.settled_cents,
    coalesce(discounts.amount_cents, 0) as deducted_cents,
    e.settled_cents - coalesce(discounts.amount_cents, 0) as available_cents
  from public.owner_expenses o
  join public.finance_entry_status e on (e.organization_id, e.id) = (o.organization_id, o.entry_id)
  left join lateral (
    select sum(d.amount_cents) as amount_cents
    from (
      select d.amount_cents from public.owner_expense_deductions d
      join public.finance_entries p on (p.organization_id, p.id) = (d.organization_id, d.payout_entry_id)
      where d.organization_id = o.organization_id and d.expense_entry_id = o.entry_id and p.cancelled_at is null
      union all
      select s.amount_cents from public.owner_monthly_payout_sources s
      join public.finance_entries p on (p.organization_id, p.id) = (s.organization_id, s.payout_entry_id)
      where s.organization_id = o.organization_id and s.source_entry_id = o.entry_id
        and s.kind = 'expense' and p.cancelled_at is null
    ) d
  ) discounts on true;

create function gsi_private.owner_monthly_payout_summary(p_org uuid, p_owner uuid, p_month date)
returns jsonb language sql stable set search_path = '' as $$
  with rows as materialized (
    select r.*,
      case when tax.lease_id = r.lease_id then tax_entry.expected_cents
        when tax.entry_id is not null then 0 else gsi_private.property_iptu(property.details) end as iptu_expected,
      case when tax.lease_id = r.lease_id then tax_entry.settled_cents else 0 end as iptu_received,
      case when tax.lease_id = r.lease_id then tax_entry.id end as iptu_entry,
      coalesce(tax.destination, property.details->>'iptu_destination') as iptu_destination,
      coalesce(tax.lease_id = r.lease_id and tax_entry.cancelled_at is not null, false) as iptu_cancelled
    from gsi_private.owner_rent_statement(p_org, p_month, p_owner) r
    join public.registry_records property on (property.organization_id, property.id) = (p_org, r.property_id)
    left join public.lease_iptu_charges tax
      on (tax.organization_id, tax.property_id, tax.reference_month) = (p_org, r.property_id, p_month)
    left join public.finance_entries tax_entry on (tax_entry.organization_id, tax_entry.id) = (tax.organization_id, tax.entry_id)
    where not r.cancelled
  ), expenses as materialized (
    select expense_id, description, lease_id, amount from gsi_private.owner_rent_expenses(p_org, p_month, p_owner)
    where lease_id is not null
  ), totals as (
    select count(*) as leases,
      count(*) filter (where paid < rent or (not iptu_cancelled and iptu_received < iptu_expected)) as pending,
      coalesce(sum(subtotal), 0) as subtotal,
      coalesce(sum(iptu_received) filter (where iptu_destination = 'owner'), 0) as iptu_total
    from rows
  ), legacy_tax as (
    select coalesce(sum(e.settled_cents), 0) as paid,
      coalesce(bool_or(e.settled_cents > 0 and e.settled_cents < e.expected_cents), false) as partial
    from public.lease_iptu_charges c
    join rows r on r.iptu_entry = c.entry_id
    join public.registry_records l on (l.organization_id, l.id) = (c.organization_id, c.lease_id)
    join public.cash_movements m on (m.organization_id, m.finance_entry_id) = (c.organization_id, c.entry_id)
    join public.lease_iptu_payouts p on (p.organization_id, p.source_movement_id) = (m.organization_id, m.id)
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.payout_entry_id)
    where c.organization_id = p_org and c.reference_month = p_month and l.owner_id = p_owner and e.cancelled_at is null
  ), legacy as (
    select exists (
      select 1 from public.lease_payouts p
      join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
      join public.cash_movements m on (m.organization_id, m.id) = (p.organization_id, p.source_movement_id)
      join public.lease_forecasts f on (f.organization_id, f.entry_id) = (m.organization_id, m.finance_entry_id)
      join public.registry_records l on (l.organization_id, l.id) = (f.organization_id, f.lease_id)
      where p.organization_id = p_org and l.owner_id = p_owner and f.reference_month = p_month and e.cancelled_at is null
    ) or exists (
      select 1 from expenses x join public.owner_expense_deductions d on d.organization_id = p_org and d.expense_entry_id = x.expense_id
      join public.finance_entries e on (e.organization_id, e.id) = (d.organization_id, d.payout_entry_id)
      where e.cancelled_at is null
    ) as conflict
  ), active as (
    select jsonb_build_object('entry_id', p.entry_id, 'date', e.due_on, 'amount', e.expected_cents::text,
      'settled', e.settled_cents::text, 'subtotal', p.subtotal_cents::text, 'iptu', p.iptu_cents::text,
      'status', e.status) as info
    from public.owner_monthly_payouts p
    join public.finance_entry_status e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    where p.organization_id = p_org and p.owner_id = p_owner and p.reference_month = p_month and e.cancelled_at is null
    order by p.created_at desc, p.entry_id limit 1
  )
  select jsonb_build_object(
    'leases', t.leases, 'pending', t.pending, 'subtotal', t.subtotal::text,
    'iptu', greatest(0, t.iptu_total - lt.paid)::text, 'iptu_already_paid', lt.paid::text,
    'suggested', (t.subtotal + greatest(0, t.iptu_total - lt.paid))::text,
    'legacy_conflict', l.conflict or lt.partial,
    'active', (select info from active),
    'latest_received_on', (
      select max(m.occurred_on) from public.cash_movements m
      where m.organization_id = p_org and m.finance_entry_id in (
        select entry_id from rows union select iptu_entry from rows
      ) and m.direction = 'inflow' and m.reverses_id is null
        and not exists (select 1 from public.cash_movements r where r.organization_id = p_org and r.reverses_id = m.id)
    ),
    'snapshot', jsonb_build_object(
      'tenants', coalesce((select jsonb_agg(to_jsonb(rows) order by rows.lease_id) from rows), '[]'),
      'expenses', coalesce((select jsonb_agg(to_jsonb(expenses) order by expenses.expense_id) from expenses), '[]')
    )
  ) from totals t cross join legacy_tax lt cross join legacy l;
$$;

create function public.owner_monthly_payout_status(p_org uuid, p_owner uuid, p_month date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select gsi_private.owner_monthly_payout_summary(p_org, p_owner, p_month) - 'snapshot'
  where exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active)
    and exists (select 1 from public.registry_records where organization_id = p_org and id = p_owner and kind = 'owner');
$$;

create function public.owner_monthly_payout_register(
  p_org uuid, p_owner uuid, p_month date, p_key uuid, p_data jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_owner text;
  v_summary jsonb;
  v_prior record;
  v_entry uuid;
  v_cancel uuid;
  v_category uuid;
  v_bank uuid;
  v_method uuid;
  v_amount bigint := (p_data->>'amount_cents')::bigint;
  v_date date := (p_data->>'paid_on')::date;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_key is null or p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01'
    or v_amount is null or v_amount not between 1 and 9007199254740991
    or v_date is null or v_date < date '2000-01-01' or v_date > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Informe o valor e a data efetiva do repasse.' using errcode = '22023';
  end if;

  -- Os recebimentos, imóveis e despesas usados no cálculo são travados para
  -- que dois operadores não registrem repasse sobre a mesma competência.
  perform 1 from public.registry_records l where l.organization_id = p_org and l.owner_id = p_owner
    and l.kind = 'lease' and exists (
      select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r where r.lease_id = l.id
    ) order by l.id for update;
  perform 1 from public.registry_records property where property.organization_id = p_org and property.kind = 'property'
    and (property.owner_id = p_owner or exists (
      select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r where r.property_id = property.id
    )) order by property.id for share;
  select name into v_owner from public.registry_records where organization_id = p_org and id = p_owner and kind = 'owner' for update;
  if not found then raise exception 'Proprietário indisponível.' using errcode = 'P0002'; end if;
  perform 1 from public.finance_entries e where e.organization_id = p_org and e.reference_month = p_month and (
    exists (select 1 from public.lease_forecasts f join public.registry_records l on (l.organization_id, l.id) = (f.organization_id, f.lease_id)
      where (f.organization_id, f.entry_id) = (e.organization_id, e.id) and l.owner_id = p_owner)
    or exists (select 1 from public.lease_iptu_charges c join public.registry_records l on (l.organization_id, l.id) = (c.organization_id, c.lease_id)
      where (c.organization_id, c.entry_id) = (e.organization_id, e.id) and l.owner_id = p_owner)
    or exists (select 1 from public.owner_expenses o where (o.organization_id, o.entry_id) = (e.organization_id, e.id) and o.owner_id = p_owner)
  ) order by e.id for update;

  -- A baixa de um repasse antigo de IPTU não pode concorrer com sua consolidação.
  perform 1 from public.lease_iptu_charges c
    join public.registry_records l on (l.organization_id, l.id) = (c.organization_id, c.lease_id)
    join public.cash_movements m on (m.organization_id, m.finance_entry_id) = (c.organization_id, c.entry_id)
    join public.lease_iptu_payouts p on (p.organization_id, p.source_movement_id) = (m.organization_id, m.id)
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.payout_entry_id)
    where c.organization_id = p_org and l.owner_id = p_owner and c.reference_month = p_month
      and e.cancelled_at is null order by e.id for update of e;

  select p.entry_id, p.owner_id, p.reference_month, e.expected_cents, e.due_on, c.actor_id into v_prior
    from public.owner_monthly_payouts p
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    join public.finance_commands c on (c.organization_id, c.request_id) = (p.organization_id, p.request_id)
    where p.organization_id = p_org and p.request_id = p_key;
  if found then
    if (v_prior.owner_id, v_prior.reference_month, v_prior.expected_cents, v_prior.due_on, v_prior.actor_id)
      is distinct from (p_owner, p_month, v_amount, v_date, auth.uid()) then
      raise exception 'O identificador já foi usado em outra solicitação.' using errcode = 'GSI02';
    end if;
    return v_prior.entry_id;
  end if;

  v_summary := gsi_private.owner_monthly_payout_summary(p_org, p_owner, p_month);
  if v_summary->'active' <> 'null'::jsonb then
    raise exception 'Já existe um repasse nesta competência.' using errcode = '22023';
  end if;
  if (v_summary->>'leases')::int = 0 or (v_summary->>'pending')::int > 0 then
    raise exception 'Aguarde o recebimento integral de todos os aluguéis da competência.' using errcode = '22023';
  end if;
  if (v_summary->>'legacy_conflict')::boolean then
    raise exception 'Existem repasses individuais ou despesas já vinculadas a repasses. Regularize-os antes de lançar o repasse mensal.' using errcode = '22023';
  end if;
  if (p_data->>'subtotal')::numeric is distinct from (v_summary->>'subtotal')::numeric
    or (p_data->>'iptu')::numeric is distinct from (v_summary->>'iptu')::numeric then
    raise exception 'O total mudou. Atualize a tela antes de confirmar o repasse.' using errcode = 'GSI01';
  end if;
  if v_date < (v_summary->>'latest_received_on')::date then
    raise exception 'A data do repasse deve ser igual ou posterior ao último recebimento.' using errcode = '22023';
  end if;

  -- Previsões individuais antigas de IPTU sem baixa são incorporadas ao
  -- repasse mensal. IPTU já transferido permanece no histórico e é deduzido.
  for v_cancel in
    select e.id from public.lease_iptu_charges c
    join public.registry_records l on (l.organization_id, l.id) = (c.organization_id, c.lease_id)
    join public.cash_movements m on (m.organization_id, m.finance_entry_id) = (c.organization_id, c.entry_id)
    join public.lease_iptu_payouts p on (p.organization_id, p.source_movement_id) = (m.organization_id, m.id)
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.payout_entry_id)
    where c.organization_id = p_org and l.owner_id = p_owner and c.reference_month = p_month
      and e.cancelled_at is null and e.settled_cents = 0
      and c.entry_id in (select (r->>'iptu_entry')::uuid from jsonb_array_elements(v_summary->'snapshot'->'tenants') r)
    order by e.id for update of e
  loop
    perform public.finance_write(p_org, gen_random_uuid(), 'cancel', jsonb_build_object(
      'id', v_cancel, 'reason', 'IPTU incorporado ao repasse mensal do proprietário'
    ));
  end loop;

  insert into public.finance_options (organization_id, kind, name) values
    (p_org, 'expense_category', 'Repasses aos proprietários'),
    (p_org, 'bank_account', 'Não informada (repasse de aluguel)'),
    (p_org, 'payment_method', 'Não informado (repasse de aluguel)')
    on conflict (organization_id, kind, lower(name)) do nothing;
  select id into strict v_category from public.finance_options where organization_id = p_org
    and kind = 'expense_category' and lower(name) = lower('Repasses aos proprietários');
  select id into strict v_bank from public.finance_options where organization_id = p_org
    and kind = 'bank_account' and lower(name) = lower('Não informada (repasse de aluguel)');
  select id into strict v_method from public.finance_options where organization_id = p_org
    and kind = 'payment_method' and lower(name) = lower('Não informado (repasse de aluguel)');
  update public.finance_options set active = true where organization_id = p_org and id in (v_category, v_bank, v_method) and not active;

  v_entry := (public.finance_write(p_org, p_key, 'create', jsonb_build_object(
    'direction', 'outflow', 'description', 'Repasse mensal · ' || left(v_owner, 170),
    'expected_cents', v_amount::text, 'due_on', v_date, 'reference_month', p_month,
    'category_id', v_category, 'counterparty', left(v_owner, 120)
  ))->>'id')::uuid;
  insert into public.owner_monthly_payouts (organization_id, owner_id, reference_month, entry_id, request_id, subtotal_cents, iptu_cents, snapshot)
    values (p_org, p_owner, p_month, v_entry, p_key, (v_summary->>'subtotal')::numeric,
      (v_summary->>'iptu')::numeric, v_summary->'snapshot');
  insert into public.owner_monthly_payout_sources (organization_id, payout_entry_id, source_entry_id, kind, amount_cents)
    select p_org, v_entry, (r->>'entry_id')::uuid, 'rent', (r->>'paid')::bigint
      from jsonb_array_elements(v_summary->'snapshot'->'tenants') r where (r->>'paid')::bigint > 0
    union all
    select p_org, v_entry, (r->>'iptu_entry')::uuid, 'iptu', (r->>'iptu_received')::bigint
      from jsonb_array_elements(v_summary->'snapshot'->'tenants') r where (r->>'iptu_received')::bigint > 0
    union all
    select p_org, v_entry, (e->>'expense_id')::uuid, 'expense', (e->>'amount')::bigint
      from jsonb_array_elements(v_summary->'snapshot'->'expenses') e where (e->>'amount')::bigint > 0;
  perform public.finance_write(p_org, gen_random_uuid(), 'settle', jsonb_build_object(
    'id', v_entry, 'amount_cents', v_amount::text, 'occurred_on', v_date,
    'bank_account_id', v_bank, 'payment_method_id', v_method
  ));
  return v_entry;
end;
$$;

-- Uma vez repassada, a composição não pode ser alterada por estornos das
-- origens até que o repasse mensal seja estornado e cancelado.
create function gsi_private.guard_monthly_payout_sources() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.expected_cents, new.settled_cents, new.reference_month, new.category_id, new.cancelled_at)
    is distinct from (old.expected_cents, old.settled_cents, old.reference_month, old.category_id, old.cancelled_at)
    and exists (select 1 from public.owner_monthly_payout_sources s
      join public.finance_entries p on (p.organization_id, p.id) = (s.organization_id, s.payout_entry_id)
      where s.organization_id = old.organization_id and s.source_entry_id = old.id and p.cancelled_at is null) then
    raise exception 'Este lançamento está vinculado a um repasse mensal. Estorne e cancele o repasse antes de alterá-lo.' using errcode = '22023';
  end if;
  if (new.expected_cents, new.category_id, new.reference_month, new.counterparty, new.due_on)
    is distinct from (old.expected_cents, old.category_id, old.reference_month, old.counterparty, old.due_on)
    and exists (select 1 from public.owner_monthly_payouts p where p.organization_id = old.organization_id and p.entry_id = old.id) then
    raise exception 'Estorne e cancele o repasse mensal para corrigir o valor, a data ou o proprietário.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger owner_monthly_payout_terms_guard before update of expected_cents, settled_cents, reference_month,
  category_id, cancelled_at, counterparty, due_on on public.finance_entries
for each row execute function gsi_private.guard_monthly_payout_sources();

create function gsi_private.guard_legacy_payout_after_monthly() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.cash_movements m
    join public.owner_monthly_payout_sources s on (s.organization_id, s.source_entry_id) = (m.organization_id, m.finance_entry_id)
    join public.finance_entries p on (p.organization_id, p.id) = (s.organization_id, s.payout_entry_id)
    where m.organization_id = new.organization_id and m.id = new.source_movement_id and p.cancelled_at is null
  ) then
    raise exception 'O recebimento já está vinculado ao repasse mensal do proprietário.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger owner_monthly_payout_legacy_guard before insert on public.lease_payouts
for each row execute function gsi_private.guard_legacy_payout_after_monthly();

create function public.owner_monthly_payout_list(p_org uuid, p_month date, p_query text, p_page integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with matched as (
    select p.entry_id, p.owner_id, o.name as owner, p.reference_month, e.due_on as paid_on,
      p.subtotal_cents::text as subtotal, p.iptu_cents::text as iptu,
      e.expected_cents, e.settled_cents, e.status
    from public.owner_monthly_payouts p
    join public.registry_records o on (o.organization_id, o.id) = (p.organization_id, p.owner_id)
    join public.finance_entry_status e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    where p.organization_id = p_org and (p_month is null or p.reference_month = p_month)
      and strpos(lower(o.name), lower(left(coalesce(p_query, ''), 120))) > 0
  ), page as (
    select entry_id, owner_id, owner, reference_month, paid_on, subtotal, iptu,
      expected_cents::text as expected, settled_cents::text as settled, status
    from matched order by reference_month desc, paid_on desc, owner, entry_id
    limit 15 offset (greatest(1, least(coalesce(p_page,1),100000))-1)*15
  )
  select jsonb_build_object('count', (select count(*) from matched),
    'paid', (select coalesce(sum(settled_cents),0)::text from matched where status <> 'cancelled'),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by reference_month desc, paid_on desc, owner, entry_id) from page), '[]'))
  where exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active);
$$;

revoke execute on function gsi_private.owner_monthly_payout_summary(uuid, uuid, date),
  gsi_private.guard_monthly_payout_sources(), gsi_private.guard_legacy_payout_after_monthly(),
  public.owner_monthly_payout_status(uuid, uuid, date),
  public.owner_monthly_payout_register(uuid, uuid, date, uuid, jsonb),
  public.owner_monthly_payout_list(uuid, date, text, integer)
  from public, anon, authenticated;
grant execute on function public.owner_monthly_payout_status(uuid, uuid, date),
  public.owner_monthly_payout_register(uuid, uuid, date, uuid, jsonb),
  public.owner_monthly_payout_list(uuid, date, text, integer) to authenticated;

-- IPTU é incluído no repasse mensal, sem previsão separada por recebimento.
create or replace function gsi_private.owner_rent_receive_boleto(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_key uuid, p_data jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_payload jsonb := p_data || jsonb_build_object('owner', p_owner, 'lease', p_lease, 'month', p_month);
  v_prior public.finance_commands%rowtype;
  v_lease public.registry_records%rowtype;
  v_property public.registry_records%rowtype;
  v_charge public.lease_iptu_charges%rowtype;
  v_tax_entry public.finance_entries%rowtype;
  v_tax_entry_id uuid;
  v_rent_entry_id uuid;
  v_rent_key uuid;
  v_tax_key uuid;
  v_destination text;
  v_category uuid;
  v_due date;
  v_receipt jsonb;
  v_rent bigint := (p_data->>'amount_cents')::bigint;
  v_tax bigint := (p_data->>'iptu_cents')::bigint;
  v_tax_version integer := (p_data->>'iptu_version')::integer;
  v_tax_expected bigint := (p_data->>'iptu_expected')::bigint;
  v_result jsonb;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = v_actor and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text) > 4000
    or p_key is null or p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01'
    or v_rent is null or v_rent < 0 or v_tax is null or v_tax < 0 or (v_rent = 0 and v_tax = 0) then
    raise exception 'Informe os valores recebidos do aluguel e do IPTU.' using errcode = '22023';
  end if;

  insert into public.finance_commands (organization_id, request_id, actor_id, action, payload)
    values (p_org, p_key, v_actor, 'owner_rent_boleto', v_payload) on conflict do nothing;
  if not found then
    select * into strict v_prior from public.finance_commands where organization_id = p_org and request_id = p_key;
    if (v_prior.actor_id, v_prior.action, v_prior.payload) is distinct from (v_actor, 'owner_rent_boleto'::text, v_payload) then
      raise exception 'O identificador já foi usado em outra solicitação.' using errcode = 'GSI02';
    end if;
    return v_prior.result;
  end if;

  select * into v_lease from public.registry_records where organization_id = p_org
    and id = p_lease and owner_id = p_owner and kind = 'lease' for update;
  if not found or not exists (select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner)
      where lease_id = p_lease and not cancelled) then
    raise exception 'Locação indisponível nesta competência.' using errcode = 'P0002';
  end if;
  if v_rent > 0 then
    v_rent_key := gen_random_uuid();
    v_rent_entry_id := public.owner_rent_receive(p_org, p_owner, p_lease, p_month, v_rent_key, p_data);
  end if;

  if v_tax > 0 then
    select * into strict v_property from public.registry_records where organization_id = p_org and id = v_lease.property_id for update;
    select * into v_charge from public.lease_iptu_charges
      where (organization_id, property_id, reference_month) = (p_org, v_property.id, p_month);
    if v_charge.entry_id is not null then
      if v_charge.lease_id <> p_lease then
        raise exception 'O IPTU deste imóvel já foi lançado em outra locação na competência.' using errcode = 'GSI01';
      end if;
      select * into strict v_tax_entry from public.finance_entries where organization_id = p_org and id = v_charge.entry_id for update;
    end if;

    if coalesce(v_tax_entry.version, 0) is distinct from v_tax_version
      or coalesce(v_tax_entry.expected_cents, gsi_private.property_iptu(v_property.details)) is distinct from v_tax_expected then
      raise exception 'O IPTU mudou. Atualize a tela antes de confirmar o recebimento.' using errcode = 'GSI01';
    end if;
    v_destination := coalesce(v_charge.destination, v_property.details->>'iptu_destination');
    if v_destination is null or v_destination not in ('owner', 'agency') then
      raise exception 'Defina no cadastro do imóvel quem paga a guia do IPTU.' using errcode = '22023';
    end if;
    v_tax_entry_id := v_tax_entry.id;
    if v_tax_entry_id is null then
      if v_tax_expected <= 0 then
        raise exception 'Este imóvel não tem IPTU configurado.' using errcode = '22023';
      end if;
      select id into v_category from public.finance_options
        where organization_id = p_org and kind = 'income_category' and name = 'IPTU recebido' and active;
      if v_category is null then
        raise exception 'Ative a categoria de entrada IPTU recebido em Configurações.' using errcode = '22023';
      end if;
      select e.due_on into v_due from public.lease_forecasts f
        join public.finance_entries e on (e.organization_id, e.id) = (f.organization_id, f.entry_id)
        where (f.organization_id, f.lease_id, f.reference_month) = (p_org, p_lease, p_month);
      v_due := coalesce(v_due, least(p_month + (v_lease.due_day - 1), (p_month + interval '1 month - 1 day')::date));
      v_tax_entry_id := (public.finance_write(p_org, gen_random_uuid(), 'create', jsonb_build_object(
        'direction', 'inflow',
        'description', 'IPTU • ' || v_lease.name,
        'expected_cents', v_tax_expected::text,
        'due_on', v_due,
        'reference_month', p_month,
        'category_id', v_category
      ))->>'id')::uuid;
      insert into public.lease_iptu_charges (organization_id, property_id, lease_id, reference_month, entry_id, destination)
      values (p_org, v_property.id, p_lease, p_month, v_tax_entry_id, v_destination);
    end if;

    v_tax_key := gen_random_uuid();
    v_receipt := jsonb_build_object(
      'id', v_tax_entry_id,
      'amount_cents', v_tax::text,
      'occurred_on', p_data->>'occurred_on',
      'bank_account_id', p_data->>'bank_account_id',
      'payment_method_id', p_data->>'payment_method_id'
    );
    perform public.finance_write(p_org, v_tax_key, 'settle', v_receipt);


  end if;

  v_result := jsonb_build_object('rent_entry', v_rent_entry_id, 'iptu_entry', v_tax_entry_id,
    'rent_settlement_key', v_rent_key, 'iptu_settlement_key', v_tax_key, 'iptu_payout_entry', null);
  update public.finance_commands set result = v_result where organization_id = p_org and request_id = p_key;
  return v_result;
end;
$$;


create or replace function public.owner_rent_detail(
  p_org uuid, p_owner uuid, p_month date, p_page integer, p_expense_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_detail jsonb := gsi_private.owner_rent_detail(p_org, p_owner, p_month, p_page, p_expense_page);
  v_rows jsonb;
  v_iptu_received numeric;
  v_iptu_payout numeric;
begin
  if v_detail is null then return null; end if;

  with items as materialized (
    select * from gsi_private.owner_rent_expense_items(p_org, p_month, p_owner)
    where lease_id is not null
  )
  select coalesce(jsonb_agg(
    r.data || jsonb_build_object(
      'iptu', (case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.expected_cents
        when tax.entry_id is not null then 0 else gsi_private.property_iptu(property.details) end)::text,
      'iptu_received', (case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.settled_cents else 0 end)::text,
      'iptu_entry', case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.id end,
      'iptu_version', case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.version else 0 end,
      'iptu_cancelled', coalesce(tax.lease_id = (r.data->>'lease_id')::uuid and tax_entry.cancelled_at is not null, false),
      'iptu_other_lease', coalesce(tax.lease_id <> (r.data->>'lease_id')::uuid, false),
      'iptu_destination', coalesce(tax.destination, property.details->>'iptu_destination'),
      'iptu_paid', details.iptu_paid,
      'expense_items', details.items,
      'item_count', details.count
    ) order by r.position
  ), '[]')
  into v_rows
  from jsonb_array_elements(v_detail->'rows') with ordinality r(data, position)
  join public.registry_records property
    on property.organization_id = p_org and property.id = (r.data->>'property_id')::uuid
  left join public.lease_iptu_charges tax
    on (tax.organization_id, tax.property_id, tax.reference_month) = (p_org, property.id, p_month)
  left join public.finance_entries tax_entry on (tax_entry.organization_id, tax_entry.id) = (tax.organization_id, tax.entry_id)
  cross join lateral (
    select (select count(*) from items e where e.lease_id = (r.data->>'lease_id')::uuid) as count,
      (select coalesce(sum(e.amount), 0)::text from items e
       where e.lease_id = (r.data->>'lease_id')::uuid and e.category = 'IPTU') as iptu_paid,
      coalesce(jsonb_agg(to_jsonb(selected) order by selected.due_on, selected.expense_id), '[]') as items
    from (
      select e.expense_id, e.description, e.category, e.due_on, e.expected::text, e.amount::text
      from items e where e.lease_id = (r.data->>'lease_id')::uuid
      order by e.due_on, e.expense_id limit 20
    ) selected
  ) details;

  select coalesce(sum(e.settled_cents), 0) into v_iptu_received
  from public.lease_iptu_charges tax
  join public.finance_entries e on (e.organization_id, e.id) = (tax.organization_id, tax.entry_id)
  join public.registry_records l on (l.organization_id, l.id) = (tax.organization_id, tax.lease_id)
  where tax.organization_id = p_org and tax.reference_month = p_month and l.owner_id = p_owner;

  select coalesce(sum(e.settled_cents), 0) into v_iptu_payout
  from public.lease_iptu_charges tax
  join public.finance_entries e on (e.organization_id, e.id) = (tax.organization_id, tax.entry_id)
  join public.registry_records l on (l.organization_id, l.id) = (tax.organization_id, tax.lease_id)
  where tax.organization_id = p_org and tax.reference_month = p_month and l.owner_id = p_owner and tax.destination = 'owner';

  return v_detail || jsonb_build_object('rows', v_rows, 'expense_items_enabled', true,
    'iptu_enabled', true, 'iptu_received', v_iptu_received::text, 'iptu_payout', v_iptu_payout::text);
end;
$$;


create or replace function public.finance_options_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'active', active)
    order by kind, name, id), '[]'::jsonb)
  from public.finance_options where organization_id = p_org
    and not (kind = 'bank_account' and lower(name) in (
      lower('Não informada (despesa de aluguel)'), lower('Não informada (recebimento de aluguel)'), lower('Não informada (repasse de aluguel)')
    ))
    and not (kind = 'payment_method' and lower(name) in (
      lower('Não informado (despesa de aluguel)'), lower('Não informado (recebimento de aluguel)'), lower('Não informado (repasse de aluguel)')
    ));
$$;
