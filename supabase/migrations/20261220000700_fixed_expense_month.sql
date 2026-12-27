create function public.finance_recurring_month(p_org uuid,p_month date)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'recurring_id',recurring_id,'description',description,
    'due_on',due_on,'expected',expected_cents::text,'settled',settled_cents::text,'status',status)
    order by due_on,id),'[]'::jsonb)
  from public.finance_entry_status
  where organization_id=p_org and direction='outflow' and recurring_id is not null and reference_month=p_month;
$$;
revoke execute on function public.finance_recurring_month(uuid,date) from public,anon,authenticated;
grant execute on function public.finance_recurring_month(uuid,date) to authenticated;

create function public.finance_recurring_settle(p_org uuid,p_key uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_entry uuid := (p_data->>'id')::uuid;
  v_bank uuid;
  v_method uuid;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if not exists(select 1 from public.finance_entries where organization_id=p_org and id=v_entry and direction='outflow' and recurring_id is not null) then
    raise exception 'Despesa fixa indisponível.' using errcode='P0002';
  end if;
  insert into public.finance_options(organization_id,kind,name) values
    (p_org,'bank_account','Não informada (despesa fixa)'), (p_org,'payment_method','Não informado (despesa fixa)')
  on conflict (organization_id,kind,lower(name)) do nothing;
  select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)=lower('Não informada (despesa fixa)');
  select id into strict v_method from public.finance_options where organization_id=p_org and kind='payment_method' and lower(name)=lower('Não informado (despesa fixa)');
  update public.finance_options set active=true where organization_id=p_org and id in (v_bank,v_method) and not active;
  return public.finance_write(p_org,p_key,'settle',jsonb_build_object(
    'id',v_entry,'amount_cents',p_data->>'amount_cents','occurred_on',p_data->>'occurred_on',
    'bank_account_id',v_bank,'payment_method_id',v_method));
end;
$$;
revoke execute on function public.finance_recurring_settle(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finance_recurring_settle(uuid,uuid,jsonb) to authenticated;

create or replace function public.finance_options_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'active', active)
    order by kind, name, id), '[]'::jsonb)
  from public.finance_options where organization_id = p_org
    and not (kind = 'bank_account' and lower(name) in (
      lower('Não informada (despesa de aluguel)'), lower('Não informada (despesa fixa)'), lower('Não informada (recebimento de aluguel)'), lower('Não informada (repasse de aluguel)')
    ))
    and not (kind = 'payment_method' and lower(name) in (
      lower('Não informado (despesa de aluguel)'), lower('Não informado (despesa fixa)'), lower('Não informado (recebimento de aluguel)'), lower('Não informado (repasse de aluguel)')
    ));
$$;
