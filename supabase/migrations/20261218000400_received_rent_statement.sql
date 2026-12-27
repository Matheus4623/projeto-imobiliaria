-- Composição efetivamente recebida do fechamento mensal.
alter table public.registry_records add constraint registry_condo_destination_check
  check (not(details ? 'condo_destination') or (kind='property' and details->>'condo_destination' in ('owner','agency')));

create table public.lease_receipt_additions (
  organization_id uuid not null,
  lease_id uuid not null,
  reference_month date not null,
  entry_id uuid not null,
  kind text not null check (kind in ('interest','condo')),
  destination text not null check (destination in ('owner','agency')),
  expected_condo bigint not null default 0,
  primary key (organization_id, entry_id),
  foreign key (organization_id, lease_id) references public.registry_records(organization_id,id),
  foreign key (organization_id, entry_id, reference_month) references public.finance_entries(organization_id,id,reference_month)
);
alter table public.lease_receipt_additions enable row level security;
revoke all on public.lease_receipt_additions from public, anon, authenticated;

create table public.owner_monthly_discounts (
  organization_id uuid not null,
  owner_id uuid not null,
  reference_month date not null check (extract(day from reference_month) = 1),
  id uuid not null default gen_random_uuid(),
  description text not null check (char_length(trim(description)) between 1 and 200),
  amount_cents bigint not null check (amount_cents between 1 and 9007199254740991),
  version integer not null default 1,
  cancelled_at timestamptz,
  primary key (organization_id,id),
  foreign key (organization_id,owner_id) references public.registry_records(organization_id,id)
);
alter table public.owner_monthly_discounts enable row level security;
revoke all on public.owner_monthly_discounts from public, anon, authenticated;

create function gsi_private.received_rent_rows(p_org uuid,p_owner uuid,p_month date)
returns table (
  lease_id uuid, rent_paid bigint, interest numeric, iptu_received bigint,
  condo_received numeric, condo_expected bigint, condo_destination text,
  received_subtotal numeric, collected numeric, fee numeric, other_expenses numeric, transfer numeric
) language sql stable set search_path = '' as $$
  with extras as (
    select a.lease_id,
      coalesce(sum(e.settled_cents) filter(where a.kind='interest'),0) as interest,
      coalesce(sum(e.settled_cents) filter(where a.kind='condo'),0) as condo,
      max(a.expected_condo) filter(where a.kind='condo') as condo_expected,
      max(a.destination) filter(where a.kind='condo') as condo_destination
    from public.lease_receipt_additions a join public.finance_entries e
      on (e.organization_id,e.id)=(a.organization_id,a.entry_id)
    where a.organization_id=p_org and a.reference_month=p_month and e.cancelled_at is null
    group by a.lease_id
  ), expenses as (
    select lease_id, sum(amount) as amount
    from gsi_private.owner_rent_expense_items(p_org,p_month,p_owner)
    where lease_id is not null and category <> 'IPTU' and amount > 0 group by lease_id
  ), condo_allocations as (
    select r.lease_id,r.property_id,
      row_number() over(partition by r.property_id order by (x.condo_expected is not null) desc,r.lease_id) as position
    from gsi_private.owner_rent_rows(p_org,p_month,p_owner) r
    left join extras x on x.lease_id=r.lease_id
    where not r.cancelled
  ), base as (
    select r.lease_id,r.paid,r.administration_bps,
      coalesce(x.interest,0) as interest,
      case when t.lease_id=r.lease_id then te.settled_cents else 0 end as tax,
      coalesce(t.destination,property.details->>'iptu_destination') as tax_destination,
      coalesce(x.condo,0) as condo,
      case when ca.position=1 then coalesce(x.condo_expected,nullif(property.details->>'condo_cents','')::bigint,0) else 0 end as condo_expected,
      coalesce(x.condo_destination,property.details->>'condo_destination') as condo_destination,
      coalesce(ex.amount,0) as expense
    from gsi_private.owner_rent_rows(p_org,p_month,p_owner) r
    join public.registry_records property on (property.organization_id,property.id)=(p_org,r.property_id)
    left join public.lease_iptu_charges t on (t.organization_id,t.property_id,t.reference_month)=(p_org,r.property_id,p_month)
    left join public.finance_entries te on (te.organization_id,te.id)=(t.organization_id,t.entry_id)
    left join extras x on x.lease_id=r.lease_id
    left join expenses ex on ex.lease_id=r.lease_id
    join condo_allocations ca on ca.lease_id=r.lease_id
    where not r.cancelled
  )
  select b.lease_id,b.paid,b.interest,b.tax,b.condo,b.condo_expected,b.condo_destination,
    b.paid+b.interest,b.paid+b.interest+b.tax+b.condo,
    round((b.paid+b.interest)*b.administration_bps/10000),
    b.expense,
    b.paid+b.interest-round((b.paid+b.interest)*b.administration_bps/10000)-b.expense
      +case when b.tax_destination='owner' then b.tax else 0 end
      +case when b.condo_destination='owner' then b.condo else 0 end
  from base b;
$$;
revoke execute on function gsi_private.received_rent_rows(uuid,uuid,date) from public,anon,authenticated;

create function public.owner_rent_receive_statement(p_org uuid,p_owner uuid,p_lease uuid,p_month date,p_key uuid,p_data jsonb)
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
  if exists(select 1 from public.owner_monthly_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
    where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null) then
    raise exception 'O repasse desta competência já foi registrado.' using errcode='22023';
  end if;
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
revoke execute on function public.owner_rent_receive_statement(uuid,uuid,uuid,date,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.owner_rent_receive_statement(uuid,uuid,uuid,date,uuid,jsonb) to authenticated;

create function public.owner_monthly_discount_write(p_org uuid,p_owner uuid,p_month date,p_key uuid,p_data jsonb)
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
    where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null) then
    raise exception 'O repasse desta competência já foi registrado.' using errcode='22023';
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
revoke execute on function public.owner_monthly_discount_write(uuid,uuid,date,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.owner_monthly_discount_write(uuid,uuid,date,uuid,jsonb) to authenticated;

alter function public.owner_rent_detail(uuid,uuid,date,integer,integer) rename to owner_rent_detail_before_statement;
alter function public.owner_rent_detail_before_statement(uuid,uuid,date,integer,integer) set schema gsi_private;
revoke execute on function gsi_private.owner_rent_detail_before_statement(uuid,uuid,date,integer,integer) from public,anon,authenticated;
create function public.owner_rent_detail(p_org uuid,p_owner uuid,p_month date,p_page integer,p_expense_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_detail jsonb:=gsi_private.owner_rent_detail_before_statement(p_org,p_owner,p_month,p_page,p_expense_page);
  v_rows jsonb;
  v_totals jsonb;
  v_discounts jsonb;
begin
  if v_detail is null then return null; end if;
  with received as materialized(select * from gsi_private.received_rent_rows(p_org,p_owner,p_month))
  select coalesce(jsonb_agg(r.data||jsonb_build_object(
    'interest',coalesce(x.interest,0)::text,'condo_received',coalesce(x.condo_received,0)::text,
    'condo_expected',coalesce(x.condo_expected,0)::text,'condo_destination',x.condo_destination,
    'received_subtotal',coalesce(x.received_subtotal,0)::text,'collected',coalesce(x.collected,0)::text,
    'received_fee',coalesce(x.fee,0)::text,'transfer',coalesce(x.transfer,0)::text
  ) order by r.position),'[]') into v_rows
  from jsonb_array_elements(v_detail->'rows') with ordinality r(data,position)
  left join received x on x.lease_id=(r.data->>'lease_id')::uuid;
  select jsonb_build_object('rent',coalesce(sum(rent_paid),0)::text,'interest',coalesce(sum(interest),0)::text,
    'subtotal',coalesce(sum(received_subtotal),0)::text,'iptu',coalesce(sum(iptu_received),0)::text,
    'condo',coalesce(sum(condo_received),0)::text,'collected',coalesce(sum(collected),0)::text,
    'fee',coalesce(sum(fee),0)::text,'expenses',coalesce(sum(other_expenses),0)::text,'transfer',coalesce(sum(transfer),0)::text)
    into v_totals from gsi_private.received_rent_rows(p_org,p_owner,p_month);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'description',description,'amount',amount_cents::text,'version',version) order by id),'[]')
    into v_discounts from public.owner_monthly_discounts where organization_id=p_org and owner_id=p_owner and reference_month=p_month and cancelled_at is null;
  return v_detail||jsonb_build_object('rows',v_rows,'received_totals',v_totals,'discounts',v_discounts);
end;
$$;
revoke execute on function public.owner_rent_detail(uuid,uuid,date,integer,integer) from public,anon,authenticated;
grant execute on function public.owner_rent_detail(uuid,uuid,date,integer,integer) to authenticated;

alter function gsi_private.owner_monthly_payout_summary(uuid,uuid,date) rename to owner_monthly_payout_summary_before_statement;
create function gsi_private.owner_monthly_payout_summary(p_org uuid,p_owner uuid,p_month date)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  v_old jsonb:=gsi_private.owner_monthly_payout_summary_before_statement(p_org,p_owner,p_month);
  v_transfer numeric;
  v_discount numeric;
  v_discounts jsonb;
  v_extras jsonb;
  v_received jsonb;
  v_latest date;
  v_iptu numeric;
begin
  select coalesce(sum(transfer),0),coalesce(jsonb_agg(to_jsonb(r) order by lease_id),'[]')
    into v_transfer,v_received from gsi_private.received_rent_rows(p_org,p_owner,p_month) r;
  select coalesce(sum(amount_cents),0),coalesce(jsonb_agg(to_jsonb(d) order by id),'[]')
    into v_discount,v_discounts from public.owner_monthly_discounts d
    where organization_id=p_org and owner_id=p_owner and reference_month=p_month and cancelled_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('entry_id',a.entry_id,'kind',a.kind,'amount',e.settled_cents) order by a.entry_id),'[]'),max(m.occurred_on)
    into v_extras,v_latest from public.lease_receipt_additions a
    join public.registry_records l on (l.organization_id,l.id)=(a.organization_id,a.lease_id)
    join public.finance_entries e on (e.organization_id,e.id)=(a.organization_id,a.entry_id)
    left join lateral (select max(occurred_on) as occurred_on from public.cash_movements where organization_id=p_org and finance_entry_id=e.id and reverses_id is null) m on true
    where a.organization_id=p_org and l.owner_id=p_owner and a.reference_month=p_month and e.cancelled_at is null and e.settled_cents>0;
  v_iptu:=(v_old->>'iptu')::numeric;
  -- Soma de repasse real, após IPTU já transferido e descontos gerais.
  return v_old||jsonb_build_object('subtotal',(v_transfer-v_discount-v_iptu-(v_old->>'iptu_already_paid')::numeric)::text,
    'suggested',(v_transfer-v_discount-(v_old->>'iptu_already_paid')::numeric)::text,
    'pending', (select count(*) from gsi_private.received_rent_rows(p_org,p_owner,p_month) x
      join gsi_private.owner_rent_rows(p_org,p_month,p_owner) r using(lease_id)
      where r.paid<r.rent or x.condo_received<x.condo_expected or exists(
        select 1 from jsonb_array_elements(v_old->'snapshot'->'tenants') t
        where (t->>'lease_id')::uuid=x.lease_id and not (t->>'iptu_cancelled')::boolean
          and (t->>'iptu_received')::numeric<(t->>'iptu_expected')::numeric)),
    'latest_received_on',greatest(v_latest,(v_old->>'latest_received_on')::date),
    'snapshot',(v_old->'snapshot')||jsonb_build_object('extras',v_extras,'discounts',v_discounts,'received',v_received));
end;
$$;
revoke execute on function gsi_private.owner_monthly_payout_summary(uuid,uuid,date) from public,anon,authenticated;
-- SQL callers are recreated to bind to the new summary rather than the renamed function.
create or replace function public.owner_monthly_payout_status(p_org uuid,p_owner uuid,p_month date)
returns jsonb language sql stable security definer set search_path='' as $$
  select gsi_private.owner_monthly_payout_summary(p_org,p_owner,p_month)-'snapshot'
  where exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active)
    and exists(select 1 from public.registry_records where organization_id=p_org and id=p_owner and kind='owner');
$$;

create function gsi_private.link_monthly_extra_receipts() returns trigger language plpgsql set search_path='' as $$
begin
  insert into public.owner_monthly_payout_sources(organization_id,payout_entry_id,source_entry_id,kind,amount_cents)
    select new.organization_id,new.entry_id,(x->>'entry_id')::uuid,
      case when x->>'kind'='condo' then 'iptu' else 'rent' end,(x->>'amount')::bigint
    from jsonb_array_elements(coalesce(new.snapshot->'extras','[]')) x;
  return new;
end;
$$;
create trigger owner_monthly_extra_sources after insert on public.owner_monthly_payouts
  for each row execute function gsi_private.link_monthly_extra_receipts();
revoke execute on function gsi_private.link_monthly_extra_receipts() from public,anon,authenticated;

alter function public.owner_rent_reset_receipt(uuid,uuid,uuid,date,integer,integer) rename to owner_rent_reset_receipt_before_statement;
alter function public.owner_rent_reset_receipt_before_statement(uuid,uuid,uuid,date,integer,integer) set schema gsi_private;
revoke execute on function gsi_private.owner_rent_reset_receipt_before_statement(uuid,uuid,uuid,date,integer,integer) from public,anon,authenticated;
create function public.owner_rent_reset_receipt(p_org uuid,p_owner uuid,p_lease uuid,p_month date,p_version integer,p_iptu_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare m record;
begin
  perform gsi_private.owner_rent_reset_receipt_before_statement(p_org,p_owner,p_lease,p_month,p_version,p_iptu_version);
  for m in select c.id,c.finance_entry_id from public.lease_receipt_additions a
    join public.cash_movements c on (c.organization_id,c.finance_entry_id)=(a.organization_id,a.entry_id)
    where a.organization_id=p_org and a.lease_id=p_lease and a.reference_month=p_month and c.direction='inflow' and c.reverses_id is null
      and not exists(select 1 from public.cash_movements r where r.organization_id=p_org and r.reverses_id=c.id)
  loop
    perform public.finance_write(p_org,gen_random_uuid(),'reverse',jsonb_build_object('id',m.finance_entry_id,'movement_id',m.id,
      'occurred_on',(now() at time zone 'America/Sao_Paulo')::date,'reason','Recebimento retornado a pendente'));
  end loop;
  return p_lease;
end;
$$;
revoke execute on function public.owner_rent_reset_receipt(uuid,uuid,uuid,date,integer,integer) from public,anon,authenticated;
grant execute on function public.owner_rent_reset_receipt(uuid,uuid,uuid,date,integer,integer) to authenticated;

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
  if v_summary->'active' <> 'null'::jsonb then
    raise exception 'Já existe um repasse nesta competência.' using errcode = '22023';
  end if;
  if (v_summary->>'leases')::int = 0 or (v_summary->>'pending')::int > 0 then
    raise exception 'Aguarde o recebimento integral de todos os aluguéis da competência.' using errcode = '22023';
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
    values (p_org, p_owner, p_month, v_entry, p_key, (v_summary->>'subtotal')::numeric,
      (v_summary->>'iptu')::numeric, v_summary->'snapshot');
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
