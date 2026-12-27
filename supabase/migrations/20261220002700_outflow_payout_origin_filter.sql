-- O repasse misto pertence ao grupo anterior quando inclui qualquer competência anterior.
-- Cada transferência é exibida integralmente em apenas um grupo.
create function public.finance_payout_periods(p_org uuid)
returns table(entry_id uuid,cash_month date,has_previous boolean)
language sql stable security definer set search_path='' as $$
  with payouts as (
    select p.entry_id,date_trunc('month',e.due_on)::date as cash_month,
      coalesce((select min(source.reference_month) from public.owner_monthly_payout_sources s
        join public.finance_entries source on (source.organization_id,source.id)=(s.organization_id,s.source_entry_id)
        where s.organization_id=p.organization_id and s.payout_entry_id=p.entry_id and s.kind in ('rent','iptu')),p.reference_month) < date_trunc('month',e.due_on)::date as has_previous
    from public.owner_monthly_payouts p
    join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
    where p.organization_id=p_org
    union all
    select p.entry_id,date_trunc('month',p.paid_on)::date,p.reference_month<date_trunc('month',p.paid_on)::date
    from public.agreement_payouts p where p.organization_id=p_org
  )
  select * from payouts where exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active);
$$;
revoke execute on function public.finance_payout_periods(uuid) from public,anon,authenticated;
grant execute on function public.finance_payout_periods(uuid) to authenticated;

create function public.finance_list_period_filtered(
  p_org uuid, p_direction public.cash_direction, p_open_only boolean, p_month date,
  p_search text, p_status text, p_category uuid, p_page integer, p_recurring uuid, p_include_overdue boolean, p_broker uuid, p_payout_origin text
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with owner_expenses as materialized (
    select * from public.finance_owner_expense_labels(p_org) where p_direction='outflow'
  ), payout_months as materialized (
    select * from public.finance_payout_periods(p_org) where p_direction='outflow' and not p_open_only
  ), broker_entries as materialized (
    select * from public.finance_broker_entry_ids(p_org,p_broker) where p_broker is not null and p_direction='outflow'
  ), labeled as (
    select e.*, case when x.entry_id is not null then 'Despesa do proprietário' else e.category_name end as display_category,
      coalesce(x.owner_name,e.counterparty) as display_counterparty, coalesce(x.category_id,e.category_id) as display_category_id,
      coalesce(p.cash_month,e.reference_month) as display_month,
      coalesce(p.has_previous,e.reference_month<date_trunc('month',e.due_on)::date) as has_previous
    from public.finance_entry_status e left join owner_expenses x on x.entry_id=e.id
    left join payout_months p on p.entry_id=e.id
    where e.organization_id=p_org and e.direction=p_direction
  ), filtered as materialized (
    select id, description, display_category as category_name, display_counterparty as counterparty, due_on, reference_month,
      expected_cents, settled_cents, status
    from labeled
    where (not p_open_only or (cancelled_at is null and settled_cents < expected_cents))
      and (p_month is null or (case when p_open_only then
        (due_on >= p_month and due_on < p_month + interval '1 month') or (p_include_overdue and p_direction = 'outflow' and due_on < p_month and status = 'overdue') else display_month = p_month end))
      and (p_status is null or (p_status = 'not_cancelled' and status <> 'cancelled') or status = p_status)
      and (p_category is null or display_category_id = p_category)
      and (p_broker is null or id in (select entry_id from broker_entries))
      and (p_payout_origin is null or (lower(display_category)='repasses aos proprietários'
        and ((p_payout_origin='anterior' and has_previous) or (p_payout_origin='atual' and not has_previous))))
      and (p_recurring is null or recurring_id = p_recurring)
      and (coalesce(p_search, '') = '' or
        strpos(lower(concat_ws(' ', description, display_counterparty, display_category)), lower(left(p_search, 100))) > 0)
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


revoke execute on function public.finance_list_period_filtered(uuid,public.cash_direction,boolean,date,text,text,uuid,integer,uuid,boolean,uuid,text) from public,anon,authenticated;
grant execute on function public.finance_list_period_filtered(uuid,public.cash_direction,boolean,date,text,text,uuid,integer,uuid,boolean,uuid,text) to authenticated;

create or replace function public.finance_list_period_by_broker(
  p_org uuid,p_direction public.cash_direction,p_open_only boolean,p_month date,
  p_search text,p_status text,p_category uuid,p_page integer,p_recurring uuid,p_include_overdue boolean,p_broker uuid
) returns jsonb language sql stable security invoker set search_path='' as $$
  select public.finance_list_period_filtered(p_org,p_direction,p_open_only,p_month,p_search,p_status,p_category,p_page,p_recurring,p_include_overdue,p_broker,null);
$$;
