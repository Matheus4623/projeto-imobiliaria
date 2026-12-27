create or replace function public.dashboard_cash_summary(p_organization_id uuid, p_month date)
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

  with valid_cash as (
    select m.* from public.cash_movements m where m.organization_id=p_organization_id and m.occurred_on>=v_start and m.occurred_on<v_end
      and not (m.reverses_id is not null and coalesce(m.reversal_reason,'')='Correção da quantidade de boletos compensados')
      and not exists(select 1 from public.cash_movements r where r.organization_id=m.organization_id and r.reverses_id=m.id and r.reversal_reason='Correção da quantidade de boletos compensados')
  ), totals as (
    select date_trunc('month', occurred_on::timestamp)::date as month,
      coalesce(sum(amount_cents) filter (where direction = 'inflow'), 0)::text as inflow,
      coalesce(sum(amount_cents) filter (where direction = 'outflow'), 0)::text as outflow
    from valid_cash
    where organization_id = p_organization_id and occurred_on >= v_start and occurred_on < v_end
    group by 1
  ), periods as (
    select day::date as month from generate_series(v_start::timestamp, p_month::timestamp, interval '1 month') as day
  ), latest as (
    select id, occurred_on, direction, description, amount_cents::text as amount, created_at
    from valid_cash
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


