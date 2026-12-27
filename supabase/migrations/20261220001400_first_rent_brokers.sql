create table public.first_rent_receipts (
  id uuid primary key, organization_id uuid not null references public.organizations(id),
  lease_id uuid not null, property_id uuid not null, broker_id uuid,
  received_on date not null, payment_method_id uuid not null, amount bigint not null check(amount>0),
  expenses bigint not null check(expenses>=0 and expenses<=amount),
  agency_commission bigint not null check(agency_commission>=0), broker_commission bigint not null check(broker_commission>=0),
  entry_id uuid not null unique, active boolean not null default true, replaces_id uuid unique,
  created_at timestamptz not null default now(),
  check(agency_commission+broker_commission=amount-expenses),
  check((broker_id is not null) or broker_commission=0),
  unique(organization_id,id),
  foreign key(organization_id,lease_id) references public.registry_records(organization_id,id),
  foreign key(organization_id,property_id) references public.registry_records(organization_id,id),
  foreign key(organization_id,broker_id) references public.registry_records(organization_id,id),
  foreign key(organization_id,payment_method_id) references public.finance_options(organization_id,id),
  foreign key(organization_id,entry_id) references public.finance_entries(organization_id,id),
  foreign key(organization_id,replaces_id) references public.first_rent_receipts(organization_id,id)
);
create unique index first_rent_once on public.first_rent_receipts(organization_id,lease_id) where active;
create index first_rent_month on public.first_rent_receipts(organization_id,received_on) where active;
create index first_rent_broker on public.first_rent_receipts(organization_id,broker_id,received_on) where active;
create table public.broker_items (
  id uuid primary key, organization_id uuid not null, broker_id uuid not null, reference_month date not null,
  description text not null check(char_length(trim(description)) between 1 and 200),
  amount bigint not null check(amount>=0), receivable bigint not null check(receivable>=0),
  active boolean not null default true, created_at timestamptz not null default now(),
  check(amount>0 or receivable>0), check(extract(day from reference_month)=1),
  foreign key(organization_id,broker_id) references public.registry_records(organization_id,id)
);
create index broker_items_month on public.broker_items(organization_id,broker_id,reference_month) where active;
create table public.broker_payments (
  id uuid primary key, organization_id uuid not null, broker_id uuid not null, reference_month date not null,
  paid_on date not null, amount bigint not null check(amount>0), entry_id uuid not null unique,
  check(extract(day from reference_month)=1),
  foreign key(organization_id,broker_id) references public.registry_records(organization_id,id),
  foreign key(organization_id,entry_id) references public.finance_entries(organization_id,id)
);
create index broker_payments_month on public.broker_payments(organization_id,broker_id,reference_month);
alter table public.first_rent_receipts enable row level security;
alter table public.broker_items enable row level security;
alter table public.broker_payments enable row level security;
revoke all on public.first_rent_receipts,public.broker_items,public.broker_payments from public,anon,authenticated;

create function gsi_private.broker_totals(p_org uuid,p_broker uuid,p_month date) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('commission',c.amount,'debits',i.amount,'credits',i.receivable,'paid',p.amount,'balance',c.amount-i.amount+i.receivable-p.amount)
 from (select coalesce(sum(broker_commission),0) amount from public.first_rent_receipts where organization_id=p_org and broker_id=p_broker and active and received_on>=p_month and received_on<p_month+interval '1 month') c
 cross join (select coalesce(sum(amount),0) amount,coalesce(sum(receivable),0) receivable from public.broker_items where organization_id=p_org and broker_id=p_broker and reference_month=p_month and active) i
 cross join (select coalesce(sum(amount),0) amount from public.broker_payments where organization_id=p_org and broker_id=p_broker and reference_month=p_month) p;
$$;
create function public.first_rents_read(p_org uuid,p_month date,p_query text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 return jsonb_build_object('leases',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'property',p.name,'address',coalesce(nullif(concat_ws(', ',nullif(p.details->>'address',''),nullif(p.details->>'number','')),''),p.name),'tenant',t.name,'used',exists(select 1 from public.first_rent_receipts f where f.organization_id=p_org and f.lease_id=l.id and f.active)) order by p.name,t.name) from public.registry_records l join public.registry_records p on p.id=l.property_id join public.registry_records t on t.id=l.tenant_id where l.organization_id=p_org and l.kind='lease' and l.status<>'cancelled'),'[]'::jsonb),
 'brokers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'active',status='active') order by name) from public.registry_records where organization_id=p_org and kind='partner'),'[]'::jsonb),
 'methods',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from public.finance_options where organization_id=p_org and kind='payment_method' and active and name not ilike 'Não informado%'),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.received_on,r.address) from (select f.id,f.lease_id,f.broker_id,b.name broker,f.received_on,f.payment_method_id,m.name method,f.amount,f.expenses,f.agency_commission,f.broker_commission,coalesce(nullif(concat_ws(', ',nullif(p.details->>'address',''),nullif(p.details->>'number','')),''),p.name) address,t.name tenant,not exists(select 1 from public.broker_payments bp where bp.organization_id=p_org and bp.broker_id=f.broker_id and bp.reference_month=date_trunc('month',f.received_on)::date) editable from public.first_rent_receipts f join public.registry_records p on p.id=f.property_id join public.registry_records l on l.id=f.lease_id join public.registry_records t on t.id=l.tenant_id left join public.registry_records b on b.id=f.broker_id join public.finance_options m on m.id=f.payment_method_id where f.organization_id=p_org and f.active and f.received_on>=p_month and f.received_on<p_month+interval '1 month' and (coalesce(p_query,'')='' or concat_ws(' ',p.name,p.details->>'address',t.name,b.name) ilike '%'||p_query||'%')) r),'[]'::jsonb));
end; $$;
create function public.broker_commissions_read(p_org uuid,p_month date,p_broker uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_name text; v_totals jsonb;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 if p_broker is null then return jsonb_build_object('brokers',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name)||gsi_private.broker_totals(p_org,r.id,p_month) order by r.name) from public.registry_records r where r.organization_id=p_org and r.kind='partner' and (r.status='active' or exists(select 1 from public.first_rent_receipts f where f.broker_id=r.id and f.active) or exists(select 1 from public.broker_items i where i.broker_id=r.id and i.active) or exists(select 1 from public.broker_payments p where p.broker_id=r.id))),'[]'::jsonb)); end if;
 select name into v_name from public.registry_records where organization_id=p_org and id=p_broker and kind='partner';
 if not found then return null; end if;
 v_totals:=gsi_private.broker_totals(p_org,p_broker,p_month);
 return jsonb_build_object('id',p_broker,'name',v_name,'totals',v_totals,
 'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'description',description,'amount',amount,'receivable',receivable) order by created_at,id) from public.broker_items where organization_id=p_org and broker_id=p_broker and reference_month=p_month and active),'[]'::jsonb),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'paid_on',paid_on,'amount',amount) order by paid_on,id) from public.broker_payments where organization_id=p_org and broker_id=p_broker and reference_month=p_month),'[]'::jsonb),
 'commissions',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'date',f.received_on,'address',coalesce(nullif(concat_ws(', ',nullif(p.details->>'address',''),nullif(p.details->>'number','')),''),p.name),'amount',f.broker_commission) order by f.received_on) from public.first_rent_receipts f join public.registry_records p on p.id=f.property_id where f.organization_id=p_org and f.broker_id=p_broker and f.active and f.received_on>=p_month and f.received_on<p_month+interval '1 month'),'[]'::jsonb));
end; $$;

create function public.first_rent_write(p_org uuid,p_key uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_old public.first_rent_receipts%rowtype; v_lease public.registry_records%rowtype; v_date date; v_amount bigint; v_expenses bigint; v_broker uuid; v_method uuid; v_category uuid; v_bank uuid; v_entry uuid; v_movement uuid; v_name text; v_commission bigint; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 if p_key is null then raise exception 'Atualize a página.' using errcode='22023'; end if;
 v_date:=(p_data->>'date')::date; v_amount:=(p_data->>'amount')::bigint; v_expenses:=(p_data->>'expenses')::bigint; v_broker:=nullif(p_data->>'broker','')::uuid; v_method:=(p_data->>'method')::uuid;
 if v_date is null or v_date<date '2000-01-01' or v_date>v_today or v_amount is null or v_amount not between 1 and 100000000000 or v_expenses is null or v_expenses not between 0 and v_amount then raise exception 'Confira o valor, a data e as despesas.' using errcode='22023'; end if;
 select * into v_lease from public.registry_records where organization_id=p_org and id=(p_data->>'lease')::uuid and kind='lease' and status<>'cancelled' for update;
 if not found then raise exception 'Selecione um imóvel com inquilino vinculado.' using errcode='22023'; end if;
 if exists(select 1 from public.first_rent_receipts where organization_id=p_org and id=p_key and lease_id=v_lease.id and received_on=v_date and amount=v_amount and expenses=v_expenses and broker_id is not distinct from v_broker and payment_method_id=v_method and replaces_id is not distinct from nullif(p_data->>'id','')::uuid) then return p_key; end if;
 if nullif(p_data->>'id','') is not null then
  select * into v_old from public.first_rent_receipts where organization_id=p_org and id=(p_data->>'id')::uuid and active for update;
  if not found or v_old.lease_id<>v_lease.id then raise exception 'Atualize a página. O lançamento mudou.' using errcode='22023'; end if;
 end if;
 perform 1 from public.registry_records where organization_id=p_org and kind='partner' and id in (v_broker,v_old.broker_id) order by id for update;
 if v_broker is not null and not exists(select 1 from public.registry_records where organization_id=p_org and id=v_broker and kind='partner' and (status='active' or id=v_old.broker_id)) then raise exception 'Selecione um corretor cadastrado.' using errcode='22023'; end if;
 if not exists(select 1 from public.finance_options where organization_id=p_org and id=v_method and kind='payment_method' and active) then raise exception 'Selecione a forma de pagamento.' using errcode='22023'; end if;
 if v_old.id is not null then
  if exists(select 1 from public.broker_payments where organization_id=p_org and broker_id=v_old.broker_id and reference_month=date_trunc('month',v_old.received_on)::date) then raise exception 'A corretagem deste mês já recebeu um pagamento.' using errcode='22023'; end if;
  update public.first_rent_receipts set active=false where id=v_old.id;
  select id into strict v_movement from public.cash_movements where finance_entry_id=v_old.entry_id and reverses_id is null;
  perform public.finance_write(p_org,md5('first-rent-reverse:'||p_key)::uuid,'reverse',jsonb_build_object('id',v_old.entry_id,'movement_id',v_movement,'occurred_on',v_old.received_on,'reason','Correção do primeiro aluguel'));
  perform public.finance_write(p_org,md5('first-rent-cancel:'||p_key)::uuid,'cancel',jsonb_build_object('id',v_old.entry_id,'reason','Substituído por primeiro aluguel corrigido'));
 elsif exists(select 1 from public.first_rent_receipts where organization_id=p_org and lease_id=v_lease.id and active) then raise exception 'O primeiro aluguel deste vínculo já foi cadastrado.' using errcode='22023'; end if;
 select name into v_name from public.registry_records where id=v_lease.property_id;
 insert into public.finance_options(organization_id,kind,name) values(p_org,'income_category','Primeiro aluguel'),(p_org,'bank_account','Não informada (entrada)') on conflict do nothing;
 select id into strict v_category from public.finance_options where organization_id=p_org and kind='income_category' and lower(name)='primeiro aluguel';
 select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)='não informada (entrada)';
 update public.finance_options set active=true where id in(v_category,v_bank) and not active;
 v_entry:=(public.finance_write(p_org,p_key,'create',jsonb_build_object('direction','inflow','description','Primeiro aluguel · '||left(v_name,160),'expected_cents',v_amount::text,'due_on',v_date,'reference_month',date_trunc('month',v_date)::date,'category_id',v_category,'counterparty',left(v_name,120)))->>'id')::uuid;
 perform public.finance_write(p_org,md5('first-rent-settle:'||p_key)::uuid,'settle',jsonb_build_object('id',v_entry,'amount_cents',v_amount::text,'occurred_on',v_date,'bank_account_id',v_bank,'payment_method_id',v_method));
 v_commission:=case when v_broker is not null then round((v_amount-v_expenses)::numeric/2)::bigint else 0 end;
 insert into public.first_rent_receipts(id,organization_id,lease_id,property_id,broker_id,received_on,payment_method_id,amount,expenses,agency_commission,broker_commission,entry_id,replaces_id) values(p_key,p_org,v_lease.id,v_lease.property_id,v_broker,v_date,v_method,v_amount,v_expenses,v_amount-v_expenses-v_commission,v_commission,v_entry,v_old.id);
 return p_key;
end; $$;

create function public.broker_commission_write(p_org uuid,p_key uuid,p_action text,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_broker uuid:=(p_data->>'broker')::uuid; v_month date:=(p_data->>'month')::date; v_name text; v_amount bigint; v_receivable bigint; v_id uuid; v_date date; v_entry uuid; v_category uuid; v_bank uuid; v_method uuid; v_balance numeric; v_old public.broker_items%rowtype;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 select name into v_name from public.registry_records where organization_id=p_org and id=v_broker and kind='partner' for update;
 if not found or p_key is null or v_month is null or extract(day from v_month)<>1 or v_month<date '2000-01-01' or v_month>date '2099-12-01' then raise exception 'Corretor ou competência inválidos.' using errcode='22023'; end if;
 if p_action in ('item','delete') then
  if nullif(p_data->>'id','') is not null then select * into v_old from public.broker_items where organization_id=p_org and broker_id=v_broker and reference_month=v_month and id=(p_data->>'id')::uuid and active for update; if not found then raise exception 'Lançamento indisponível.' using errcode='22023'; end if; end if;
  if p_action='item' then
   v_amount:=(p_data->>'amount')::bigint; v_receivable:=(p_data->>'receivable')::bigint;
   if v_amount is null or v_receivable is null or v_amount not between 0 and 100000000000 or v_receivable not between 0 and 100000000000 or v_amount+v_receivable=0 or coalesce(char_length(trim(p_data->>'description')),0) not between 1 and 200 then raise exception 'Preencha a descrição e um dos valores.' using errcode='22023'; end if;
   if exists(select 1 from public.broker_items where id=p_key and organization_id=p_org and broker_id=v_broker and reference_month=v_month and description=trim(p_data->>'description') and amount=v_amount and receivable=v_receivable and active) then return p_key; end if;
  else v_amount:=0; v_receivable:=0; if v_old.id is null then raise exception 'Selecione um lançamento.' using errcode='22023'; end if; end if;
  v_balance:=(gsi_private.broker_totals(p_org,v_broker,v_month)->>'balance')::numeric;
  if exists(select 1 from public.broker_payments where organization_id=p_org and broker_id=v_broker and reference_month=v_month) and v_balance+coalesce(v_old.amount,0)-coalesce(v_old.receivable,0)-v_amount+v_receivable<0 then raise exception 'Este ajuste deixaria o saldo inferior ao valor já pago.' using errcode='22023'; end if;
  if v_old.id is not null then update public.broker_items set active=false where id=v_old.id; end if;
  if p_action='item' then insert into public.broker_items(id,organization_id,broker_id,reference_month,description,amount,receivable) values(p_key,p_org,v_broker,v_month,trim(p_data->>'description'),v_amount,v_receivable); return p_key; end if;
  return v_old.id;
 elsif p_action='pay' then
  v_amount:=(p_data->>'amount')::bigint; v_date:=(p_data->>'date')::date;
  if v_amount is null or v_amount not between 1 and 100000000000 or v_date is null or v_date<v_month or v_date>(now() at time zone 'America/Sao_Paulo')::date then raise exception 'Informe valor e data válidos.' using errcode='22023'; end if;
  if exists(select 1 from public.broker_payments where id=p_key and organization_id=p_org and broker_id=v_broker and reference_month=v_month and amount=v_amount and paid_on=v_date) then return p_key; end if;
  v_balance:=(gsi_private.broker_totals(p_org,v_broker,v_month)->>'balance')::numeric;
  if v_amount>v_balance then raise exception 'O pagamento ultrapassa o saldo pendente.' using errcode='22023'; end if;
  insert into public.finance_options(organization_id,kind,name) values(p_org,'expense_category','Corretagens'),(p_org,'bank_account','Não informada (pagamento)'),(p_org,'payment_method','Não informado (pagamento)') on conflict do nothing;
  select id into strict v_category from public.finance_options where organization_id=p_org and kind='expense_category' and lower(name)='corretagens';
  select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)='não informada (pagamento)';
  select id into strict v_method from public.finance_options where organization_id=p_org and kind='payment_method' and lower(name)='não informado (pagamento)';
  update public.finance_options set active=true where id in(v_category,v_bank,v_method) and not active;
  v_entry:=(public.finance_write(p_org,p_key,'create',jsonb_build_object('direction','outflow','description','Corretagem '||left(v_name,180),'expected_cents',v_amount::text,'due_on',v_date,'reference_month',v_month,'category_id',v_category,'counterparty',left(v_name,120)))->>'id')::uuid;
  perform public.finance_write(p_org,md5('broker-payment:'||p_key)::uuid,'settle',jsonb_build_object('id',v_entry,'amount_cents',v_amount::text,'occurred_on',v_date,'bank_account_id',v_bank,'payment_method_id',v_method));
  insert into public.broker_payments(id,organization_id,broker_id,reference_month,paid_on,amount,entry_id) values(p_key,p_org,v_broker,v_month,v_date,v_amount,v_entry);
  return p_key;
 end if;
 raise exception 'Operação inválida.' using errcode='22023';
end; $$;
create function gsi_private.guard_broker_finance() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.first_rent_receipts where entry_id=old.id and active) or exists(select 1 from public.broker_payments where entry_id=old.id) then raise exception 'Este movimento pertence ao módulo de primeiro aluguel ou corretagens.' using errcode='22023'; end if;
 return case when tg_op='DELETE' then old else new end;
end; $$;
create trigger guard_broker_finance before update or delete on public.finance_entries for each row execute function gsi_private.guard_broker_finance();
revoke execute on function gsi_private.broker_totals(uuid,uuid,date),gsi_private.guard_broker_finance(),public.first_rents_read(uuid,date,text),public.broker_commissions_read(uuid,date,uuid),public.first_rent_write(uuid,uuid,jsonb),public.broker_commission_write(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.first_rents_read(uuid,date,text),public.broker_commissions_read(uuid,date,uuid),public.first_rent_write(uuid,uuid,jsonb),public.broker_commission_write(uuid,uuid,text,jsonb) to authenticated;
