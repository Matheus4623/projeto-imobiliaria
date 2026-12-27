-- Keep legacy deductions in amount; new manual commissions store the closing amount separately.
alter table public.broker_items add column closing_amount bigint check(closing_amount between 1 and 100000000000), add column commission_bps integer check(commission_bps between 1 and 10000);
alter table public.broker_items add constraint broker_item_closing_commission check(closing_amount is null or (amount=0 and receivable between 1 and closing_amount));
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
 'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'description',description,'amount',amount,'receivable',receivable,'closing_amount',closing_amount,'commission_bps',commission_bps) order by created_at,id) from public.broker_items where organization_id=p_org and broker_id=p_broker and reference_month=p_month and active),'[]'::jsonb),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'paid_on',paid_on,'amount',amount) order by paid_on,id) from public.broker_payments where organization_id=p_org and broker_id=p_broker and reference_month=p_month),'[]'::jsonb),
 'commissions',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'date',f.received_on,'address',coalesce(nullif(concat_ws(', ',nullif(p.details->>'address',''),nullif(p.details->>'number','')),''),p.name),'amount',f.broker_commission,'gross',f.amount,'net',f.amount-f.expenses) order by f.received_on) from public.first_rent_receipts f join public.registry_records p on p.id=f.property_id where f.organization_id=p_org and f.broker_id=p_broker and f.active and f.received_on>=p_month and f.received_on<p_month+interval '1 month'),'[]'::jsonb));
end; $$;



create or replace function public.broker_commission_write(p_org uuid,p_key uuid,p_action text,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_broker uuid:=(p_data->>'broker')::uuid; v_month date:=(p_data->>'month')::date; v_name text; v_amount bigint; v_receivable bigint; v_id uuid; v_date date; v_entry uuid; v_category uuid; v_bank uuid; v_method uuid; v_balance numeric; v_old public.broker_items%rowtype; v_closing bigint; v_bps integer;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 select name into v_name from public.registry_records where organization_id=p_org and id=v_broker and kind='partner' for update;
 if not found or p_key is null or v_month is null or extract(day from v_month)<>1 or v_month<date '2000-01-01' or v_month>date '2099-12-01' then raise exception 'Corretor ou competência inválidos.' using errcode='22023'; end if;
 if p_action in ('item','delete') then
  if nullif(p_data->>'id','') is not null then select * into v_old from public.broker_items where organization_id=p_org and broker_id=v_broker and reference_month=v_month and id=(p_data->>'id')::uuid and active for update; if not found then raise exception 'Lançamento indisponível.' using errcode='22023'; end if; end if;
  if p_action='item' then
   v_amount:=(p_data->>'amount')::bigint; v_receivable:=(p_data->>'receivable')::bigint;
   if p_data?'closing_amount' then
    v_closing:=(p_data->>'closing_amount')::bigint;v_bps:=(p_data->>'commission_bps')::integer;
    if v_closing is null or v_closing not between 1 and 100000000000 or (v_bps is not null and v_bps not between 1 and 10000) then raise exception 'Informe o valor do fechamento e uma comissão válida.' using errcode='22023';end if;
    v_amount:=0;
    if v_bps is not null then v_receivable:=round(v_closing::numeric*v_bps/10000)::bigint;end if;
    if v_receivable is null or v_receivable not between 1 and v_closing then raise exception 'A comissão deve ser positiva e não superar o fechamento.' using errcode='22023';end if;
   end if;
   if v_amount is null or v_receivable is null or v_amount not between 0 and 100000000000 or v_receivable not between 0 and 100000000000 or v_amount+v_receivable=0 or coalesce(char_length(trim(p_data->>'description')),0) not between 1 and 200 then raise exception 'Preencha a descrição e um dos valores.' using errcode='22023'; end if;
   if exists(select 1 from public.broker_items where id=p_key and organization_id=p_org and broker_id=v_broker and reference_month=v_month and description=trim(p_data->>'description') and amount=v_amount and receivable=v_receivable and closing_amount is not distinct from v_closing and commission_bps is not distinct from v_bps and active) then return p_key; end if;
  else v_amount:=0; v_receivable:=0; if v_old.id is null then raise exception 'Selecione um lançamento.' using errcode='22023'; end if; end if;
  if v_old.id is not null and exists(select 1 from public.broker_payment_allocations where organization_id=p_org and source_kind='item' and source_id=v_old.id) then raise exception 'Este lançamento já possui pagamento registrado.' using errcode='22023';end if;
  if coalesce((select sum(amount) from public.broker_items where organization_id=p_org and broker_id=v_broker and reference_month=v_month and active),0)-coalesce(v_old.amount,0)+v_amount < coalesce((select sum(deduction) from public.broker_payment_allocations where organization_id=p_org and broker_id=v_broker and reference_month=v_month),0) then raise exception 'Este valor já foi utilizado em pagamento.' using errcode='22023';end if;
  v_balance:=(gsi_private.broker_totals(p_org,v_broker,v_month)->>'balance')::numeric;
  if exists(select 1 from public.broker_payments where organization_id=p_org and broker_id=v_broker and reference_month=v_month) and v_balance+coalesce(v_old.amount,0)-coalesce(v_old.receivable,0)-v_amount+v_receivable<0 then raise exception 'Este ajuste deixaria o saldo inferior ao valor já pago.' using errcode='22023'; end if;
  if v_old.id is not null then update public.broker_items set active=false where id=v_old.id; end if;
  if p_action='item' then insert into public.broker_items(id,organization_id,broker_id,reference_month,description,amount,receivable,closing_amount,commission_bps) values(p_key,p_org,v_broker,v_month,trim(p_data->>'description'),v_amount,v_receivable,v_closing,v_bps); return p_key; end if;
  return v_old.id;
 elsif p_action='pay' then
  return public.broker_pay_selected(p_org,p_key,p_data);
 end if;
 raise exception 'Operação inválida.' using errcode='22023';
end; $$;


