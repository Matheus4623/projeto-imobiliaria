-- Um lançamento de caixa por transferência. A parte de acordos compartilha
-- a mesma saída do aluguel, com apropriação por parcela em ordem de recebimento.
alter table public.agreement_installments add unique(organization_id,id);
create table public.agreement_payout_allocations (
  organization_id uuid not null,
  payout_id uuid not null,
  installment_id uuid not null,
  amount_cents bigint not null check(amount_cents>0),
  primary key(organization_id,installment_id,payout_id),
  foreign key(organization_id,payout_id) references public.agreement_payouts(organization_id,id),
  foreign key(organization_id,installment_id) references public.agreement_installments(organization_id,id)
);
alter table public.agreement_payout_allocations enable row level security;
revoke all on public.agreement_payout_allocations from public,anon,authenticated;
insert into public.agreement_payout_allocations(organization_id,payout_id,installment_id,amount_cents)
select organization_id,payout_id,id,payout from public.agreement_installments
where payout_id is not null and payout>0;

create view gsi_private.agreement_balances as
select i.*,coalesce(p.paid,0)::bigint as transferred, (i.payout-coalesce(p.paid,0))::bigint as remaining
from public.agreement_installments i
left join lateral (
  select sum(x.amount_cents) paid from public.agreement_payout_allocations x
  where x.organization_id=i.organization_id and x.installment_id=i.id
) p on true;
revoke all on gsi_private.agreement_balances from public,anon,authenticated;

-- Os repasses exclusivos de acordos não consomem despesas ou IPTU de aluguel.
create view gsi_private.owner_transfers as
select p.organization_id,p.entry_id,p.owner_id,p.reference_month,p.request_id,p.created_at,
       p.subtotal_cents,p.iptu_cents,coalesce(a.amount_cents,0) as agreement_cents
from public.owner_monthly_payouts p
left join public.agreement_payouts a on (a.organization_id,a.entry_id)=(p.organization_id,p.entry_id)
union all
select a.organization_id,a.entry_id,a.owner_id,a.reference_month,a.id,e.created_at,
       0,0,a.amount_cents
from public.agreement_payouts a
join public.finance_entries e on (e.organization_id,e.id)=(a.organization_id,a.entry_id)
where not exists (select 1 from public.owner_monthly_payouts p where p.organization_id=a.organization_id and p.entry_id=a.entry_id);
revoke all on gsi_private.owner_transfers from public,anon,authenticated;

create or replace function public.agreements_read(p_org uuid,p_month date,p_query text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 return jsonb_build_object('leases',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'owner',o.name,'tenant',t.name,'property',p.name,'fee_bps',coalesce(p.fee_bps,0)) order by o.name,t.name)
 from public.registry_records l join public.registry_records o on o.id=l.owner_id join public.registry_records t on t.id=l.tenant_id join public.registry_records p on p.id=l.property_id where l.organization_id=p_org and l.kind='lease' and l.status<>'cancelled'),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.due_on,r.owner,r.tenant) from (
 select i.id,i.number,a.installment_count,a.installment_cents,i.due_on,i.paid_on,i.paid,i.honorarium,i.discount,i.expenses,i.subtotal,i.administration,i.payout,a.fee_bps,a.owner_id,o.name owner,t.name tenant,p.name property,i.payout_id,i.transferred
 from gsi_private.agreement_balances i join public.agreements a on a.id=i.agreement_id join public.registry_records o on o.id=a.owner_id join public.registry_records t on t.id=a.tenant_id join public.registry_records p on p.id=a.property_id
 where i.organization_id=p_org and (i.due_on>=p_month and i.due_on<p_month+interval '1 month' or i.paid_on>=p_month and i.paid_on<p_month+interval '1 month')
 and (coalesce(p_query,'')='' or concat_ws(' ',o.name,t.name,p.name) ilike '%'||p_query||'%')) r),'[]'::jsonb),
 'payouts',coalesce((select jsonb_agg(to_jsonb(r) order by r.owner) from (
 select a.owner_id,o.name owner,sum(i.remaining) amount,max(i.paid_on) latest from gsi_private.agreement_balances i join public.agreements a on a.id=i.agreement_id join public.registry_records o on o.id=a.owner_id
 where i.organization_id=p_org and i.paid_on>=p_month and i.paid_on<p_month+interval '1 month' and i.payout_id is null and i.payout>0 and (coalesce(p_query,'')='' or exists(select 1 from public.agreements x join public.registry_records t on t.id=x.tenant_id join public.registry_records p on p.id=x.property_id where x.owner_id=a.owner_id and concat_ws(' ',o.name,t.name,p.name) ilike '%'||p_query||'%')) group by a.owner_id,o.name) r),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(r) order by r.paid_on desc,r.owner) from (select a.id,a.owner_id,o.name owner,a.amount_cents amount,a.paid_on from public.agreement_payouts a join public.registry_records o on o.id=a.owner_id where a.organization_id=p_org and a.reference_month=p_month and (coalesce(p_query,'')='' or o.name ilike '%'||p_query||'%')) r),'[]'::jsonb));
end; $$;

create or replace function gsi_private.owner_monthly_payout_summary(p_org uuid,p_owner uuid,p_month date)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  v_base jsonb:=gsi_private.owner_monthly_payout_summary_before_late(p_org,p_owner,p_month);
  v_transfer numeric;
  v_tax numeric;
  v_reserved numeric;
  v_agreement numeric;
  v_agreement_paid numeric;
  v_standalone numeric;
  v_count bigint;
  v_agreement_latest date;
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
  select coalesce(sum(p.subtotal_cents+p.iptu_cents),0),coalesce(sum(least(p.iptu_cents,e.expected_cents)),0)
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
  select coalesce(sum(i.remaining),0),max(i.paid_on) filter(where i.remaining>0)
  into v_agreement,v_agreement_latest
  from gsi_private.agreement_balances i join public.agreements a on (a.organization_id,a.id)=(i.organization_id,i.agreement_id)
  where i.organization_id=p_org and a.owner_id=p_owner and i.paid_on>=p_month and i.paid_on<p_month+interval '1 month' and i.payout>0;
  select coalesce(sum(p.agreement_cents),0),coalesce(sum(p.agreement_cents) filter(where p.subtotal_cents+p.iptu_cents=0),0),count(*) filter(where p.agreement_cents>0 and p.subtotal_cents+p.iptu_cents=0)
  into v_agreement_paid,v_standalone,v_count from gsi_private.owner_transfers p
  where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month;
  v_balance:=v_transfer-v_discount-(v_base->>'iptu_already_paid')::numeric-v_reserved;
  v_iptu:=least(greatest(v_balance,0),greatest(0,v_tax-(v_base->>'iptu_already_paid')::numeric-v_tax_allocated));
  return v_base||jsonb_build_object('leases',(v_base->>'leases')::bigint+v_extra_count,
    'subtotal',(v_balance-v_iptu)::text,'iptu',v_iptu::text,'suggested',v_balance::text,'latest_received_on',v_latest,
    'agreement_balance',v_agreement::text,'agreement_latest',v_agreement_latest,
    'agreement_paid',v_agreement_paid::text,
    'paid_total',((v_base->>'paid_total')::numeric+v_standalone)::text,
    'payout_count',(v_base->>'payout_count')::bigint+v_count,
    'snapshot',(v_base->'snapshot')||jsonb_build_object(
      'receipt_allocation_v2',true,'payout_sources',v_sources,'payout_period_rows',v_rows,'discounts',v_discounts,'available_balance',v_balance));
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
  v_rent bigint := (p_data->>'amount_cents')::bigint;
  v_agreement bigint := coalesce((p_data->>'agreement_cents')::bigint,0);
  v_amount bigint := v_rent + v_agreement;
  v_remaining bigint := v_agreement;
  v_part bigint;
  v_item record;
  v_date date := (p_data->>'paid_on')::date;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_key is null or p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01'
    or least(v_rent,v_agreement)<0 or v_amount is null or v_amount not between 1 and 9007199254740991
    or v_date is null or v_date < date '2000-01-01' or v_date > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Informe o valor e a data efetiva do repasse.' using errcode = '22023';
  end if;

  if v_rent>0 then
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

  else
    select name into v_owner from public.registry_records where organization_id=p_org and id=p_owner and kind='owner' for update;
    if not found then raise exception 'Proprietário indisponível.' using errcode='P0002'; end if;
  end if;

  select p.entry_id, p.owner_id, p.reference_month, e.expected_cents, p.agreement_cents, e.due_on, c.actor_id into v_prior
    from gsi_private.owner_transfers p
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    join public.finance_commands c on (c.organization_id, c.request_id) = (p.organization_id, p.request_id)
    where p.organization_id = p_org and p.request_id = p_key;
  if found then
    if (v_prior.owner_id, v_prior.reference_month, v_prior.expected_cents, v_prior.agreement_cents, v_prior.due_on, v_prior.actor_id)
      is distinct from (p_owner, p_month, v_amount, v_agreement, v_date, auth.uid()) then
      raise exception 'O identificador já foi usado em outra solicitação.' using errcode = 'GSI02';
    end if;
    return v_prior.entry_id;
  end if;

  v_summary := gsi_private.owner_monthly_payout_summary(p_org, p_owner, p_month);
  if v_agreement>0 then
    if v_agreement>(v_summary->>'agreement_balance')::numeric
      or (p_data ? 'agreement_balance' and (p_data->>'agreement_balance')::numeric is distinct from (v_summary->>'agreement_balance')::numeric)
      or (p_data->>'full_agreement'='true' and v_agreement<>(v_summary->>'agreement_balance')::numeric) then
      raise exception 'Confira o saldo disponível dos acordos antes de confirmar.' using errcode='22023';
    end if;
    if v_date<(v_summary->>'agreement_latest')::date then
      raise exception 'A data do repasse deve ser igual ou posterior ao recebimento dos acordos.' using errcode='22023';
    end if;
  end if;
  if v_rent>0 then
  if (v_summary->>'open_payout')::boolean then
    raise exception 'Regularize o repasse em aberto antes de registrar outro.' using errcode='22023';
  end if;
  if (v_summary->>'leases')::int=0 or v_rent>(v_summary->>'suggested')::numeric then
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

  end if;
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
    'direction', 'outflow', 'description', case when v_rent=0 then 'Repasse de acordos · ' when v_agreement>0 then 'Repasse de aluguel e acordo · ' else 'Repasse mensal · ' end || left(v_owner, 160),
    'expected_cents', v_amount::text, 'due_on', v_date, 'reference_month', p_month,
    'category_id', v_category, 'counterparty', left(v_owner, 120)
  ))->>'id')::uuid;
  if v_rent>0 then
  insert into public.owner_monthly_payouts (organization_id, owner_id, reference_month, entry_id, request_id, subtotal_cents, iptu_cents, snapshot)
    values (p_org, p_owner, p_month, v_entry, p_key, v_rent-least(v_rent,(v_summary->>'iptu')::numeric),
      least(v_rent,(v_summary->>'iptu')::numeric), v_summary->'snapshot');
  insert into public.owner_monthly_payout_sources(organization_id,payout_entry_id,source_entry_id,kind,amount_cents)
    select p_org,v_entry,(s->>'entry_id')::uuid,s->>'kind',(s->>'amount')::bigint
    from jsonb_array_elements(v_summary->'snapshot'->'payout_sources') s
    where (s->>'amount')::bigint>0;
  end if;
  perform public.finance_write(p_org, gen_random_uuid(), 'settle', jsonb_build_object(
    'id', v_entry, 'amount_cents', v_amount::text, 'occurred_on', v_date,
    'bank_account_id', v_bank, 'payment_method_id', v_method
  ));

  -- A baixa e as duas partes são atômicas. O cadastro do proprietário já está
  -- travado, inclusive para recebimentos e repasses pela tela de acordos.
  if v_agreement>0 then
    insert into public.agreement_payouts(id,organization_id,owner_id,reference_month,paid_on,amount_cents,entry_id)
    values(p_key,p_org,p_owner,p_month,v_date,v_agreement,v_entry);
    for v_item in
      select i.id,i.remaining from gsi_private.agreement_balances i
      join public.agreements a on (a.organization_id,a.id)=(i.organization_id,i.agreement_id)
      where i.organization_id=p_org and a.owner_id=p_owner and i.paid_on>=p_month
        and i.paid_on<p_month+interval '1 month' and i.remaining>0
      order by i.paid_on,i.due_on,i.id
    loop
      v_part:=least(v_remaining,v_item.remaining);
      insert into public.agreement_payout_allocations(organization_id,payout_id,installment_id,amount_cents)
      values(p_org,p_key,v_item.id,v_part);
      if v_part=v_item.remaining then
        update public.agreement_installments set payout_id=p_key where organization_id=p_org and id=v_item.id;
      end if;
      v_remaining:=v_remaining-v_part;
      exit when v_remaining=0;
    end loop;
    if v_remaining<>0 then raise exception 'Saldo de acordos alterado. Atualize a tela.' using errcode='22023'; end if;
  end if;
  return v_entry;
end;
$$;

create or replace function public.agreements_write(p_org uuid,p_key uuid,p_action text,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 l public.registry_records%rowtype; v_agreement public.agreements%rowtype; v_installment public.agreement_installments%rowtype;
 v_first date; v_count int; v_amount bigint; v_date date; v_month date; v_owner uuid;
 v_honor bigint; v_discount bigint; v_expenses bigint; v_subtotal bigint; v_fee bigint;
 v_entry uuid; v_category uuid; v_name text;
 v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 if p_key is null then raise exception 'Atualize a página.' using errcode='22023'; end if;
 if p_action='create' then
  select * into l from public.registry_records where organization_id=p_org and id=(p_data->>'lease')::uuid and kind='lease' and status<>'cancelled';
  if not found then raise exception 'Selecione um vínculo válido.' using errcode='22023'; end if;
  v_count:=(p_data->>'count')::int; v_amount:=(p_data->>'amount')::bigint; v_first:=(p_data->>'first_due')::date;
  if v_count is null or v_count not between 1 and 120 or v_amount is null or v_amount not between 1 and 100000000000 or v_first is null or v_first<date '2000-01-01' or v_first+make_interval(months=>v_count-1)>date '2099-12-31' then raise exception 'Revise as parcelas e seus vencimentos.' using errcode='22023'; end if;
  if exists(select 1 from public.agreements where id=p_key and organization_id=p_org and lease_id=l.id and installment_count=v_count and installment_cents=v_amount and first_due=v_first) then return p_key; end if;
  insert into public.agreements(id,organization_id,lease_id,owner_id,tenant_id,property_id,fee_bps,installment_count,installment_cents,first_due,created_by)
  select p_key,p_org,l.id,l.owner_id,l.tenant_id,l.property_id,coalesce(fee_bps,0),v_count,v_amount,v_first,auth.uid() from public.registry_records where id=l.property_id and organization_id=p_org;
  insert into public.agreement_installments(organization_id,agreement_id,number,due_on) select p_org,p_key,n,(v_first+make_interval(months=>n-1))::date from generate_series(1,v_count) n;
  return p_key;
 end if;
 v_date:=(p_data->>'date')::date; v_amount:=(p_data->>'amount')::bigint;
 if v_date is null or v_date<date '2000-01-01' or v_date>v_today or v_amount is null or v_amount not between 1 and 100000000000 then raise exception 'Informe valor e data efetiva válidos.' using errcode='22023'; end if;
 if p_action='receive' then
  select * into v_installment from public.agreement_installments where organization_id=p_org and id=(p_data->>'id')::uuid for update;
  if not found then raise exception 'Parcela indisponível.' using errcode='22023'; end if;
  if v_installment.paid_on is not null then raise exception 'Esta parcela já foi recebida.' using errcode='22023'; end if;
  select * into v_agreement from public.agreements where id=v_installment.agreement_id;
  perform 1 from public.registry_records where id=v_agreement.owner_id for update;
  v_honor:=(p_data->>'honorarium')::bigint; v_discount:=(p_data->>'discount')::bigint; v_expenses:=(p_data->>'expenses')::bigint;
  if v_honor is null or v_discount is null or v_expenses is null or least(v_honor,v_discount,v_expenses)<0 or greatest(v_honor,v_discount,v_expenses)>v_amount or v_honor+v_discount+v_expenses>v_amount then raise exception 'Os descontos não podem superar o valor recebido.' using errcode='22023'; end if;
  v_subtotal:=v_amount-v_honor-v_discount-v_expenses; v_fee:=round(v_subtotal::numeric*v_agreement.fee_bps/10000);
  select name into v_name from public.registry_records where id=v_agreement.tenant_id;
  insert into public.finance_options(organization_id,kind,name) values(p_org,'income_category','Acordos') on conflict do nothing;
  select id into strict v_category from public.finance_options where organization_id=p_org and kind='income_category' and lower(name)='acordos';
  update public.finance_options set active=true where id=v_category and not active;
  v_entry:=(public.finance_receive_now(p_org,p_key,jsonb_build_object('description','Acordo · '||left(v_name,140)||' · parcela '||v_installment.number||'/'||v_agreement.installment_count,'expected_cents',v_amount::text,'occurred_on',v_date,'category_id',v_category,'counterparty',left(v_name,120),'notes','')) ->>'id')::uuid;
  update public.agreement_installments set paid_on=v_date,paid=v_amount,honorarium=v_honor,discount=v_discount,expenses=v_expenses,subtotal=v_subtotal,administration=v_fee,payout=v_subtotal-v_fee,entry_id=v_entry where id=v_installment.id;
  return v_installment.id;
 elsif p_action='payout' then
  v_owner:=(p_data->>'owner')::uuid;
  v_month:=(p_data->>'month')::date;
  perform public.owner_monthly_payout_register(p_org,v_owner,v_month,p_key,
    jsonb_build_object('amount_cents','0','agreement_cents',v_amount,'paid_on',v_date,'full_agreement',true));
  return p_key;
 end if;
 raise exception 'Operação inválida.' using errcode='22023';
end; $$;

create or replace function public.finance_payout_periods(p_org uuid)
returns table(entry_id uuid,cash_month date,has_previous boolean)
language sql stable security definer set search_path='' as $$
  with payouts as (
    select p.entry_id,date_trunc('month',e.due_on)::date as cash_month,
      coalesce((select min(source.reference_month) from public.owner_monthly_payout_sources s
        join public.finance_entries source on (source.organization_id,source.id)=(s.organization_id,s.source_entry_id)
        where s.organization_id=p.organization_id and s.payout_entry_id=p.entry_id and s.kind in ('rent','iptu')),p.reference_month) < date_trunc('month',e.due_on)::date as has_previous
    from gsi_private.owner_transfers p
    join public.finance_entries e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
    where p.organization_id=p_org
  )
  select * from payouts where exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active);
$$;

create or replace function public.owner_monthly_payout_list_filtered(p_org uuid, p_month date, p_query text, p_page integer, p_origin text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with matched as (
    select p.entry_id, p.owner_id, o.name as owner, p.reference_month, e.due_on as paid_on,
      coalesce(origins.months, array[p.reference_month]) as origin_months,
      p.subtotal_cents::text as subtotal, p.iptu_cents::text as iptu, p.agreement_cents::text as agreement,
      e.expected_cents, e.settled_cents, e.status
    from gsi_private.owner_transfers p
    join public.registry_records o on (o.organization_id, o.id) = (p.organization_id, p.owner_id)
    join public.finance_entry_status e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    left join lateral (
      select array_agg(distinct source.reference_month order by source.reference_month) as months
      from public.owner_monthly_payout_sources s
      join public.finance_entries source on (source.organization_id,source.id)=(s.organization_id,s.source_entry_id)
      where s.organization_id=p.organization_id and s.payout_entry_id=p.entry_id and s.kind in ('rent','iptu')
    ) origins on true
    where p.organization_id = p_org and (p_month is null or (e.due_on >= p_month and e.due_on < p_month + interval '1 month'))
      and strpos(lower(o.name), lower(left(coalesce(p_query, ''), 120))) > 0
      and (coalesce(p_origin,'todas')='todas' or (
        e.status<>'cancelled' and e.settled_cents>0 and exists (
          select 1 from unnest(coalesce(origins.months,array[p.reference_month])) origin(month)
          where (p_origin='anterior' and origin.month=(date_trunc('month',e.due_on)-interval '1 month')::date)
            or (p_origin='anteriores' and origin.month<date_trunc('month',e.due_on)::date)
        )
      ))
  ), page as (
    select entry_id, owner_id, owner, reference_month, paid_on, origin_months, subtotal, iptu, agreement,
      expected_cents::text as expected, settled_cents::text as settled, status
    from matched order by paid_on desc, reference_month desc, owner, entry_id
    limit 15 offset (greatest(1, least(coalesce(p_page,1),100000))-1)*15
  )
  select jsonb_build_object('count', (select count(*) from matched),
    'paid', (select coalesce(sum(settled_cents),0)::text from matched where status <> 'cancelled'),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by paid_on desc, reference_month desc, owner, entry_id) from page), '[]'))
  where exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active);
$$;

create or replace function public.owner_rent_overview(p_org uuid,p_month date,p_query text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_list jsonb:=public.owner_rent_list(p_org,p_month,p_query,p_page);
  v_rows jsonb;
begin
  if v_list is null then return null; end if;
  with selected as materialized (
    select r.data,r.position,(r.data->>'id')::uuid as owner_id
    from jsonb_array_elements(v_list->'rows') with ordinality r(data,position)
  ), summary as materialized (
    select r.*,public.owner_monthly_payout_status(p_org,r.owner_id,p_month) as payout
    from selected r
  )
  select coalesce(jsonb_agg(r.data||jsonb_build_object(
    'payment_pending',coalesce((r.payout->>'pending')::int,0),
    'payout_paid',coalesce((r.payout->>'paid_total')::numeric,0)>0,
    'payout_pending',coalesce((r.payout->>'agreement_balance')::numeric,0)>0 or coalesce((r.payout->>'suggested')::numeric,0)>0 or coalesce((r.payout->>'open_payout')::boolean,false),
    'payout_legacy',coalesce((r.payout->>'legacy_conflict')::boolean,false),
    'payout_date',coalesce(p.date,(r.payout->'active'->>'date')::date),
    'report_status',case
      when d.sent_at is not null and p.paid_at is not null and d.sent_at<p.paid_at then 'outdated'
      when d.sent_at is not null then 'sent'
      when d.last_status='failed' then 'failed'
      when d.last_status in ('unknown','processing') then 'unconfirmed'
      else 'not_sent' end,
    'report_date',(d.sent_at at time zone 'America/Sao_Paulo')::date
  ) order by r.position),'[]') into v_rows
  from summary r
  cross join lateral (
    select max(m.created_at) as paid_at,max(m.occurred_on) as date
    from gsi_private.owner_transfers payout
    join public.finance_entries e on (e.organization_id,e.id)=(payout.organization_id,payout.entry_id)
    join public.cash_movements m on (m.organization_id,m.finance_entry_id)=(e.organization_id,e.id)
    where payout.organization_id=p_org and payout.owner_id=r.owner_id and payout.reference_month=p_month
      and e.cancelled_at is null and e.settled_cents>0 and m.reverses_id is null
      and not exists(select 1 from public.cash_movements reversal where reversal.organization_id=p_org and reversal.reverses_id=m.id)
  ) p
  cross join lateral (
    select max(delivery.updated_at) filter(where delivery.status='accepted') as sent_at,
      (array_agg(delivery.status order by delivery.updated_at desc,delivery.id desc))[1] as last_status
    from public.owner_report_deliveries delivery
    where delivery.organization_id=p_org and delivery.owner_id=r.owner_id and delivery.reference_month=p_month
  ) d;
  return v_list||jsonb_build_object('rows',v_rows);
end;
$$;

create or replace function public.owner_rent_report(p_org uuid,p_owner uuid,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_detail jsonb;
  v_rows jsonb;
  v_page integer;
  v_pages integer;
  v_expenses jsonb;
  v_previous_expenses jsonb;
  v_payouts jsonb;
begin
  if not exists(select 1 from public.organization_members
    where organization_id=p_org and user_id=auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_month is null or extract(day from p_month)<>1 then return null; end if;
  v_detail:=public.owner_rent_detail(p_org,p_owner,p_month,1,1);
  if v_detail is null then return null; end if;
  v_rows:=v_detail->'rows';
  v_pages:=ceil((v_detail->>'count')::numeric/15)::int;
  for v_page in 2..v_pages loop
    v_rows:=v_rows||(public.owner_rent_detail(p_org,p_owner,p_month,v_page,1)->'rows');
  end loop;

  with assigned as materialized (
    select expense_id,lease_id from gsi_private.owner_rent_expense_items(p_org,p_month,p_owner)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',b.entry_id,'reference_month',e.reference_month,'property',property.name,
    'tenant',tenant.name,'description',b.description,'category',category.name,
    'status',b.status,'expected',b.expected_cents::text,'paid',b.settled_cents::text,
    'deducted',b.deducted_cents::text,'available',b.available_cents::text
  ) order by lower(property.name),b.due_on,b.entry_id),'[]')
  into v_expenses
  from gsi_private.owner_expense_balances b
  join public.finance_entries e on (e.organization_id,e.id)=(b.organization_id,b.entry_id)
  join public.registry_records property on (property.organization_id,property.id)=(b.organization_id,b.property_id)
  join public.finance_options category on (category.organization_id,category.id)=(e.organization_id,e.category_id)
  left join assigned a on a.expense_id=b.entry_id
  left join public.registry_records l on (l.organization_id,l.id)=(b.organization_id,a.lease_id)
  left join public.registry_records tenant on (tenant.organization_id,tenant.id)=(l.organization_id,l.tenant_id)
  where b.organization_id=p_org and b.owner_id=p_owner and e.reference_month=p_month;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',x.expense_id,'reference_month',x.reference_month,'property',property.name,
    'tenant',tenant.name,'description',x.description,'amount',x.amount::text
  ) order by x.reference_month,lower(property.name),x.expense_id),'[]')
  into v_previous_expenses
  from gsi_private.owner_payout_period_expenses(p_org,p_owner,p_month) x
  join public.registry_records l on (l.organization_id,l.id)=(p_org,x.lease_id)
  join public.registry_records tenant on (tenant.organization_id,tenant.id)=(l.organization_id,l.tenant_id)
  join public.registry_records property on (property.organization_id,property.id)=(l.organization_id,l.property_id)
  where x.reference_month<p_month;

  select coalesce(jsonb_agg(jsonb_build_object('date',e.due_on,'amount',e.expected_cents::text,'agreement',p.agreement_cents::text,
    'settled',e.settled_cents::text,'status',e.status) order by e.due_on,p.created_at,p.entry_id),'[]')
  into v_payouts
  from gsi_private.owner_transfers p
  join public.finance_entry_status e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
  where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null;

  return jsonb_build_object('detail',v_detail||jsonb_build_object('rows',v_rows),
    'expenses',v_expenses,'previous_expenses',v_previous_expenses,'payouts',v_payouts,
    'payout',public.owner_monthly_payout_status(p_org,p_owner,p_month));
end;
$$;
