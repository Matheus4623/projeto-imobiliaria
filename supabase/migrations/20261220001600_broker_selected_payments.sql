create table public.broker_payment_allocations (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null,
  broker_id uuid not null, reference_month date not null, request_id uuid not null,
  payment_id uuid references public.broker_payments(id), source_kind text not null check(source_kind in ('commission','item')),
  source_id uuid not null, cash bigint not null check(cash>=0), deduction bigint not null check(deduction>=0),
  paid_on date not null, check(cash+deduction>0), unique(organization_id,request_id,source_kind,source_id),
  foreign key(organization_id,broker_id) references public.registry_records(organization_id,id)
);
create index broker_payment_allocations_source on public.broker_payment_allocations(organization_id,broker_id,reference_month,source_kind,source_id);
alter table public.broker_payment_allocations enable row level security;
revoke all on public.broker_payment_allocations from public,anon,authenticated;

create function gsi_private.broker_open_sources(p_org uuid,p_broker uuid,p_month date)
returns table(source_kind text,source_id uuid,sort_day timestamptz,remaining bigint)
language sql stable set search_path='' as $$
 select s.kind,s.id,s.sort_day,greatest(0,s.credit-coalesce(a.allocated,0))::bigint
 from (
   select 'commission'::text kind,f.id,f.received_on::timestamptz sort_day,f.broker_commission credit
   from public.first_rent_receipts f where f.organization_id=p_org and f.broker_id=p_broker and f.active and f.received_on>=p_month and f.received_on<p_month+interval '1 month' and f.broker_commission>0
   union all
   select 'item',i.id,i.created_at,i.receivable from public.broker_items i where i.organization_id=p_org and i.broker_id=p_broker and i.reference_month=p_month and i.active and i.receivable>0
 ) s left join lateral(select sum(cash+deduction) allocated from public.broker_payment_allocations a where a.organization_id=p_org and a.broker_id=p_broker and a.reference_month=p_month and a.source_kind=s.kind and a.source_id=s.id) a on true;
$$;
-- Older payments stored only a monthly total. Allocate their cash and existing deductions in chronological order to preserve the recorded balance.
do $$
declare p record; s record; v_cash bigint; v_deductions bigint; v_deduct bigint; v_apply bigint;
begin
 for p in select * from public.broker_payments order by paid_on,id loop
  v_cash:=p.amount;
  select greatest(0,coalesce((select sum(amount) from public.broker_items where organization_id=p.organization_id and broker_id=p.broker_id and reference_month=p.reference_month and active),0)-coalesce((select sum(deduction) from public.broker_payment_allocations where organization_id=p.organization_id and broker_id=p.broker_id and reference_month=p.reference_month),0)) into v_deductions;
  for s in select * from gsi_private.broker_open_sources(p.organization_id,p.broker_id,p.reference_month) where remaining>0 order by sort_day,source_kind,source_id loop
   v_deduct:=least(v_deductions,s.remaining);v_apply:=least(v_cash,s.remaining-v_deduct);
   if v_deduct+v_apply>0 then insert into public.broker_payment_allocations(organization_id,broker_id,reference_month,request_id,payment_id,source_kind,source_id,cash,deduction,paid_on) values(p.organization_id,p.broker_id,p.reference_month,p.id,p.id,s.source_kind,s.source_id,v_apply,v_deduct,p.paid_on);end if;
   v_cash:=v_cash-v_apply;v_deductions:=v_deductions-v_deduct;
   if v_cash=0 and v_deductions=0 then exit;end if;
  end loop;
 end loop;
end; $$;

create function public.broker_pay_selected(p_org uuid,p_key uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_broker uuid:=(p_data->>'broker')::uuid;v_month date:=(p_data->>'month')::date;v_date date:=(p_data->>'date')::date;v_cash bigint:=(p_data->>'amount')::bigint;v_name text;v_ids uuid[];v_total bigint;v_deductions bigint;v_available bigint;v_actual bigint;v_cash_left bigint;v_deduct bigint;v_apply bigint;v_entry uuid;v_category uuid;v_bank uuid;v_method uuid;s record;v_explicit boolean:=p_data?'ids';
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501';end if;
 select name into v_name from public.registry_records where organization_id=p_org and id=v_broker and kind='partner' for update;
 if not found or p_key is null or v_month is null or extract(day from v_month)<>1 or v_month<date '2000-01-01' or v_month>date '2099-12-01' or v_date is null or v_date<v_month or v_date>(now() at time zone 'America/Sao_Paulo')::date or v_cash is null or v_cash not between 0 and 100000000000 then raise exception 'Confira o corretor, a competência, a data e o valor.' using errcode='22023';end if;
 if exists(select 1 from public.broker_payment_allocations where organization_id=p_org and request_id=p_key) then
  if (select coalesce(sum(cash),0) from public.broker_payment_allocations where organization_id=p_org and request_id=p_key and broker_id=v_broker and reference_month=v_month and paid_on=v_date) is distinct from v_cash then raise exception 'Solicitação de pagamento já utilizada.' using errcode='22023';end if;
  if v_explicit and (select array_agg(distinct source_id order by source_id) from public.broker_payment_allocations where organization_id=p_org and request_id=p_key) is distinct from (select array_agg(distinct value::uuid order by value::uuid) from jsonb_array_elements_text(p_data->'ids')) then raise exception 'Solicitação de pagamento já utilizada.' using errcode='22023';end if;
  return p_key;
 end if;
 if v_explicit then
  if jsonb_typeof(p_data->'ids') is distinct from 'array' then raise exception 'Selecione os lançamentos.' using errcode='22023';end if;
  select array_agg(distinct value::uuid) into v_ids from jsonb_array_elements_text(p_data->'ids');
  if coalesce(cardinality(v_ids),0)=0 or (select count(*) from gsi_private.broker_open_sources(p_org,v_broker,v_month) where source_id=any(v_ids) and remaining>0)<>cardinality(v_ids) then raise exception 'Selecione lançamentos pendentes válidos.' using errcode='22023';end if;
 end if;
 select coalesce(sum(remaining),0) into v_total from gsi_private.broker_open_sources(p_org,v_broker,v_month) where remaining>0 and (not v_explicit or source_id=any(v_ids));
 select greatest(0,coalesce((select sum(amount) from public.broker_items where organization_id=p_org and broker_id=v_broker and reference_month=v_month and active),0)-coalesce((select sum(deduction) from public.broker_payment_allocations where organization_id=p_org and broker_id=v_broker and reference_month=v_month),0)) into v_deductions;
 v_available:=least(v_total,v_deductions);v_actual:=v_total-v_available;
 if v_total=0 or v_cash>v_actual or (v_explicit and v_cash<>v_actual) or (not v_explicit and v_cash=0) then raise exception 'O saldo dos lançamentos mudou. Confira a seleção e o valor.' using errcode='22023';end if;
 if v_cash>0 then
  insert into public.finance_options(organization_id,kind,name) values(p_org,'expense_category','Corretagens'),(p_org,'bank_account','Não informada (pagamento)'),(p_org,'payment_method','Não informado (pagamento)') on conflict do nothing;
  select id into strict v_category from public.finance_options where organization_id=p_org and kind='expense_category' and lower(name)='corretagens';
  select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)='não informada (pagamento)';
  select id into strict v_method from public.finance_options where organization_id=p_org and kind='payment_method' and lower(name)='não informado (pagamento)';
  update public.finance_options set active=true where id in(v_category,v_bank,v_method) and not active;
  v_entry:=(public.finance_write(p_org,p_key,'create',jsonb_build_object('direction','outflow','description','Corretagem '||left(v_name,180),'expected_cents',v_cash::text,'due_on',v_date,'reference_month',v_month,'category_id',v_category,'counterparty',left(v_name,120)))->>'id')::uuid;
  perform public.finance_write(p_org,md5('broker-payment:'||p_key)::uuid,'settle',jsonb_build_object('id',v_entry,'amount_cents',v_cash::text,'occurred_on',v_date,'bank_account_id',v_bank,'payment_method_id',v_method));
  insert into public.broker_payments(id,organization_id,broker_id,reference_month,paid_on,amount,entry_id) values(p_key,p_org,v_broker,v_month,v_date,v_cash,v_entry);
 end if;
 v_cash_left:=v_cash;
 for s in select * from gsi_private.broker_open_sources(p_org,v_broker,v_month) where remaining>0 and (not v_explicit or source_id=any(v_ids)) order by sort_day,source_kind,source_id loop
  v_deduct:=least(v_available,s.remaining);v_apply:=least(v_cash_left,s.remaining-v_deduct);
  if v_deduct+v_apply>0 then insert into public.broker_payment_allocations(organization_id,broker_id,reference_month,request_id,payment_id,source_kind,source_id,cash,deduction,paid_on) values(p_org,v_broker,v_month,p_key,case when v_cash>0 then p_key else null end,s.source_kind,s.source_id,v_apply,v_deduct,v_date);end if;
  v_available:=v_available-v_deduct;v_cash_left:=v_cash_left-v_apply;
  if v_cash_left=0 and v_available=0 then exit;end if;
 end loop;
 return p_key;
end; $$;
revoke execute on function gsi_private.broker_open_sources(uuid,uuid,date),public.broker_pay_selected(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.broker_pay_selected(uuid,uuid,jsonb) to authenticated;

create function gsi_private.guard_broker_allocated_commission() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.active and not new.active and exists(select 1 from public.broker_payment_allocations where organization_id=old.organization_id and source_kind='commission' and source_id=old.id) then raise exception 'A comissão deste lançamento já foi baixada.' using errcode='22023';end if;
 return new;
end; $$;
create trigger guard_broker_allocated_commission before update on public.first_rent_receipts for each row execute function gsi_private.guard_broker_allocated_commission();
revoke execute on function gsi_private.guard_broker_allocated_commission() from public,anon,authenticated;
create or replace function public.broker_commissions_read(p_org uuid,p_month date,p_broker uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_name text; v_totals jsonb;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 if p_broker is null then return jsonb_build_object('brokers',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name)||gsi_private.broker_totals(p_org,r.id,p_month) order by r.name) from public.registry_records r where r.organization_id=p_org and r.kind='partner' and (r.status='active' or exists(select 1 from public.first_rent_receipts f where f.broker_id=r.id and f.active) or exists(select 1 from public.broker_items i where i.broker_id=r.id and i.active) or exists(select 1 from public.broker_payments p where p.broker_id=r.id))),'[]'::jsonb)); end if;
 select name into v_name from public.registry_records where organization_id=p_org and id=p_broker and kind='partner';
 if not found then return null; end if;
 v_totals:=gsi_private.broker_totals(p_org,p_broker,p_month);
 return jsonb_build_object('id',p_broker,'name',v_name,'totals',v_totals,
 'allocations',coalesce((select jsonb_agg(jsonb_build_object('source_id',source_id,'kind',source_kind,'cash',cash,'deduction',deduction)) from public.broker_payment_allocations where organization_id=p_org and broker_id=p_broker and reference_month=p_month),'[]'::jsonb),
 'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'description',description,'amount',amount,'receivable',receivable) order by created_at,id) from public.broker_items where organization_id=p_org and broker_id=p_broker and reference_month=p_month and active),'[]'::jsonb),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'paid_on',paid_on,'amount',amount) order by paid_on,id) from public.broker_payments where organization_id=p_org and broker_id=p_broker and reference_month=p_month),'[]'::jsonb),
 'commissions',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'date',f.received_on,'address',coalesce(nullif(concat_ws(', ',nullif(p.details->>'address',''),nullif(p.details->>'number','')),''),p.name),'amount',f.broker_commission) order by f.received_on) from public.first_rent_receipts f join public.registry_records p on p.id=f.property_id where f.organization_id=p_org and f.broker_id=p_broker and f.active and f.received_on>=p_month and f.received_on<p_month+interval '1 month'),'[]'::jsonb));
end; $$;


create or replace function public.broker_commission_write(p_org uuid,p_key uuid,p_action text,p_data jsonb) returns uuid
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
  if v_old.id is not null and exists(select 1 from public.broker_payment_allocations where organization_id=p_org and source_kind='item' and source_id=v_old.id) then raise exception 'Este lançamento já possui pagamento registrado.' using errcode='22023';end if;
  if coalesce((select sum(amount) from public.broker_items where organization_id=p_org and broker_id=v_broker and reference_month=v_month and active),0)-coalesce(v_old.amount,0)+v_amount < coalesce((select sum(deduction) from public.broker_payment_allocations where organization_id=p_org and broker_id=v_broker and reference_month=v_month),0) then raise exception 'Este valor já foi utilizado em pagamento.' using errcode='22023';end if;
  v_balance:=(gsi_private.broker_totals(p_org,v_broker,v_month)->>'balance')::numeric;
  if exists(select 1 from public.broker_payments where organization_id=p_org and broker_id=v_broker and reference_month=v_month) and v_balance+coalesce(v_old.amount,0)-coalesce(v_old.receivable,0)-v_amount+v_receivable<0 then raise exception 'Este ajuste deixaria o saldo inferior ao valor já pago.' using errcode='22023'; end if;
  if v_old.id is not null then update public.broker_items set active=false where id=v_old.id; end if;
  if p_action='item' then insert into public.broker_items(id,organization_id,broker_id,reference_month,description,amount,receivable) values(p_key,p_org,v_broker,v_month,trim(p_data->>'description'),v_amount,v_receivable); return p_key; end if;
  return v_old.id;
 elsif p_action='pay' then
  return public.broker_pay_selected(p_org,p_key,p_data);
 end if;
 raise exception 'Operação inválida.' using errcode='22023';
end; $$;

