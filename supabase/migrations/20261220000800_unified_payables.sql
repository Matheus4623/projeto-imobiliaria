create function public.finance_payables_list(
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
      and (p_kind is null or (p_kind='fixa' and recurring_id is not null) or (p_kind='avulsa' and recurring_id is null))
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

revoke execute on function public.finance_payables_list(uuid,date,text,text,uuid,integer,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.finance_payables_list(uuid,date,text,text,uuid,integer,uuid,boolean,text) to authenticated;

create function public.finance_payable_settle(p_org uuid,p_key uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_entry public.finance_entries%rowtype;
  v_bank uuid;
  v_method uuid;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  select * into v_entry from public.finance_entries where organization_id=p_org and id=(p_data->>'id')::uuid and direction='outflow';
  if not found then raise exception 'Despesa indisponível.' using errcode='P0002'; end if;
  if v_entry.recurring_id is not null then
    return public.finance_recurring_settle(p_org,p_key,p_data);
  end if;
  insert into public.finance_options(organization_id,kind,name) values
    (p_org,'bank_account','Não informada (pagamento)'),(p_org,'payment_method','Não informado (pagamento)')
    on conflict (organization_id,kind,lower(name)) do nothing;
  select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)=lower('Não informada (pagamento)');
  select id into strict v_method from public.finance_options where organization_id=p_org and kind='payment_method' and lower(name)=lower('Não informado (pagamento)');
  update public.finance_options set active=true where organization_id=p_org and id in (v_bank,v_method) and not active;
  return public.finance_write(p_org,p_key,'settle',jsonb_build_object(
    'id',v_entry.id,'amount_cents',p_data->>'amount_cents','occurred_on',p_data->>'occurred_on',
    'bank_account_id',v_bank,'payment_method_id',v_method));
end;
$$;
revoke execute on function public.finance_payable_settle(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finance_payable_settle(uuid,uuid,jsonb) to authenticated;

create or replace function public.finance_options_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'active', active)
    order by kind, name, id), '[]'::jsonb)
  from public.finance_options where organization_id = p_org
    and not (kind = 'bank_account' and lower(name) in (
      lower('Não informada (despesa de aluguel)'), lower('Não informada (despesa fixa)'), lower('Não informada (pagamento)'), lower('Não informada (recebimento de aluguel)'), lower('Não informada (repasse de aluguel)')
    ))
    and not (kind = 'payment_method' and lower(name) in (
      lower('Não informado (despesa de aluguel)'), lower('Não informado (despesa fixa)'), lower('Não informado (pagamento)'), lower('Não informado (recebimento de aluguel)'), lower('Não informado (repasse de aluguel)')
    ));
$$;
