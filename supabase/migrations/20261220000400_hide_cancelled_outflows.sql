create or replace function public.finance_list(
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
      and (p_status is null or (p_status = 'not_cancelled' and status <> 'cancelled') or status = p_status)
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
