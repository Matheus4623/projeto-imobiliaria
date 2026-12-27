-- Repasses mensais guardam a competência original; a data de vencimento é a data efetiva da transferência.
create function public.finance_monthly_payout_cash_months(p_org uuid)
returns table(entry_id uuid,cash_month date) language sql stable security definer set search_path='' as $$
  select p.entry_id,date_trunc('month',e.due_on)::date
  from public.owner_monthly_payouts p
  join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
  where p.organization_id=p_org and exists(
    select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active
  );
$$;
revoke execute on function public.finance_monthly_payout_cash_months(uuid) from public,anon,authenticated;
grant execute on function public.finance_monthly_payout_cash_months(uuid) to authenticated;

create or replace function public.owner_monthly_payout_list(p_org uuid, p_month date, p_query text, p_page integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with matched as (
    select p.entry_id, p.owner_id, o.name as owner, p.reference_month, e.due_on as paid_on,
      coalesce(origins.months, array[p.reference_month]) as origin_months,
      p.subtotal_cents::text as subtotal, p.iptu_cents::text as iptu,
      e.expected_cents, e.settled_cents, e.status
    from public.owner_monthly_payouts p
    join public.registry_records o on (o.organization_id, o.id) = (p.organization_id, p.owner_id)
    join public.finance_entry_status e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    left join lateral (
      select array_agg(distinct source.reference_month order by source.reference_month) as months
      from public.owner_monthly_payout_sources s
      join public.finance_entries source on (source.organization_id,source.id)=(s.organization_id,s.source_entry_id)
      where s.organization_id=p.organization_id and s.payout_entry_id=p.entry_id and s.kind in ('rent','iptu')
    ) origins on true
    where p.organization_id = p_org and (p_month is null or (e.due_on >= p_month and e.due_on < p_month + interval '1 month'))
      and strpos(lower(o.name), lower(left(coalesce(p_query, ''), 120))) > 0
  ), page as (
    select entry_id, owner_id, owner, reference_month, paid_on, origin_months, subtotal, iptu,
      expected_cents::text as expected, settled_cents::text as settled, status
    from matched order by paid_on desc, reference_month desc, owner, entry_id
    limit 15 offset (greatest(1, least(coalesce(p_page,1),100000))-1)*15
  )
  select jsonb_build_object('count', (select count(*) from matched),
    'paid', (select coalesce(sum(settled_cents),0)::text from matched where status <> 'cancelled'),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by paid_on desc, reference_month desc, owner, entry_id) from page), '[]'))
  where exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active);
$$;

create or replace function public.finance_list_period(
  p_org uuid, p_direction public.cash_direction, p_open_only boolean, p_month date,
  p_search text, p_status text, p_category uuid, p_page integer, p_recurring uuid, p_include_overdue boolean
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with owner_expenses as materialized (
    select * from public.finance_owner_expense_labels(p_org) where p_direction='outflow'
  ), payout_months as materialized (
    select * from public.finance_monthly_payout_cash_months(p_org) where p_direction='outflow' and not p_open_only
  ), labeled as (
    select e.*, case when x.entry_id is not null then 'Despesa do proprietário' else e.category_name end as display_category,
      coalesce(x.owner_name,e.counterparty) as display_counterparty, coalesce(x.category_id,e.category_id) as display_category_id,
      coalesce(p.cash_month,e.reference_month) as display_month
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


