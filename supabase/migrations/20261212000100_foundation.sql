create type public.organization_role as enum ('admin', 'finance', 'viewer');
create type public.cash_direction as enum ('inflow', 'outflow');

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.organization_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index organization_members_active_user_idx
  on public.organization_members (user_id, organization_id) where active;

-- Eventos efetivos de caixa. O fluxo de escrita e as relações com obrigações
-- serão adicionados na fase financeira, por operação transacional no banco.
create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  direction public.cash_direction not null,
  amount_cents bigint not null check (amount_cents between 1 and 9007199254740991),
  occurred_on date not null,
  description text not null check (char_length(trim(description)) between 1 and 240),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  unique (organization_id, id)
);

create index cash_movements_organization_date_idx
  on public.cash_movements (organization_id, occurred_on desc, created_at desc, id desc);

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.cash_movements enable row level security;

revoke all on public.organizations, public.organization_members, public.cash_movements
  from public, anon, authenticated;
grant select on public.organizations, public.organization_members, public.cash_movements
  to authenticated;

create policy own_active_memberships on public.organization_members
  for select to authenticated
  using (user_id = (select auth.uid()) and active);

create policy member_organizations on public.organizations
  for select to authenticated
  using (exists (
    select 1 from public.organization_members as m where m.organization_id = organizations.id
  ));

create policy member_cash_movements on public.cash_movements
  for select to authenticated
  using (exists (
    select 1 from public.organization_members as m where m.organization_id = cash_movements.organization_id
  ));

create function public.dashboard_cash_summary(p_organization_id uuid, p_month date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_end date;
  v_start date;
  v_result jsonb;
begin
  if p_month is null or extract(day from p_month) <> 1
    or p_month < date '2000-01-01' or p_month > date '2099-12-01' then
    raise exception 'Período inválido' using errcode = '22023';
  end if;

  if not exists (select 1 from public.organizations where id = p_organization_id) then
    raise exception 'Organização indisponível' using errcode = '42501';
  end if;

  v_end := (p_month + interval '1 month')::date;
  v_start := (p_month - interval '5 months')::date;

  with totals as (
    select date_trunc('month', occurred_on::timestamp)::date as month,
      coalesce(sum(amount_cents) filter (where direction = 'inflow'), 0)::text as inflow,
      coalesce(sum(amount_cents) filter (where direction = 'outflow'), 0)::text as outflow
    from public.cash_movements
    where organization_id = p_organization_id and occurred_on >= v_start and occurred_on < v_end
    group by 1
  ), periods as (
    select day::date as month from generate_series(v_start::timestamp, p_month::timestamp, interval '1 month') as day
  ), latest as (
    select id, occurred_on, direction, description, amount_cents::text as amount, created_at
    from public.cash_movements
    where organization_id = p_organization_id and occurred_on >= p_month and occurred_on < v_end
    order by occurred_on desc, created_at desc, id desc
    limit 5
  )
  select jsonb_build_object(
    'series', (select jsonb_agg(jsonb_build_object(
      'month', p.month, 'inflow', coalesce(t.inflow, '0'), 'outflow', coalesce(t.outflow, '0')
    ) order by p.month) from periods p left join totals t using (month)),
    'recent', coalesce((
      select jsonb_agg(to_jsonb(l) - 'created_at' order by l.occurred_on desc, l.created_at desc, l.id desc)
      from latest l
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke execute on function public.dashboard_cash_summary(uuid, date) from public, anon;
grant execute on function public.dashboard_cash_summary(uuid, date) to authenticated;
