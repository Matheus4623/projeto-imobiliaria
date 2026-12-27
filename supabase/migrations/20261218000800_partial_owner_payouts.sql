-- Repasses parciais ou complementares usam o saldo líquido efetivamente disponível.
alter function gsi_private.owner_monthly_payout_summary(uuid,uuid,date) rename to owner_monthly_payout_summary_before_partial;
create function gsi_private.owner_monthly_payout_summary(p_org uuid,p_owner uuid,p_month date)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  v_base jsonb:=gsi_private.owner_monthly_payout_summary_before_partial(p_org,p_owner,p_month);
  v_paid numeric;
  v_reserved numeric;
  v_tax_allocated numeric;
  v_count bigint;
  v_open boolean;
  v_balance numeric;
  v_iptu numeric;
begin
  select coalesce(sum(e.settled_cents),0),coalesce(sum(e.expected_cents),0),
    coalesce(sum(least(p.iptu_cents,e.expected_cents)),0),count(*),
    coalesce(bool_or(e.settled_cents<e.expected_cents),false)
  into v_paid,v_reserved,v_tax_allocated,v_count,v_open
  from public.owner_monthly_payouts p
  join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
  where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null;
  v_balance:=(v_base->>'suggested')::numeric-v_reserved;
  v_iptu:=least(greatest(v_balance,0),greatest(0,(v_base->>'iptu')::numeric-v_tax_allocated));
  return v_base||jsonb_build_object(
    'subtotal',(v_balance-v_iptu)::text,'iptu',v_iptu::text,'suggested',v_balance::text,
    'paid_total',v_paid::text,'payout_count',v_count,'open_payout',v_open,
    'snapshot',(v_base->'snapshot')||jsonb_build_object(
      'pending_count',(v_base->>'pending')::int,'previous_payouts',v_paid,
      'available_balance',v_balance));
end;
$$;
revoke execute on function gsi_private.owner_monthly_payout_summary(uuid,uuid,date) from public,anon,authenticated;

create or replace function public.owner_monthly_payout_status(p_org uuid,p_owner uuid,p_month date)
returns jsonb language sql stable security definer set search_path='' as $$
  select gsi_private.owner_monthly_payout_summary(p_org,p_owner,p_month)-'snapshot'
  where exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active)
    and exists(select 1 from public.registry_records where organization_id=p_org and id=p_owner and kind='owner');
$$;

-- Os repasses registram a composição cumulativa. Uma despesa já usada
-- continua deduzida uma única vez mesmo se estiver em mais de um demonstrativo.
create or replace view gsi_private.owner_expense_balances as
  select o.organization_id, o.entry_id, o.property_id, o.owner_id, e.description, e.status,
    e.due_on, e.expected_cents, e.settled_cents,
    coalesce(discounts.amount_cents, 0) as deducted_cents,
    e.settled_cents - coalesce(discounts.amount_cents, 0) as available_cents
  from public.owner_expenses o
  join public.finance_entry_status e on (e.organization_id, e.id) = (o.organization_id, o.entry_id)
  left join lateral (
    select sum(d.amount_cents) as amount_cents
    from (
      select d.amount_cents from public.owner_expense_deductions d
      join public.finance_entries p on (p.organization_id, p.id) = (d.organization_id, d.payout_entry_id)
      where d.organization_id = o.organization_id and d.expense_entry_id = o.entry_id and p.cancelled_at is null
      union all
      select max(s.amount_cents) from public.owner_monthly_payout_sources s
      join public.finance_entries p on (p.organization_id, p.id) = (s.organization_id, s.payout_entry_id)
      where s.organization_id = o.organization_id and s.source_entry_id = o.entry_id
        and s.kind = 'expense' and p.cancelled_at is null
    ) d
  ) discounts on true;

create or replace function gsi_private.guard_monthly_payout_sources() returns trigger
language plpgsql set search_path='' as $$
begin
  if exists (select 1 from public.owner_monthly_payout_sources s
      join public.finance_entries p on (p.organization_id,p.id)=(s.organization_id,s.payout_entry_id)
      where s.organization_id=old.organization_id and s.source_entry_id=old.id and p.cancelled_at is null
      and (
        (new.expected_cents,new.reference_month,new.category_id,new.cancelled_at)
          is distinct from (old.expected_cents,old.reference_month,old.category_id,old.cancelled_at)
        or new.settled_cents<old.settled_cents
        or (s.kind='expense' and new.settled_cents<>old.settled_cents)
      )) then
    raise exception 'Este lançamento está vinculado a um repasse. Estorne e cancele o repasse antes de alterá-lo.' using errcode='22023';
  end if;
  if (new.expected_cents,new.category_id,new.reference_month,new.counterparty,new.due_on)
    is distinct from (old.expected_cents,old.category_id,old.reference_month,old.counterparty,old.due_on)
    and exists(select 1 from public.owner_monthly_payouts p where p.organization_id=old.organization_id and p.entry_id=old.id) then
    raise exception 'Estorne e cancele o repasse para corrigir o valor, a data ou o proprietário.' using errcode='22023';
  end if;
  return new;
end;
$$;
create or replace function public.owner_rent_receive_statement(p_org uuid,p_owner uuid,p_lease uuid,p_month date,p_key uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := auth.uid();
  v_payload jsonb := p_data || jsonb_build_object('owner',p_owner,'lease',p_lease,'month',p_month);
  v_prior public.finance_commands%rowtype;
  v_row record;
  v_lease public.registry_records%rowtype;
  v_metadata jsonb;
  v_kind text;
  v_amount bigint;
  v_interest bigint := coalesce((p_data->>'interest_cents')::bigint,0);
  v_condo bigint := coalesce((p_data->>'condo_cents')::bigint,0);
  v_rent bigint := coalesce((p_data->>'amount_cents')::bigint,0);
  v_tax bigint := coalesce((p_data->>'iptu_cents')::bigint,0);
  v_category uuid;
  v_entry uuid;
  v_date date := (p_data->>'occurred_on')::date;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=v_actor and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_key is null or p_month is null or extract(day from p_month)<>1 or
    least(v_rent,v_tax,v_interest,v_condo)<0 or greatest(v_rent,v_tax,v_interest,v_condo)>9007199254740991 or
    v_rent+v_tax+v_interest+v_condo=0 then
    raise exception 'Informe os valores recebidos.' using errcode='22023';
  end if;
  insert into public.finance_commands(organization_id,request_id,actor_id,action,payload)
    values(p_org,p_key,v_actor,'owner_rent_statement',v_payload) on conflict do nothing;
  if not found then
    select * into strict v_prior from public.finance_commands where organization_id=p_org and request_id=p_key;
    if (v_prior.actor_id,v_prior.action,v_prior.payload) is distinct from (v_actor,'owner_rent_statement'::text,v_payload) then
      raise exception 'Identificador já utilizado.' using errcode='GSI02';
    end if;
    return p_lease;
  end if;
  select * into v_lease from public.registry_records where organization_id=p_org and id=p_lease and owner_id=p_owner and kind='lease' for update;
  if not found then raise exception 'Locação indisponível.' using errcode='P0002'; end if;
  perform 1 from public.registry_records where organization_id=p_org and id=v_lease.property_id for update;
  select * into v_row from gsi_private.received_rent_rows(p_org,p_owner,p_month) where lease_id=p_lease;
  if not found then raise exception 'Locação indisponível nesta competência.' using errcode='P0002'; end if;
  if v_condo>0 and (v_row.condo_destination is null or v_row.condo_destination not in ('owner','agency')
    or v_condo>v_row.condo_expected-v_row.condo_received) then
    raise exception 'Confira o condomínio e quem paga a guia no cadastro do imóvel.' using errcode='22023';
  end if;
  if v_condo>0 and exists(select 1 from public.lease_receipt_additions a
    join public.registry_records l on (l.organization_id,l.id)=(a.organization_id,a.lease_id)
    join public.finance_entries e on (e.organization_id,e.id)=(a.organization_id,a.entry_id)
    where a.organization_id=p_org and a.reference_month=p_month and a.kind='condo'
      and l.property_id=v_lease.property_id and a.lease_id<>p_lease and e.settled_cents>0 and e.cancelled_at is null) then
    raise exception 'O condomínio já foi recebido em outra locação deste imóvel.' using errcode='22023';
  end if;
  if v_rent>0 or v_tax>0 then
    perform public.owner_rent_receive_boleto(p_org,p_owner,p_lease,p_month,gen_random_uuid(),p_data);
  end if;
  v_metadata:=gsi_private.rent_receipt_metadata(p_org,p_key,p_data);
  foreach v_kind in array array['interest','condo'] loop
    v_amount:=case when v_kind='interest' then v_interest else v_condo end;
    if v_amount=0 then continue; end if;
    insert into public.finance_options(organization_id,kind,name)
      values(p_org,'income_category',case when v_kind='interest' then 'Multas e juros de aluguel' else 'Condomínio recebido' end)
      on conflict (organization_id,kind,lower(name)) do nothing;
    select id into strict v_category from public.finance_options where organization_id=p_org and kind='income_category'
      and name=case when v_kind='interest' then 'Multas e juros de aluguel' else 'Condomínio recebido' end;
    update public.finance_options set active=true where organization_id=p_org and id=v_category and not active;
    v_entry:=(public.finance_write(p_org,gen_random_uuid(),'create',jsonb_build_object(
      'direction','inflow','description',case when v_kind='interest' then 'Multas e juros · ' else 'Condomínio · ' end || left(v_lease.name,150),
      'expected_cents',v_amount::text,'reference_month',p_month,'due_on',v_date,'category_id',v_category))->>'id')::uuid;
    insert into public.lease_receipt_additions(organization_id,lease_id,reference_month,entry_id,kind,destination,expected_condo)
      values(p_org,p_lease,p_month,v_entry,v_kind,case when v_kind='interest' then 'owner' else v_row.condo_destination end,
        case when v_kind='condo' then v_row.condo_expected else 0 end);
    perform public.finance_write(p_org,gen_random_uuid(),'settle',v_metadata || jsonb_build_object('id',v_entry,'amount_cents',v_amount::text));
  end loop;
  update public.finance_commands set result=jsonb_build_object('lease',p_lease) where organization_id=p_org and request_id=p_key;
  return p_lease;
end;
$$;

create or replace function public.owner_monthly_discount_write(p_org uuid,p_owner uuid,p_month date,p_key uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_id uuid:=coalesce((p_data->>'id')::uuid,p_key);
  v_version integer:=coalesce((p_data->>'version')::integer,0);
  v_amount bigint:=(p_data->>'amount_cents')::bigint;
  v_description text:=trim(p_data->>'description');
  v_delete boolean:=coalesce((p_data->>'remove')::boolean,false);
  v_prior public.finance_commands%rowtype;
  v_payload jsonb:=p_data||jsonb_build_object('owner',p_owner,'month',p_month);
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_key is null or p_month is null or extract(day from p_month)<>1 then raise exception 'Competência inválida.' using errcode='22023'; end if;
  insert into public.finance_commands(organization_id,request_id,actor_id,action,payload)
    values(p_org,p_key,auth.uid(),'owner_monthly_discount',v_payload) on conflict do nothing;
  if not found then
    select * into strict v_prior from public.finance_commands where organization_id=p_org and request_id=p_key;
    if (v_prior.actor_id,v_prior.action,v_prior.payload) is distinct from (auth.uid(),'owner_monthly_discount'::text,v_payload) then
      raise exception 'Identificador já utilizado.' using errcode='GSI02';
    end if;
    return v_id;
  end if;
  perform 1 from public.registry_records where organization_id=p_org and id=p_owner and kind='owner' for update;
  if not found then raise exception 'Proprietário indisponível.' using errcode='P0002'; end if;
  if exists(select 1 from public.owner_monthly_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
    where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null
      and exists(select 1 from jsonb_array_elements(coalesce(p.snapshot->'discounts','[]')) d where (d->>'id')::uuid=v_id)) then
    raise exception 'Este desconto já foi utilizado em um repasse.' using errcode='22023';
  end if;
  if exists(select 1 from public.owner_monthly_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
    where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null)
    and (gsi_private.owner_monthly_payout_summary(p_org,p_owner,p_month)->>'pending')::int=0
    and (gsi_private.owner_monthly_payout_summary(p_org,p_owner,p_month)->>'suggested')::numeric<=0 then
    raise exception 'A competência já foi integralmente repassada.' using errcode='22023';
  end if;
  if not v_delete and (v_amount is null or v_amount not between 1 and 9007199254740991 or
    v_description is null or length(v_description) not between 1 and 200) then
    raise exception 'Informe a descrição e o valor do desconto.' using errcode='22023';
  end if;
  if v_version=0 and not v_delete then
    insert into public.owner_monthly_discounts(organization_id,owner_id,reference_month,id,description,amount_cents)
      values(p_org,p_owner,p_month,v_id,v_description,v_amount);
  else
    update public.owner_monthly_discounts set
      description=case when v_delete then description else v_description end,
      amount_cents=case when v_delete then amount_cents else v_amount end,
      cancelled_at=case when v_delete then now() end,version=version+1
    where organization_id=p_org and owner_id=p_owner and reference_month=p_month and id=v_id and version=v_version and cancelled_at is null;
    if not found then raise exception 'O desconto mudou. Atualize a tela.' using errcode='GSI01'; end if;
  end if;
  update public.finance_commands set result=jsonb_build_object('id',v_id) where organization_id=p_org and request_id=p_key;
  return v_id;
end;
$$;

create or replace function public.owner_monthly_payout_register(
  p_org uuid, p_owner uuid, p_month date, p_key uuid, p_data jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_owner text;
  v_summary jsonb;
  v_prior record;
  v_entry uuid;
  v_cancel uuid;
  v_category uuid;
  v_bank uuid;
  v_method uuid;
  v_amount bigint := (p_data->>'amount_cents')::bigint;
  v_date date := (p_data->>'paid_on')::date;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_key is null or p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01'
    or v_amount is null or v_amount not between 1 and 9007199254740991
    or v_date is null or v_date < date '2000-01-01' or v_date > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Informe o valor e a data efetiva do repasse.' using errcode = '22023';
  end if;

  -- Os recebimentos, imóveis e despesas usados no cálculo são travados para
  -- que dois operadores não registrem repasse sobre a mesma competência.
  perform 1 from public.registry_records l where l.organization_id = p_org and l.owner_id = p_owner
    and l.kind = 'lease' and exists (
      select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r where r.lease_id = l.id
    ) order by l.id for update;
  perform 1 from public.registry_records property where property.organization_id = p_org and property.kind = 'property'
    and (property.owner_id = p_owner or exists (
      select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r where r.property_id = property.id
    )) order by property.id for share;
  select name into v_owner from public.registry_records where organization_id = p_org and id = p_owner and kind = 'owner' for update;
  if not found then raise exception 'Proprietário indisponível.' using errcode = 'P0002'; end if;
  perform 1 from public.finance_entries e where e.organization_id = p_org and e.reference_month = p_month and (
    exists (select 1 from public.lease_forecasts f join public.registry_records l on (l.organization_id, l.id) = (f.organization_id, f.lease_id)
      where (f.organization_id, f.entry_id) = (e.organization_id, e.id) and l.owner_id = p_owner)
    or exists (select 1 from public.lease_iptu_charges c join public.registry_records l on (l.organization_id, l.id) = (c.organization_id, c.lease_id)
      where (c.organization_id, c.entry_id) = (e.organization_id, e.id) and l.owner_id = p_owner)
    or exists (select 1 from public.owner_expenses o where (o.organization_id, o.entry_id) = (e.organization_id, e.id) and o.owner_id = p_owner)
    or exists (select 1 from public.lease_receipt_additions a join public.registry_records l on (l.organization_id,l.id)=(a.organization_id,a.lease_id)
      where (a.organization_id,a.entry_id)=(e.organization_id,e.id) and l.owner_id=p_owner)
  ) order by e.id for update;

  -- A baixa de um repasse antigo de IPTU não pode concorrer com sua consolidação.
  perform 1 from public.lease_iptu_charges c
    join public.registry_records l on (l.organization_id, l.id) = (c.organization_id, c.lease_id)
    join public.cash_movements m on (m.organization_id, m.finance_entry_id) = (c.organization_id, c.entry_id)
    join public.lease_iptu_payouts p on (p.organization_id, p.source_movement_id) = (m.organization_id, m.id)
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.payout_entry_id)
    where c.organization_id = p_org and l.owner_id = p_owner and c.reference_month = p_month
      and e.cancelled_at is null order by e.id for update of e;

  select p.entry_id, p.owner_id, p.reference_month, e.expected_cents, e.due_on, c.actor_id into v_prior
    from public.owner_monthly_payouts p
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    join public.finance_commands c on (c.organization_id, c.request_id) = (p.organization_id, p.request_id)
    where p.organization_id = p_org and p.request_id = p_key;
  if found then
    if (v_prior.owner_id, v_prior.reference_month, v_prior.expected_cents, v_prior.due_on, v_prior.actor_id)
      is distinct from (p_owner, p_month, v_amount, v_date, auth.uid()) then
      raise exception 'O identificador já foi usado em outra solicitação.' using errcode = 'GSI02';
    end if;
    return v_prior.entry_id;
  end if;

  v_summary := gsi_private.owner_monthly_payout_summary(p_org, p_owner, p_month);
  if (v_summary->>'open_payout')::boolean then
    raise exception 'Regularize o repasse em aberto antes de registrar outro.' using errcode='22023';
  end if;
  if (v_summary->>'leases')::int=0 or v_amount>(v_summary->>'suggested')::numeric then
    raise exception 'O valor excede o saldo disponível para repasse.' using errcode='22023';
  end if;
  if (v_summary->>'legacy_conflict')::boolean then
    raise exception 'Existem repasses individuais ou despesas já vinculadas a repasses. Regularize-os antes de lançar o repasse mensal.' using errcode = '22023';
  end if;
  if (p_data->>'subtotal')::numeric is distinct from (v_summary->>'subtotal')::numeric
    or (p_data->>'iptu')::numeric is distinct from (v_summary->>'iptu')::numeric then
    raise exception 'O total mudou. Atualize a tela antes de confirmar o repasse.' using errcode = 'GSI01';
  end if;
  if v_date < (v_summary->>'latest_received_on')::date then
    raise exception 'A data do repasse deve ser igual ou posterior ao último recebimento.' using errcode = '22023';
  end if;

  -- Previsões individuais antigas de IPTU sem baixa são incorporadas ao
  -- repasse mensal. IPTU já transferido permanece no histórico e é deduzido.
  for v_cancel in
    select e.id from public.lease_iptu_charges c
    join public.registry_records l on (l.organization_id, l.id) = (c.organization_id, c.lease_id)
    join public.cash_movements m on (m.organization_id, m.finance_entry_id) = (c.organization_id, c.entry_id)
    join public.lease_iptu_payouts p on (p.organization_id, p.source_movement_id) = (m.organization_id, m.id)
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.payout_entry_id)
    where c.organization_id = p_org and l.owner_id = p_owner and c.reference_month = p_month
      and e.cancelled_at is null and e.settled_cents = 0
      and c.entry_id in (select (r->>'iptu_entry')::uuid from jsonb_array_elements(v_summary->'snapshot'->'tenants') r)
    order by e.id for update of e
  loop
    perform public.finance_write(p_org, gen_random_uuid(), 'cancel', jsonb_build_object(
      'id', v_cancel, 'reason', 'IPTU incorporado ao repasse mensal do proprietário'
    ));
  end loop;

  insert into public.finance_options (organization_id, kind, name) values
    (p_org, 'expense_category', 'Repasses aos proprietários'),
    (p_org, 'bank_account', 'Não informada (repasse de aluguel)'),
    (p_org, 'payment_method', 'Não informado (repasse de aluguel)')
    on conflict (organization_id, kind, lower(name)) do nothing;
  select id into strict v_category from public.finance_options where organization_id = p_org
    and kind = 'expense_category' and lower(name) = lower('Repasses aos proprietários');
  select id into strict v_bank from public.finance_options where organization_id = p_org
    and kind = 'bank_account' and lower(name) = lower('Não informada (repasse de aluguel)');
  select id into strict v_method from public.finance_options where organization_id = p_org
    and kind = 'payment_method' and lower(name) = lower('Não informado (repasse de aluguel)');
  update public.finance_options set active = true where organization_id = p_org and id in (v_category, v_bank, v_method) and not active;

  v_entry := (public.finance_write(p_org, p_key, 'create', jsonb_build_object(
    'direction', 'outflow', 'description', 'Repasse mensal · ' || left(v_owner, 170),
    'expected_cents', v_amount::text, 'due_on', v_date, 'reference_month', p_month,
    'category_id', v_category, 'counterparty', left(v_owner, 120)
  ))->>'id')::uuid;
  insert into public.owner_monthly_payouts (organization_id, owner_id, reference_month, entry_id, request_id, subtotal_cents, iptu_cents, snapshot)
    values (p_org, p_owner, p_month, v_entry, p_key, v_amount-least(v_amount,(v_summary->>'iptu')::numeric),
      least(v_amount,(v_summary->>'iptu')::numeric), v_summary->'snapshot');
  insert into public.owner_monthly_payout_sources (organization_id, payout_entry_id, source_entry_id, kind, amount_cents)
    select p_org, v_entry, (r->>'entry_id')::uuid, 'rent', (r->>'paid')::bigint
      from jsonb_array_elements(v_summary->'snapshot'->'tenants') r where (r->>'paid')::bigint > 0
    union all
    select p_org, v_entry, (r->>'iptu_entry')::uuid, 'iptu', (r->>'iptu_received')::bigint
      from jsonb_array_elements(v_summary->'snapshot'->'tenants') r where (r->>'iptu_received')::bigint > 0
    union all
    select p_org, v_entry, (e->>'expense_id')::uuid, 'expense', (e->>'amount')::bigint
      from jsonb_array_elements(v_summary->'snapshot'->'expenses') e where (e->>'amount')::bigint > 0;
  perform public.finance_write(p_org, gen_random_uuid(), 'settle', jsonb_build_object(
    'id', v_entry, 'amount_cents', v_amount::text, 'occurred_on', v_date,
    'bank_account_id', v_bank, 'payment_method_id', v_method
  ));
  return v_entry;
end;
$$;

create or replace function gsi_private.owner_overdue_rent_items(p_org uuid,p_owner uuid,p_month date)
returns table (reference_month date, lease_id uuid, tenant text, balance numeric)
language sql stable set search_path='' as $$
  with leases as materialized (
    select l.* from public.registry_records l
    where l.organization_id=p_org and l.kind='lease' and l.owner_id=p_owner
  ), eligible as materialized (
    select l.id as lease_id,p.reference_month::date as reference_month
    from leases l
    cross join lateral generate_series(
      date_trunc('month',l.starts_on::timestamp),
      least(date_trunc('month',l.ends_on::timestamp),p_month-interval '1 month',
        date_trunc('month',now() at time zone 'America/Sao_Paulo')),
      interval '1 month'
    ) p(reference_month)
    where l.status='active'
    union
    select f.lease_id,f.reference_month
    from public.lease_forecasts f join leases l on l.id=f.lease_id
    where f.organization_id=p_org and f.reference_month<p_month
  ), condo_payments as (
    select a.lease_id,a.reference_month,
      coalesce(sum(e.settled_cents),0) as received,
      max(a.expected_condo) as expected
    from public.lease_receipt_additions a
    join eligible q on (q.lease_id,q.reference_month)=(a.lease_id,a.reference_month)
    join public.finance_entries e on (e.organization_id,e.id)=(a.organization_id,a.entry_id)
    where a.organization_id=p_org and a.kind='condo' and e.cancelled_at is null
    group by a.lease_id,a.reference_month
  ), candidates as (
    select q.reference_month,l.id as lease_id,l.property_id,
      coalesce(e.due_on,least(q.reference_month+(l.due_day-1),
        (q.reference_month+interval '1 month - 1 day')::date)) as due_on,
      greatest(coalesce(e.expected_cents,l.rent_cents)-coalesce(e.settled_cents,0),0) as rent_balance,
      case when tax.entry_id is not null and (tax.lease_id<>l.id or te.cancelled_at is not null) then 0
        else greatest(coalesce(te.expected_cents,gsi_private.property_iptu(property.details))-coalesce(te.settled_cents,0),0)
      end as iptu_balance,
      greatest(coalesce(cp.expected,nullif(property.details->>'condo_cents','')::bigint,0)-coalesce(cp.received,0),0) as condo_balance,
      row_number() over(partition by l.property_id,q.reference_month order by (cp.expected is not null) desc,l.id) as condo_position
    from eligible q join leases l on l.id=q.lease_id
    join public.registry_records property on (property.organization_id,property.id)=(p_org,l.property_id)
    left join public.lease_forecasts f on (f.organization_id,f.lease_id,f.reference_month)=(p_org,l.id,q.reference_month)
    left join public.finance_entries e on (e.organization_id,e.id)=(f.organization_id,f.entry_id)
    left join public.lease_iptu_charges tax on (tax.organization_id,tax.property_id,tax.reference_month)=(p_org,l.property_id,q.reference_month)
    left join public.finance_entries te on (te.organization_id,te.id)=(tax.organization_id,tax.entry_id)
    left join condo_payments cp on (cp.lease_id,cp.reference_month)=(l.id,q.reference_month)
    where e.cancelled_at is null
      and not exists (
        select 1 from public.owner_monthly_payouts p
        join public.finance_entries pe on (pe.organization_id,pe.id)=(p.organization_id,p.entry_id)
        where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=q.reference_month
          and pe.cancelled_at is null and pe.settled_cents=pe.expected_cents
          and coalesce((p.snapshot->>'pending_count')::int,0)=0
      )
  ), unpaid as (
    select c.reference_month,c.lease_id,c.rent_balance+c.iptu_balance+
      case when c.condo_position=1 then c.condo_balance else 0 end as amount
    from candidates c where c.due_on<(now() at time zone 'America/Sao_Paulo')::date
  )
  select u.reference_month,u.lease_id,t.name,u.amount
  from unpaid u
  join leases l on l.id=u.lease_id
  join public.registry_records t on (t.organization_id,t.id)=(p_org,l.tenant_id)
  where u.amount>0;
$$;

create or replace function public.owner_rent_detail(p_org uuid,p_owner uuid,p_month date,p_page integer,p_expense_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_detail jsonb:=gsi_private.owner_rent_detail_before_overdue(p_org,p_owner,p_month,p_page,p_expense_page);
  v_months jsonb;
  v_discounts jsonb;
begin
  if v_detail is null then return null; end if;
  with monthly as (
    select i.reference_month,count(*) as count,sum(i.balance) as balance,
      jsonb_agg(jsonb_build_object('lease_id',i.lease_id,'tenant',i.tenant,'balance',i.balance::text)
        order by lower(i.tenant),i.lease_id) as tenants
    from gsi_private.owner_overdue_rent_items(p_org,p_owner,p_month) i
    group by i.reference_month
  )
  select coalesce(jsonb_agg(jsonb_build_object('reference_month',reference_month,'count',count,'balance',balance::text,'tenants',tenants)
    order by reference_month desc),'[]') into v_months from monthly;
  select coalesce(jsonb_agg(d.data||jsonb_build_object('locked',exists(
    select 1 from public.owner_monthly_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
    where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null
      and exists(select 1 from jsonb_array_elements(coalesce(p.snapshot->'discounts','[]')) x where x->>'id'=d.data->>'id')
  )) order by d.position),'[]') into v_discounts
  from jsonb_array_elements(v_detail->'discounts') with ordinality d(data,position);
  return v_detail||jsonb_build_object('overdue_months',v_months,'discounts',v_discounts);
end;
$$;
