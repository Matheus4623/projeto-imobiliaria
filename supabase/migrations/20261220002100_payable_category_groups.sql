create or replace function public.finance_payables_list(
  p_org uuid, p_month date,
  p_search text, p_status text, p_category uuid, p_page integer, p_recurring uuid, p_include_overdue boolean, p_kind text
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with owner_expenses as materialized (
    select * from public.finance_owner_expense_labels(p_org) 
  ), labeled as (
    select e.*, case when x.entry_id is not null then 'Despesa do proprietário' else e.category_name end as display_category,
      coalesce(x.owner_name,e.counterparty) as display_counterparty, coalesce(x.category_id,e.category_id) as display_category_id
    from public.finance_entry_status e left join owner_expenses x on x.entry_id=e.id
    where e.organization_id=p_org and e.direction='outflow'
  ), filtered as materialized (
    select id, description, display_category as category_name, display_counterparty as counterparty, due_on, reference_month,
      expected_cents, settled_cents, status, recurring_id
    from labeled
    where (p_month is null or (due_on >= p_month and due_on < p_month + interval '1 month')
      or (p_include_overdue and due_on < p_month and status='overdue'))
      and (p_status is null or (p_status='open' and cancelled_at is null and settled_cents<expected_cents)
        or (p_status='not_cancelled' and status<>'cancelled') or status=p_status)
      and (p_kind is null or (p_kind='fixa' and recurring_id is not null) or (p_kind='avulsa' and recurring_id is null) or (p_kind='gran-sul' and lower(display_category)='despesas fixas gran sul') or (p_kind='avulsas' and lower(display_category)='despesas avulsas') or (p_kind='vanilson' and lower(display_category)='despesas vanilson'))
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
    select id, description, category_name, counterparty, due_on, reference_month, status, recurring_id,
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


