create function public.finance_payable_alerts(p_org uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with today as (select (now() at time zone 'America/Sao_Paulo')::date as day)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'description',e.description,'counterparty',coalesce(o.owner_name,e.counterparty),
    'due_on',e.due_on,'balance',(e.expected_cents-e.settled_cents)::text,
    'status',case when e.due_on<t.day then 'overdue' else 'today' end
  ) order by e.due_on,e.id),'[]'::jsonb)
  from public.finance_entry_status e
  cross join today t
  left join public.finance_owner_expense_labels(p_org) o on o.entry_id=e.id
  where e.organization_id=p_org and e.direction='outflow' and e.cancelled_at is null
    and e.settled_cents<e.expected_cents and e.due_on<=t.day;
$$;
revoke execute on function public.finance_payable_alerts(uuid) from public,anon,authenticated;
grant execute on function public.finance_payable_alerts(uuid) to authenticated;
