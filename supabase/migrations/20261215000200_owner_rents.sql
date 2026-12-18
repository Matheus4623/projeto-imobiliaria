alter table public.lease_forecasts add column administration_bps integer
  check (administration_bps between 0 and 10000);

update public.lease_forecasts f set administration_bps = coalesce(p.fee_bps, 0)
from public.registry_records l
join public.registry_records p on (p.organization_id, p.id) = (l.organization_id, l.property_id)
where (f.organization_id, f.lease_id) = (l.organization_id, l.id);

alter table public.lease_forecasts alter column administration_bps set not null;

create function gsi_private.snapshot_lease_administration()
returns trigger language plpgsql set search_path = '' as $$
begin
  select coalesce(p.fee_bps, 0) into strict new.administration_bps
  from public.registry_records l
  join public.registry_records p on (p.organization_id, p.id) = (l.organization_id, l.property_id)
  where (l.organization_id, l.id) = (new.organization_id, new.lease_id);
  return new;
end;
$$;

create trigger lease_administration_snapshot before insert on public.lease_forecasts
for each row execute function gsi_private.snapshot_lease_administration();

create table public.owner_rent_expense_allocations (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  expense_entry_id uuid not null,
  lease_id uuid not null,
  reference_month date not null check (extract(day from reference_month) = 1),
  changed_by uuid not null,
  changed_at timestamptz not null default now(),
  foreign key (organization_id, expense_entry_id) references public.owner_expenses(organization_id, entry_id),
  foreign key (organization_id, lease_id) references public.registry_records(organization_id, id)
);
create index owner_rent_allocations_lookup on public.owner_rent_expense_allocations (organization_id, expense_entry_id, reference_month, id desc);
alter table public.owner_rent_expense_allocations enable row level security;
revoke all on public.owner_rent_expense_allocations from public, anon, authenticated;

create function gsi_private.owner_rent_rows(p_org uuid, p_month date, p_owner uuid)
returns table (
  lease_id uuid, property_id uuid, tenant text, property text, address text,
  rent bigint, paid bigint, administration_bps integer, entry_id uuid, version integer, cancelled boolean
) language sql stable set search_path = '' as $$
  select l.id, property.id, tenant.name, property.name,
    concat_ws(', ',
      nullif(concat_ws(', ', nullif(property.details->>'address', ''), nullif(property.details->>'number', '')), ''),
      nullif(property.details->>'complement', ''),
      nullif(property.details->>'neighborhood', ''),
      nullif(concat_ws(' - ', nullif(property.details->>'city', ''), nullif(property.details->>'state', '')), '')
    ),
    coalesce(e.expected_cents, l.rent_cents), coalesce(e.settled_cents, 0),
    coalesce(f.administration_bps, property.fee_bps, 0),
    e.id, coalesce(e.version, 0), e.cancelled_at is not null
  from public.registry_records l
  join public.registry_records tenant on (tenant.organization_id, tenant.id) = (l.organization_id, l.tenant_id)
  join public.registry_records property on (property.organization_id, property.id) = (l.organization_id, l.property_id)
  left join public.lease_forecasts f
    on (f.organization_id, f.lease_id, f.reference_month) = (l.organization_id, l.id, p_month)
  left join public.finance_entries e on (e.organization_id, e.id) = (f.organization_id, f.entry_id)
  where l.organization_id = p_org and l.kind = 'lease' and l.owner_id = p_owner
    and (e.id is not null or (l.status = 'active' and l.ends_on >= p_month and l.starts_on < p_month + interval '1 month'));
$$;

create function gsi_private.owner_rent_expenses(p_org uuid, p_month date, p_owner uuid)
returns table (
  expense_id uuid, description text, property text, amount bigint,
  lease_id uuid, choices jsonb, choice_count bigint
) language sql stable set search_path = '' as $$
  with candidates as materialized (
    select lease_id, property_id, tenant
    from gsi_private.owner_rent_rows(p_org, p_month, p_owner) where not cancelled
  )
  select e.id, e.description, property.name, e.settled_cents,
    case when choices.count = 1 then choices.ids[1]
         when a.lease_id = any(choices.ids) then a.lease_id end,
    coalesce(choices.items, '[]'), choices.count
  from public.owner_expenses o
  join public.finance_entries e on (e.organization_id, e.id) = (o.organization_id, o.entry_id)
  join public.registry_records property on (property.organization_id, property.id) = (o.organization_id, o.property_id)
  left join lateral (
    select allocation.lease_id from public.owner_rent_expense_allocations allocation
    where (allocation.organization_id, allocation.expense_entry_id) = (o.organization_id, o.entry_id)
      and allocation.reference_month = p_month
    order by allocation.id desc limit 1
  ) a on true
  cross join lateral (
    select count(*) as count, array_agg(c.lease_id) as ids,
      jsonb_agg(jsonb_build_object('lease_id', c.lease_id, 'tenant', c.tenant, 'lease', l.name)
        order by lower(c.tenant), c.lease_id) as items
    from candidates c
    join public.registry_records l on (l.organization_id, l.id) = (o.organization_id, c.lease_id)
    where c.property_id = o.property_id
  ) choices
  where o.organization_id = p_org and o.owner_id = p_owner and e.reference_month = p_month
    and e.cancelled_at is null and e.settled_cents > 0;
$$;

create function gsi_private.owner_rent_statement(p_org uuid, p_month date, p_owner uuid)
returns table (
  lease_id uuid, property_id uuid, tenant text, property text, address text, rent bigint, paid bigint,
  administration_bps integer, administration bigint, expenses numeric, subtotal numeric,
  entry_id uuid, version integer, cancelled boolean
) language sql stable set search_path = '' as $$
  with expenses as (
    select e.lease_id, sum(e.amount) as amount
    from gsi_private.owner_rent_expenses(p_org, p_month, p_owner) e
    where e.lease_id is not null group by e.lease_id
  )
  select r.lease_id, r.property_id, r.tenant, r.property, r.address, r.rent, r.paid,
    r.administration_bps, fee.amount, coalesce(e.amount, 0),
    r.rent - fee.amount - coalesce(e.amount, 0), r.entry_id, r.version, r.cancelled
  from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r
  left join expenses e on e.lease_id = r.lease_id
  cross join lateral (select round(r.rent::numeric * r.administration_bps / 10000)::bigint as amount) fee;
$$;

create function public.owner_rent_list(p_org uuid, p_month date, p_query text, p_page integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with matching as materialized (
    select id, name from public.registry_records r
    where r.organization_id = p_org and r.kind = 'owner'
      and strpos(lower(r.name), lower(left(coalesce(p_query, ''), 120))) > 0
  ), selected as (
    select id, name from matching order by lower(name), id
    limit 20 offset (greatest(0, least(coalesce(p_page, 1), 100000) - 1) * 20)
  ), rows as (
    select o.id, o.name, totals.tenancies, totals.rent, totals.paid, totals.subtotal from selected o
    cross join lateral (
      select count(*) filter (where not r.cancelled) as tenancies,
        coalesce(sum(r.rent) filter (where not r.cancelled), 0)::text as rent,
        coalesce(sum(r.paid), 0)::text as paid,
        coalesce(sum(r.subtotal) filter (where not r.cancelled), 0)::text as subtotal
      from gsi_private.owner_rent_statement(p_org, p_month, o.id) r
    ) totals
  )
  select jsonb_build_object(
    'count', (select count(*) from matching),
    'rows', coalesce((select jsonb_agg(to_jsonb(rows) order by lower(rows.name), rows.id) from rows), '[]')
  )
  where exists (select 1 from public.organization_members
    where organization_id = p_org and user_id = auth.uid() and active);
$$;

create function public.owner_rent_detail(
  p_org uuid, p_owner uuid, p_month date, p_page integer, p_expense_page integer
) returns jsonb language sql stable security definer set search_path = '' as $$
  with matched as materialized (
    select * from gsi_private.owner_rent_statement(p_org, p_month, p_owner)
  ), page as (
    select lease_id, property_id, tenant, property, address,
      rent::text, paid::text, administration_bps, administration::text, expenses::text, subtotal::text,
      entry_id, version, cancelled
    from matched order by lower(tenant), lower(property), lease_id
    limit 15 offset (greatest(0, least(coalesce(p_page, 1), 100000) - 1) * 15)
  ), expenses as materialized (
    select * from gsi_private.owner_rent_expenses(p_org, p_month, p_owner)
  ), expense_page as (
    select expense_id, description, property, amount::text, lease_id, choices
    from expenses where choice_count <> 1
    order by lease_id is null desc, lower(description), expense_id
    limit 15 offset (greatest(0, least(coalesce(p_expense_page, 1), 100000) - 1) * 15)
  )
  select jsonb_build_object(
    'owner', o.name,
    'count', (select count(*) from matched),
    'rent', (select coalesce(sum(rent) filter (where not cancelled), 0)::text from matched),
    'paid', (select coalesce(sum(paid), 0)::text from matched),
    'administration', (select coalesce(sum(administration) filter (where not cancelled), 0)::text from matched),
    'expenses', (select coalesce(sum(expenses) filter (where not cancelled), 0)::text from matched),
    'subtotal', (select coalesce(sum(subtotal) filter (where not cancelled), 0)::text from matched),
    'unallocated', (select coalesce(sum(amount) filter (where lease_id is null), 0)::text from expenses),
    'expense_count', (select count(*) from expenses where choice_count <> 1),
    'expense_rows', coalesce((select jsonb_agg(to_jsonb(expense_page)
      order by expense_page.lease_id is null desc, lower(expense_page.description), expense_page.expense_id)
      from expense_page), '[]'),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by lower(page.tenant), lower(page.property), page.lease_id) from page), '[]')
  )
  from public.registry_records o
  where o.organization_id = p_org and o.id = p_owner and o.kind = 'owner'
    and exists (select 1 from public.organization_members
      where organization_id = p_org and user_id = auth.uid() and active);
$$;

create function public.owner_rent_allocate_expense(
  p_org uuid, p_owner uuid, p_month date, p_expense uuid, p_lease uuid
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_expense record;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  perform 1 from public.owner_expenses o
    join public.finance_entries e on (e.organization_id, e.id) = (o.organization_id, o.entry_id)
    where o.organization_id = p_org and o.owner_id = p_owner and o.entry_id = p_expense
      and e.reference_month = p_month and e.cancelled_at is null and e.settled_cents > 0
    for update of e;
  if not found then raise exception 'Esta despesa paga não está disponível na competência.' using errcode = 'P0002'; end if;
  select * into v_expense from gsi_private.owner_rent_expenses(p_org, p_month, p_owner) e
    where e.expense_id = p_expense;
  if v_expense.choice_count < 2 or not (v_expense.choices @> jsonb_build_array(jsonb_build_object('lease_id', p_lease))) then
    raise exception 'Selecione um inquilino vinculado a este imóvel na competência.' using errcode = '22023';
  end if;
  if v_expense.lease_id is distinct from p_lease then
    insert into public.owner_rent_expense_allocations (organization_id, expense_entry_id, lease_id, reference_month, changed_by)
      values (p_org, p_expense, p_lease, p_month, auth.uid());
  end if;
end;
$$;

revoke execute on function gsi_private.snapshot_lease_administration(),
  gsi_private.owner_rent_rows(uuid, date, uuid),
  gsi_private.owner_rent_expenses(uuid, date, uuid),
  gsi_private.owner_rent_statement(uuid, date, uuid),
  public.owner_rent_list(uuid, date, text, integer),
  public.owner_rent_detail(uuid, uuid, date, integer, integer),
  public.owner_rent_allocate_expense(uuid, uuid, date, uuid, uuid) from public, anon, authenticated;
grant execute on function public.owner_rent_list(uuid, date, text, integer),
  public.owner_rent_detail(uuid, uuid, date, integer, integer),
  public.owner_rent_allocate_expense(uuid, uuid, date, uuid, uuid) to authenticated;
