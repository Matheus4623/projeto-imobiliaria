create table public.lease_payouts (
  organization_id uuid not null,
  source_movement_id uuid not null,
  entry_id uuid not null,
  request_id uuid not null,
  primary key (organization_id, entry_id),
  unique (organization_id, request_id),
  foreign key (organization_id, source_movement_id) references public.cash_movements (organization_id, id),
  foreign key (organization_id, entry_id) references public.finance_entries (organization_id, id)
);
create index lease_payouts_source_idx on public.lease_payouts (organization_id, source_movement_id);
alter table public.lease_payouts enable row level security;
revoke all on public.lease_payouts from public, anon, authenticated;

create function public.lease_payout_create(p_org uuid, p_source uuid, p_key uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_source public.cash_movements%rowtype;
  v_lease public.registry_records%rowtype;
  v_month date;
  v_amount bigint := (p_data->>'expected_cents')::bigint;
  v_due date := (p_data->>'due_on')::date;
  v_category uuid := (p_data->>'category_id')::uuid;
  v_prior public.lease_payouts%rowtype;
  v_entry uuid;
begin
  if not exists (select 1 from public.organization_members
    where organization_id = p_org and user_id = v_actor and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if v_amount is null or v_amount <= 0 or v_due is null or v_category is null or p_key is null then
    raise exception 'Confira valor, vencimento e categoria.' using errcode = '22023';
  end if;

  select m.* into v_source from public.cash_movements m
    join public.lease_forecasts f on f.organization_id = m.organization_id and f.entry_id = m.finance_entry_id
    join public.finance_entries e on e.organization_id = f.organization_id and e.id = f.entry_id
    where m.organization_id = p_org and m.id = p_source and m.direction = 'inflow' and m.reverses_id is null
    for update of e;
  if not found then raise exception 'Selecione um recebimento de aluguel confirmado.' using errcode = '22023'; end if;

  select * into v_prior from public.lease_payouts where organization_id = p_org and request_id = p_key;
  if found then
    if v_prior.source_movement_id = p_source and exists (
      select 1 from public.finance_commands where organization_id = p_org and request_id = p_key and actor_id = v_actor
      and payload->>'expected_cents' = v_amount::text and payload->>'due_on' = v_due::text
      and payload->>'category_id' = v_category::text
    ) then return v_prior.entry_id; end if;
    raise exception 'Identificador da operação já utilizado.' using errcode = '22023';
  end if;
  if exists (select 1 from public.finance_commands where organization_id = p_org and request_id = p_key) then
    raise exception 'Identificador da operação já utilizado.' using errcode = '22023';
  end if;
  if exists (select 1 from public.cash_movements where organization_id = p_org and reverses_id = p_source) then
    raise exception 'O recebimento já foi estornado.' using errcode = '22023';
  end if;
  if v_amount > v_source.amount_cents or v_due < v_source.occurred_on then
    raise exception 'O valor deve caber no recebimento e o vencimento deve ser igual ou posterior à data em que ele ocorreu.' using errcode = '22023';
  end if;
  if exists (select 1 from public.lease_payouts p
    join public.finance_entries e on e.organization_id = p.organization_id and e.id = p.entry_id
    where p.organization_id = p_org and p.source_movement_id = p_source and e.cancelled_at is null) then
    raise exception 'Este recebimento já tem um repasse ativo.' using errcode = '23505';
  end if;

  select r.* into strict v_lease from public.lease_forecasts f
    join public.registry_records r on r.organization_id = f.organization_id and r.id = f.lease_id
    where f.organization_id = p_org and f.entry_id = v_source.finance_entry_id;
  select reference_month into strict v_month from public.lease_forecasts
    where organization_id = p_org and entry_id = v_source.finance_entry_id;
  v_entry := (public.finance_write(p_org, p_key, 'create', jsonb_build_object(
    'direction', 'outflow', 'description', 'Repasse • ' || v_lease.name,
    'category_id', v_category, 'expected_cents', v_amount::text, 'due_on', v_due::text,
    'reference_month', v_month::text, 'source_movement_id', p_source,
    'counterparty', (select name from public.registry_records where organization_id = p_org and id = v_lease.owner_id)
  ))->>'id')::uuid;
  insert into public.lease_payouts (organization_id, source_movement_id, entry_id, request_id)
    values (p_org, p_source, v_entry, p_key);
  return v_entry;
end;
$$;

create function gsi_private.check_lease_payout_movements()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.reverses_id is not null and exists (
    select 1 from public.lease_payouts p
    join public.finance_entries e on e.organization_id = p.organization_id and e.id = p.entry_id
    where p.organization_id = new.organization_id and p.source_movement_id = new.reverses_id and e.cancelled_at is null
  ) then
    raise exception 'Cancele o repasse vinculado antes de estornar o recebimento. Se o repasse já foi pago, estorne seu pagamento primeiro.' using errcode = '22023';
  end if;
  if new.reverses_id is null and exists (
    select 1 from public.lease_payouts p
    join public.cash_movements m on m.organization_id = p.organization_id and m.id = p.source_movement_id
    where p.organization_id = new.organization_id and p.entry_id = new.finance_entry_id and new.occurred_on < m.occurred_on
  ) then
    raise exception 'O pagamento do repasse deve ocorrer na data do recebimento ou depois dela.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger lease_payout_movement_guard before insert on public.cash_movements
for each row execute function gsi_private.check_lease_payout_movements();

create function gsi_private.guard_lease_payout_edit()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_received_on date;
begin
  select m.occurred_on into v_received_on from public.lease_payouts p
    join public.cash_movements m on m.organization_id = p.organization_id and m.id = p.source_movement_id
    where p.organization_id = old.organization_id and p.entry_id = old.id;
  if not found then return new; end if;
  if (new.expected_cents, new.counterparty, new.category_id, new.reference_month)
      is distinct from (old.expected_cents, old.counterparty, old.category_id, old.reference_month) then
    raise exception 'Cancele a previsão de repasse e registre outra para corrigir o valor, o beneficiário, a categoria ou a competência.' using errcode = '22023';
  end if;
  if new.due_on < v_received_on then
    raise exception 'O vencimento do repasse deve ser igual ou posterior ao recebimento.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger lease_payout_financial_terms_guard before update of expected_cents, counterparty, category_id, reference_month, due_on
on public.finance_entries for each row
when ((new.expected_cents, new.counterparty, new.category_id, new.reference_month, new.due_on)
      is distinct from (old.expected_cents, old.counterparty, old.category_id, old.reference_month, old.due_on))
execute function gsi_private.guard_lease_payout_edit();

create function public.lease_payout_context(p_org uuid, p_entry uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'receipt_entry', (
      select m.finance_entry_id from public.lease_payouts p
      join public.cash_movements m on m.organization_id = p.organization_id and m.id = p.source_movement_id
      where p.organization_id = p_org and p.entry_id = p_entry
    ),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object('entry_id', p.entry_id, 'source_id', p.source_movement_id,
        'status', e.status, 'expected', e.expected_cents::text, 'settled', e.settled_cents::text)
        order by e.created_at desc, p.entry_id)
      from public.cash_movements m
      join public.lease_payouts p on p.organization_id = m.organization_id and p.source_movement_id = m.id
      join public.finance_entry_status e on e.organization_id = p.organization_id and e.id = p.entry_id
      where m.organization_id = p_org and m.finance_entry_id = p_entry
    ), '[]'::jsonb)
  ) where exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active);
$$;

create function public.lease_cash_list(
  p_org uuid, p_mode text, p_month date, p_basis text, p_status text, p_query text, p_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  return (
    with base as (
      select m.id as source_id, m.finance_entry_id as receipt_entry, p.entry_id as payout_entry,
        f.lease_id, r.name as lease_name, owner.name as owner_name, tenant.name as tenant_name, property.name as property_name,
        f.reference_month, m.occurred_on, coalesce(e.due_on, receipt.due_on) as due_on,
        m.amount_cents as received, e.expected_cents as expected, e.settled_cents as settled,
        case when p_mode = 'payout' then e.status
             when reversal.id is not null then 'reversed' else 'confirmed' end as status,
        reversal.occurred_on as reversed_on
      from public.lease_forecasts f
      join public.cash_movements m on m.organization_id = f.organization_id and m.finance_entry_id = f.entry_id
        and m.direction = 'inflow' and m.reverses_id is null
      join public.finance_entries receipt on receipt.organization_id = f.organization_id and receipt.id = f.entry_id
      join public.registry_records r on r.organization_id = f.organization_id and r.id = f.lease_id
      join public.registry_records owner on owner.organization_id = r.organization_id and owner.id = r.owner_id
      join public.registry_records tenant on tenant.organization_id = r.organization_id and tenant.id = r.tenant_id
      join public.registry_records property on property.organization_id = r.organization_id and property.id = r.property_id
      left join public.cash_movements reversal on reversal.organization_id = m.organization_id and reversal.reverses_id = m.id
      left join public.lease_payouts p on p_mode = 'payout' and p.organization_id = m.organization_id and p.source_movement_id = m.id
      left join public.finance_entry_status e on e.organization_id = p.organization_id and e.id = p.entry_id
      where f.organization_id = p_org
        and ((p_mode = 'payout' and p.entry_id is not null) or (p_mode = 'advance' and m.occurred_on < f.reference_month))
        and (p_month is null or (case when p_mode = 'advance' and p_basis = 'cash'
          then date_trunc('month', m.occurred_on::timestamp)::date else f.reference_month end) = p_month)
        and strpos(lower(concat_ws(' ', owner.name, tenant.name, property.name, r.name)), lower(left(coalesce(p_query, ''), 120))) > 0
    ), matched as (
      select * from base where p_status is null or status = p_status
    ), page as (
      select source_id, receipt_entry, payout_entry, lease_id, lease_name, owner_name, tenant_name, property_name,
        reference_month, occurred_on, due_on, received::text, expected::text, settled::text, status, reversed_on
      from matched order by reference_month desc, occurred_on desc, source_id, payout_entry
      limit 15 offset (greatest(1, least(coalesce(p_page, 1), 100000)) - 1) * 15
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(page) order by reference_month desc, occurred_on desc, source_id, payout_entry) from page), '[]'),
      'count', (select count(*) from matched),
      'total', (select coalesce(sum(received) filter (where reversed_on is null), 0)::text from matched),
      'expected', (select coalesce(sum(expected) filter (where status <> 'cancelled'), 0)::text from matched),
      'settled', (select coalesce(sum(settled) filter (where status <> 'cancelled'), 0)::text from matched)
    )
  );
end;
$$;

revoke execute on function public.lease_payout_create(uuid, uuid, uuid, jsonb), public.lease_payout_context(uuid, uuid),
  public.lease_cash_list(uuid, text, date, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.lease_payout_create(uuid, uuid, uuid, jsonb), public.lease_payout_context(uuid, uuid),
  public.lease_cash_list(uuid, text, date, text, text, text, integer) to authenticated;
