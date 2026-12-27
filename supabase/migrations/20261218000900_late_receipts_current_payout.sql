-- A competência do aluguel permanece na origem; recebimentos atrasados entram
-- no fechamento do mês efetivo em que foram recebidos.
create function gsi_private.owner_payout_receipt_movements(p_org uuid,p_owner uuid)
returns table (
  movement_id uuid, entry_id uuid, lease_id uuid, reference_month date, payout_month date,
  occurred_on date, kind text, destination text, amount bigint, fee numeric
) language sql stable set search_path='' as $$
  with leases as materialized (
    select l.id,l.property_id,property.fee_bps
    from public.registry_records l
    join public.registry_records property on (property.organization_id,property.id)=(l.organization_id,l.property_id)
    where l.organization_id=p_org and l.kind='lease' and l.owner_id=p_owner
  ), entries as (
    select f.entry_id,f.lease_id,f.reference_month,'rent'::text as kind,'owner'::text as destination,
      coalesce(f.administration_bps,l.fee_bps,0) as rate
    from public.lease_forecasts f join leases l on l.id=f.lease_id where f.organization_id=p_org
    union all
    select c.entry_id,c.lease_id,c.reference_month,'iptu',c.destination,0
    from public.lease_iptu_charges c join leases l on l.id=c.lease_id where c.organization_id=p_org
    union all
    select a.entry_id,a.lease_id,a.reference_month,a.kind,a.destination,
      case when a.kind='interest' then coalesce(f.administration_bps,l.fee_bps,0) else 0 end
    from public.lease_receipt_additions a join leases l on l.id=a.lease_id
    left join public.lease_forecasts f on (f.organization_id,f.lease_id,f.reference_month)=(a.organization_id,a.lease_id,a.reference_month)
    where a.organization_id=p_org
  ), receipts as (
    select m.id as movement_id,m.occurred_on,m.amount_cents as amount,e.*,
      sum(m.amount_cents) over(partition by e.entry_id order by m.occurred_on,m.id) as source_total
    from entries e
    join public.finance_entries f on (f.organization_id,f.id)=(p_org,e.entry_id)
    join public.cash_movements m on (m.organization_id,m.finance_entry_id)=(p_org,e.entry_id)
    where f.cancelled_at is null and m.direction='inflow' and m.reverses_id is null
      and not exists(select 1 from public.cash_movements r where r.organization_id=p_org and r.reverses_id=m.id)
  ), allocated as (
    select r.*,coalesce(legacy.month,
      case when exists(
        select 1 from public.lease_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
        where p.organization_id=p_org and p.source_movement_id=r.movement_id and e.cancelled_at is null
      ) or exists(
        select 1 from public.lease_iptu_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.payout_entry_id)
        where p.organization_id=p_org and p.source_movement_id=r.movement_id and e.cancelled_at is null
      ) then r.reference_month else greatest(r.reference_month,date_trunc('month',r.occurred_on::timestamp)::date) end
    ) as payout_month
    from receipts r
    left join lateral (
      -- Repasses anteriores à mudança mantêm a competência e as origens
      -- já registradas. Recebimentos adicionais seguem a nova regra.
      select min(p.reference_month) as month
      from public.owner_monthly_payout_sources s
      join public.owner_monthly_payouts p on (p.organization_id,p.entry_id)=(s.organization_id,s.payout_entry_id)
      join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
      where s.organization_id=p_org and p.owner_id=p_owner and s.source_entry_id=r.entry_id
        and e.cancelled_at is null and s.amount_cents>=r.source_total
        and not coalesce((p.snapshot->>'receipt_allocation_v2')::boolean,false)
    ) legacy on true
  ), accumulated as (
    select a.*,sum(case when a.kind in ('rent','interest') then a.amount else 0 end)
      over(partition by a.lease_id,a.reference_month order by a.payout_month,a.occurred_on,a.movement_id) as fee_base
    from allocated a
  )
  select a.movement_id,a.entry_id,a.lease_id,a.reference_month,a.payout_month,a.occurred_on,a.kind,a.destination,a.amount,
    case when a.kind in ('rent','interest') then
      round(a.fee_base*a.rate/10000)-round((a.fee_base-a.amount)*a.rate/10000)
      else 0 end
  from accumulated a;
$$;
revoke execute on function gsi_private.owner_payout_receipt_movements(uuid,uuid) from public,anon,authenticated;

create function gsi_private.owner_payout_period_expenses(p_org uuid,p_owner uuid,p_month date)
returns table (reference_month date,lease_id uuid,expense_id uuid,description text,amount bigint)
language sql stable set search_path='' as $$
  with receipts as materialized(select * from gsi_private.owner_payout_receipt_movements(p_org,p_owner)),
  origins as (
    select p_month as reference_month
    union select r.reference_month from receipts r where r.payout_month=p_month
  )
  select o.reference_month,e.lease_id,e.expense_id,e.description,(e.amount-legacy.amount)::bigint
  from origins o
  cross join lateral gsi_private.owner_rent_expense_items(p_org,o.reference_month,p_owner) e
  cross join lateral (
    select coalesce(
      (select min(p.reference_month) from public.owner_monthly_payout_sources s
        join public.owner_monthly_payouts p on (p.organization_id,p.entry_id)=(s.organization_id,s.payout_entry_id)
        join public.finance_entries f on (f.organization_id,f.id)=(p.organization_id,p.entry_id)
        where s.organization_id=p_org and s.source_entry_id=e.expense_id and s.kind='expense' and f.cancelled_at is null),
      (select max(r.payout_month) from receipts r where r.lease_id=e.lease_id and r.reference_month=o.reference_month),
      o.reference_month
    ) as month
  ) allocation
  cross join lateral (
    select coalesce(sum(d.amount_cents),0) as amount
    from public.owner_expense_deductions d
    join public.finance_entries f on (f.organization_id,f.id)=(d.organization_id,d.payout_entry_id)
    where d.organization_id=p_org and d.expense_entry_id=e.expense_id and f.cancelled_at is null
  ) legacy
  where e.lease_id is not null and e.category<>'IPTU' and e.amount>legacy.amount and allocation.month=p_month;
$$;
revoke execute on function gsi_private.owner_payout_period_expenses(uuid,uuid,date) from public,anon,authenticated;

create function gsi_private.owner_payout_period_discounts(p_org uuid,p_owner uuid,p_month date)
returns table (reference_month date,id uuid,description text,amount_cents bigint)
language sql stable set search_path='' as $$
  with receipts as materialized(select * from gsi_private.owner_payout_receipt_movements(p_org,p_owner))
  select d.reference_month,d.id,d.description,d.amount_cents
  from public.owner_monthly_discounts d
  where d.organization_id=p_org and d.owner_id=p_owner and d.cancelled_at is null
    and coalesce(
      (select min(p.reference_month) from public.owner_monthly_payouts p
        join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
        where p.organization_id=p_org and p.owner_id=p_owner and e.cancelled_at is null
          and exists(select 1 from jsonb_array_elements(coalesce(p.snapshot->'discounts','[]')) x where (x->>'id')::uuid=d.id)),
      (select max(r.payout_month) from receipts r where r.reference_month=d.reference_month),
      d.reference_month
    )=p_month;
$$;
revoke execute on function gsi_private.owner_payout_period_discounts(uuid,uuid,date) from public,anon,authenticated;

create function gsi_private.owner_payout_period_rows(p_org uuid,p_owner uuid,p_month date)
returns table (
  lease_id uuid,reference_month date,tenant text,address text,received_on date,
  rent numeric,interest numeric,iptu numeric,condo numeric,fee numeric,expenses numeric,transfer numeric,owner_iptu numeric
) language sql stable set search_path='' as $$
  with receipts as (
    select m.lease_id,m.reference_month,max(m.occurred_on) as received_on,
      coalesce(sum(m.amount) filter(where m.kind='rent'),0) as rent,
      coalesce(sum(m.amount) filter(where m.kind='interest'),0) as interest,
      coalesce(sum(m.amount) filter(where m.kind='iptu'),0) as iptu,
      coalesce(sum(m.amount) filter(where m.kind='condo'),0) as condo,
      coalesce(sum(m.fee),0) as fee,
      coalesce(sum(case when m.kind='iptu' and m.destination='owner' then m.amount
        when m.kind='iptu' and m.destination='agency' then -m.amount
        when m.kind='condo' and m.destination='owner' then m.amount else 0 end),0) as owner_charges,
      coalesce(sum(m.amount) filter(where m.kind='iptu' and m.destination='owner'),0) as owner_iptu
    from gsi_private.owner_payout_receipt_movements(p_org,p_owner) m where m.payout_month=p_month
    group by m.lease_id,m.reference_month
  ), expenses as (
    select e.lease_id,e.reference_month,sum(e.amount) as amount
    from gsi_private.owner_payout_period_expenses(p_org,p_owner,p_month) e group by e.lease_id,e.reference_month
  ), matched as (
    select lease_id,reference_month from receipts
    union select lease_id,reference_month from expenses
  )
  select q.lease_id,q.reference_month,t.name,
    coalesce(nullif(concat_ws(', ',
      nullif(concat_ws(', ',nullif(property.details->>'address',''),nullif(property.details->>'number','')),''),
      nullif(property.details->>'complement',''),nullif(property.details->>'neighborhood',''),
      nullif(concat_ws(' - ',nullif(property.details->>'city',''),nullif(property.details->>'state','')),'')
    ),''),property.name),
    r.received_on,coalesce(r.rent,0),coalesce(r.interest,0),coalesce(r.iptu,0),coalesce(r.condo,0),
    coalesce(r.fee,0),coalesce(e.amount,0),
    coalesce(r.rent,0)+coalesce(r.interest,0)-coalesce(r.fee,0)-coalesce(e.amount,0)+coalesce(r.owner_charges,0),
    coalesce(r.owner_iptu,0)
  from matched q
  join public.registry_records l on (l.organization_id,l.id)=(p_org,q.lease_id)
  join public.registry_records t on (t.organization_id,t.id)=(p_org,l.tenant_id)
  join public.registry_records property on (property.organization_id,property.id)=(p_org,l.property_id)
  left join receipts r on (r.lease_id,r.reference_month)=(q.lease_id,q.reference_month)
  left join expenses e on (e.lease_id,e.reference_month)=(q.lease_id,q.reference_month);
$$;
revoke execute on function gsi_private.owner_payout_period_rows(uuid,uuid,date) from public,anon,authenticated;

alter function gsi_private.owner_monthly_payout_summary(uuid,uuid,date) rename to owner_monthly_payout_summary_before_late;
create function gsi_private.owner_monthly_payout_summary(p_org uuid,p_owner uuid,p_month date)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  v_base jsonb:=gsi_private.owner_monthly_payout_summary_before_late(p_org,p_owner,p_month);
  v_transfer numeric;
  v_tax numeric;
  v_reserved numeric;
  v_tax_allocated numeric;
  v_discount numeric;
  v_discounts jsonb;
  v_balance numeric;
  v_iptu numeric;
  v_rows jsonb;
  v_sources jsonb;
  v_extra_count bigint;
  v_latest date;
begin
  select coalesce(sum(transfer),0),coalesce(sum(owner_iptu),0),max(received_on),
    count(*) filter(where reference_month<p_month and received_on is not null),
    coalesce(jsonb_agg(to_jsonb(r) order by r.reference_month,r.lease_id),'[]')
  into v_transfer,v_tax,v_latest,v_extra_count,v_rows
  from gsi_private.owner_payout_period_rows(p_org,p_owner,p_month) r;
  select coalesce(sum(e.expected_cents),0),coalesce(sum(least(p.iptu_cents,e.expected_cents)),0)
  into v_reserved,v_tax_allocated
  from public.owner_monthly_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
  where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null;
  select coalesce(sum(amount_cents),0),coalesce(jsonb_agg(to_jsonb(d) order by reference_month,id),'[]')
  into v_discount,v_discounts from gsi_private.owner_payout_period_discounts(p_org,p_owner,p_month) d;
  select coalesce(jsonb_agg(jsonb_build_object('entry_id',entry_id,'kind',kind,'amount',amount) order by entry_id),'[]')
  into v_sources from (
    select m.entry_id,case when m.kind in ('rent','interest') then 'rent' else 'iptu' end as kind,sum(m.amount) as amount
    from gsi_private.owner_payout_receipt_movements(p_org,p_owner) m where m.payout_month=p_month
    group by m.entry_id,m.kind
    union all
    select e.expense_id,'expense',e.amount from gsi_private.owner_payout_period_expenses(p_org,p_owner,p_month) e
  ) sources;
  v_balance:=v_transfer-v_discount-(v_base->>'iptu_already_paid')::numeric-v_reserved;
  v_iptu:=least(greatest(v_balance,0),greatest(0,v_tax-(v_base->>'iptu_already_paid')::numeric-v_tax_allocated));
  return v_base||jsonb_build_object('leases',(v_base->>'leases')::bigint+v_extra_count,
    'subtotal',(v_balance-v_iptu)::text,'iptu',v_iptu::text,'suggested',v_balance::text,'latest_received_on',v_latest,
    'snapshot',(v_base->'snapshot')||jsonb_build_object(
      'receipt_allocation_v2',true,'payout_sources',v_sources,'payout_period_rows',v_rows,'discounts',v_discounts,'available_balance',v_balance));
end;
$$;
revoke execute on function gsi_private.owner_monthly_payout_summary(uuid,uuid,date) from public,anon,authenticated;

create or replace function public.owner_monthly_payout_status(p_org uuid,p_owner uuid,p_month date)
returns jsonb language sql stable security definer set search_path='' as $$
  select gsi_private.owner_monthly_payout_summary(p_org,p_owner,p_month)-'snapshot'
  where exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active)
    and exists(select 1 from public.registry_records where organization_id=p_org and id=p_owner and kind='owner');
$$;

create or replace function gsi_private.link_monthly_extra_receipts() returns trigger language plpgsql set search_path='' as $$
begin
  if coalesce((new.snapshot->>'receipt_allocation_v2')::boolean,false) then return new; end if;
  insert into public.owner_monthly_payout_sources(organization_id,payout_entry_id,source_entry_id,kind,amount_cents)
    select new.organization_id,new.entry_id,(x->>'entry_id')::uuid,
      case when x->>'kind'='condo' then 'iptu' else 'rent' end,(x->>'amount')::bigint
    from jsonb_array_elements(coalesce(new.snapshot->'extras','[]')) x;
  return new;
end;
$$;

alter function public.owner_rent_detail(uuid,uuid,date,integer,integer) rename to owner_rent_detail_before_late;
alter function public.owner_rent_detail_before_late(uuid,uuid,date,integer,integer) set schema gsi_private;
revoke execute on function gsi_private.owner_rent_detail_before_late(uuid,uuid,date,integer,integer) from public,anon,authenticated;
create function public.owner_rent_detail(p_org uuid,p_owner uuid,p_month date,p_page integer,p_expense_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_detail jsonb:=gsi_private.owner_rent_detail_before_late(p_org,p_owner,p_month,p_page,p_expense_page);
  v_late jsonb;
  v_discounts jsonb;
  v_later jsonb;
  v_current_discounts jsonb;
begin
  if v_detail is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('lease_id',lease_id,'reference_month',reference_month,'tenant',tenant,'address',address,
    'received_on',received_on,'rent',rent::text,'interest',interest::text,'iptu',iptu::text,'condo',condo::text,
    'fee',fee::text,'expenses',expenses::text,'transfer',transfer::text) order by reference_month,lower(tenant),lease_id),'[]')
  into v_late from gsi_private.owner_payout_period_rows(p_org,p_owner,p_month) where reference_month<p_month and received_on is not null;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'reference_month',reference_month,'description',description,'amount',amount_cents::text)
    order by reference_month,id),'[]') into v_discounts
  from gsi_private.owner_payout_period_discounts(p_org,p_owner,p_month) where reference_month<p_month;
  select coalesce(jsonb_agg(jsonb_build_object('month',payout_month,'amount',amount::text) order by payout_month),'[]')
  into v_later from (
    select payout_month,sum(amount) as amount from gsi_private.owner_payout_receipt_movements(p_org,p_owner)
    where reference_month=p_month and payout_month>p_month group by payout_month
  ) later;
  select coalesce(jsonb_agg(d.data||jsonb_build_object('locked',
    coalesce((d.data->>'locked')::boolean,false) or exists(
      select 1 from public.owner_monthly_payouts p join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
      where p.organization_id=p_org and p.owner_id=p_owner and e.cancelled_at is null
        and exists(select 1 from jsonb_array_elements(coalesce(p.snapshot->'discounts','[]')) x where x->>'id'=d.data->>'id')
    )) order by d.position),'[]') into v_current_discounts
  from jsonb_array_elements(v_detail->'discounts') with ordinality d(data,position);
  return v_detail||jsonb_build_object('late_receipts',v_late,'late_discounts',v_discounts,'later_payout_months',v_later,'discounts',v_current_discounts);
end;
$$;
revoke execute on function public.owner_rent_detail(uuid,uuid,date,integer,integer) from public,anon,authenticated;
grant execute on function public.owner_rent_detail(uuid,uuid,date,integer,integer) to authenticated;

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
  perform 1 from public.registry_records l where l.organization_id=p_org and l.owner_id=p_owner
    and l.kind='lease' order by l.id for update;
  perform 1 from public.registry_records property where property.organization_id = p_org and property.kind = 'property'
    and (property.owner_id = p_owner or exists (
      select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r where r.property_id = property.id
    )) order by property.id for share;
  select name into v_owner from public.registry_records where organization_id = p_org and id = p_owner and kind = 'owner' for update;
  if not found then raise exception 'Proprietário indisponível.' using errcode = 'P0002'; end if;
  perform 1 from public.finance_entries e where e.organization_id = p_org and e.reference_month <= p_month and (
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
  insert into public.owner_monthly_payout_sources(organization_id,payout_entry_id,source_entry_id,kind,amount_cents)
    select p_org,v_entry,(s->>'entry_id')::uuid,s->>'kind',(s->>'amount')::bigint
    from jsonb_array_elements(v_summary->'snapshot'->'payout_sources') s
    where (s->>'amount')::bigint>0;
  perform public.finance_write(p_org, gen_random_uuid(), 'settle', jsonb_build_object(
    'id', v_entry, 'amount_cents', v_amount::text, 'occurred_on', v_date,
    'bank_account_id', v_bank, 'payment_method_id', v_method
  ));
  return v_entry;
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
    where p.organization_id=p_org and p.owner_id=p_owner and e.cancelled_at is null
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
