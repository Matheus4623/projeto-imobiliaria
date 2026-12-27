-- Uma entrada avulsa registrada pela tela já representa um recebimento no caixa.
create function public.finance_receive_now(p_org uuid,p_key uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_date date:=(p_data->>'occurred_on')::date;
  v_category uuid:=(p_data->>'category_id')::uuid;
  v_entry uuid;
  v_bank uuid;
  v_method uuid;
  v_settle_key uuid;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_key is null or jsonb_typeof(p_data) is distinct from 'object' or v_date is null
    or v_date<date '2000-01-01' or v_date>(now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Informe a data em que o valor foi recebido.' using errcode='22023';
  end if;
  if exists(select 1 from public.finance_options where organization_id=p_org and id=v_category and kind='income_category'
    and lower(name) in ('aluguéis','aluguéis antecipados','iptu recebido')) then
    raise exception 'Registre este recebimento em Financeiro → Aluguéis.' using errcode='22023';
  end if;
  v_entry:=(public.finance_write(p_org,p_key,'create',jsonb_build_object(
    'direction','inflow','description',p_data->>'description','expected_cents',p_data->>'expected_cents',
    'due_on',v_date,'reference_month',date_trunc('month',v_date)::date,
    'category_id',v_category,'cost_center_id',p_data->>'cost_center_id','counterparty',p_data->>'counterparty',
    'notes',p_data->>'notes','received_directly',true))->>'id')::uuid;

  insert into public.finance_options(organization_id,kind,name) values
    (p_org,'bank_account','Não informada (entrada)'),(p_org,'payment_method','Não informado (entrada)')
    on conflict(organization_id,kind,lower(name)) do nothing;
  select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)=lower('Não informada (entrada)');
  select id into strict v_method from public.finance_options where organization_id=p_org and kind='payment_method' and lower(name)=lower('Não informado (entrada)');
  update public.finance_options set active=true where organization_id=p_org and id in (v_bank,v_method) and not active;

  -- A mesma chave de cadastro sempre confirma a mesma movimentação.
  v_settle_key:=md5('finance.receive-now.settle:'||p_org::text||':'||p_key::text)::uuid;
  return public.finance_write(p_org,v_settle_key,'settle',jsonb_build_object(
    'id',v_entry,'amount_cents',p_data->>'expected_cents','occurred_on',v_date,
    'bank_account_id',v_bank,'payment_method_id',v_method));
end;
$$;
revoke execute on function public.finance_receive_now(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finance_receive_now(uuid,uuid,jsonb) to authenticated;

create or replace function public.finance_options_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'active', active)
    order by kind, name, id), '[]'::jsonb)
  from public.finance_options where organization_id = p_org
    and not (kind = 'bank_account' and lower(name) in (
      lower('Não informada (despesa de aluguel)'), lower('Não informada (despesa fixa)'), lower('Não informada (pagamento)'), lower('Não informada (entrada)'), lower('Não informada (recebimento de aluguel)'), lower('Não informada (repasse de aluguel)')
    ))
    and not (kind = 'payment_method' and lower(name) in (
      lower('Não informado (despesa de aluguel)'), lower('Não informado (despesa fixa)'), lower('Não informado (pagamento)'), lower('Não informado (entrada)'), lower('Não informado (recebimento de aluguel)'), lower('Não informado (repasse de aluguel)')
    ));
$$;
