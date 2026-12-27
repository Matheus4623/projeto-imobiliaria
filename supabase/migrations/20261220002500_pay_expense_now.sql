-- Uma saída avulsa cadastrada em Saídas gerais já foi paga. Cadastro e baixa são atômicos.
create function public.finance_pay_now(p_org uuid,p_key uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_date date := (p_data->>'occurred_on')::date;
  v_category uuid;
  v_entry uuid;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_key is null or jsonb_typeof(p_data) is distinct from 'object' or v_date is null
    or v_date<date '2000-01-01' or v_date>least(date '2099-12-31',(now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'Informe a data em que a despesa foi paga.' using errcode='22023';
  end if;
  select id into v_category from public.finance_options
    where organization_id=p_org and kind='expense_category' and lower(name)='despesas avulsas' and active and id=(p_data->>'category_id')::uuid;
  if v_category is null then
    raise exception 'Selecione Despesas avulsas.' using errcode='22023';
  end if;
  v_entry := (public.finance_write(p_org,p_key,'create',jsonb_build_object(
    'direction','outflow','description',p_data->>'description','expected_cents',p_data->>'expected_cents',
    'due_on',v_date,'reference_month',date_trunc('month',v_date)::date,
    'category_id',v_category,'cost_center_id',p_data->>'cost_center_id','counterparty',p_data->>'counterparty','notes',p_data->>'notes'))->>'id')::uuid;
  return public.finance_payable_settle(p_org,md5('finance.pay-now.settle:'||p_org::text||':'||p_key::text)::uuid,
    jsonb_build_object('id',v_entry,'amount_cents',p_data->>'expected_cents','occurred_on',v_date));
end;
$$;
revoke execute on function public.finance_pay_now(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finance_pay_now(uuid,uuid,jsonb) to authenticated;

