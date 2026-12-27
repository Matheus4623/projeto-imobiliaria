create table public.agreements (
  id uuid primary key, organization_id uuid not null references public.organizations(id),
  lease_id uuid not null, owner_id uuid not null, tenant_id uuid not null, property_id uuid not null,
  fee_bps integer not null check (fee_bps between 0 and 10000),
  installment_count integer not null check (installment_count between 1 and 120),
  installment_cents bigint not null check (installment_cents between 1 and 100000000000),
  first_due date not null, created_by uuid not null, created_at timestamptz not null default now(),
  unique(organization_id,id),
  foreign key (organization_id,lease_id) references public.registry_records(organization_id,id),
  foreign key (organization_id,owner_id) references public.registry_records(organization_id,id),
  foreign key (organization_id,tenant_id) references public.registry_records(organization_id,id),
  foreign key (organization_id,property_id) references public.registry_records(organization_id,id)
);
create table public.agreement_payouts (
  id uuid primary key, organization_id uuid not null, owner_id uuid not null,
  reference_month date not null, paid_on date not null, amount_cents bigint not null check(amount_cents>0),
  entry_id uuid not null unique, unique(organization_id,id),
  foreign key(organization_id,owner_id) references public.registry_records(organization_id,id),
  foreign key(organization_id,entry_id) references public.finance_entries(organization_id,id)
);
create table public.agreement_installments (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, agreement_id uuid not null,
  number integer not null, due_on date not null, paid_on date, paid bigint not null default 0,
  honorarium bigint not null default 0, discount bigint not null default 0, expenses bigint not null default 0,
  subtotal bigint not null default 0, administration bigint not null default 0, payout bigint not null default 0,
  entry_id uuid unique, payout_id uuid,
  unique(agreement_id,number),
  check(paid>=0 and honorarium>=0 and discount>=0 and expenses>=0 and subtotal=paid-honorarium-discount-expenses and subtotal>=0 and administration>=0 and payout=subtotal-administration and payout>=0),
  check((paid_on is null and paid=0 and entry_id is null) or (paid_on is not null and paid>0 and entry_id is not null)),
  foreign key(organization_id,agreement_id) references public.agreements(organization_id,id),
  foreign key(organization_id,entry_id) references public.finance_entries(organization_id,id),
  foreign key(organization_id,payout_id) references public.agreement_payouts(organization_id,id)
);
create index agreement_installments_period on public.agreement_installments(organization_id,due_on);
create index agreement_installments_receipts on public.agreement_installments(organization_id,paid_on,payout_id);
create index agreement_payouts_period on public.agreement_payouts(organization_id,reference_month,owner_id);
alter table public.agreements enable row level security;
alter table public.agreement_installments enable row level security;
alter table public.agreement_payouts enable row level security;
revoke all on public.agreements,public.agreement_installments,public.agreement_payouts from public,anon,authenticated;

create function public.agreements_read(p_org uuid,p_month date,p_query text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
 return jsonb_build_object('leases',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'owner',o.name,'tenant',t.name,'property',p.name,'fee_bps',coalesce(p.fee_bps,0)) order by o.name,t.name)
 from public.registry_records l join public.registry_records o on o.id=l.owner_id join public.registry_records t on t.id=l.tenant_id join public.registry_records p on p.id=l.property_id where l.organization_id=p_org and l.kind='lease' and l.status<>'cancelled'),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.due_on,r.owner,r.tenant) from (
 select i.id,i.number,a.installment_count,a.installment_cents,i.due_on,i.paid_on,i.paid,i.honorarium,i.discount,i.expenses,i.subtotal,i.administration,i.payout,a.fee_bps,a.owner_id,o.name owner,t.name tenant,p.name property,i.payout_id
 from public.agreement_installments i join public.agreements a on a.id=i.agreement_id join public.registry_records o on o.id=a.owner_id join public.registry_records t on t.id=a.tenant_id join public.registry_records p on p.id=a.property_id
 where i.organization_id=p_org and (i.due_on>=p_month and i.due_on<p_month+interval '1 month' or i.paid_on>=p_month and i.paid_on<p_month+interval '1 month')
 and (coalesce(p_query,'')='' or concat_ws(' ',o.name,t.name,p.name) ilike '%'||p_query||'%')) r),'[]'::jsonb),
 'payouts',coalesce((select jsonb_agg(to_jsonb(r) order by r.owner) from (
 select a.owner_id,o.name owner,sum(i.payout) amount,max(i.paid_on) latest from public.agreement_installments i join public.agreements a on a.id=i.agreement_id join public.registry_records o on o.id=a.owner_id
 where i.organization_id=p_org and i.paid_on>=p_month and i.paid_on<p_month+interval '1 month' and i.payout_id is null and i.payout>0 and (coalesce(p_query,'')='' or exists(select 1 from public.agreements x join public.registry_records t on t.id=x.tenant_id join public.registry_records p on p.id=x.property_id where x.owner_id=a.owner_id and concat_ws(' ',o.name,t.name,p.name) ilike '%'||p_query||'%')) group by a.owner_id,o.name) r),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(r) order by r.paid_on desc,r.owner) from (select a.id,a.owner_id,o.name owner,a.amount_cents amount,a.paid_on from public.agreement_payouts a join public.registry_records o on o.id=a.owner_id where a.organization_id=p_org and a.reference_month=p_month and (coalesce(p_query,'')='' or o.name ilike '%'||p_query||'%')) r),'[]'::jsonb));
end; $$;

create function public.agreements_write(p_org uuid,p_key uuid,p_action text,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 l public.registry_records%rowtype; v_agreement public.agreements%rowtype; v_installment public.agreement_installments%rowtype;
 v_first date; v_count int; v_amount bigint; v_date date; v_month date; v_owner uuid;
 v_honor bigint; v_discount bigint; v_expenses bigint; v_subtotal bigint; v_fee bigint;
 v_entry uuid; v_category uuid; v_bank uuid; v_method uuid; v_name text;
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
  if v_installment.paid_on is not null then raise exception 'Esta parcela já foi recebidv_agreement.' using errcode='22023'; end if;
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
  v_owner:=(p_data->>'owner')::uuid; v_month:=(p_data->>'month')::date;
  select name into v_name from public.registry_records where organization_id=p_org and id=v_owner and kind='owner' for update;
  if not found or v_month is null or extract(day from v_month)<>1 then raise exception 'Proprietário ou competência inválidos.' using errcode='22023'; end if;
  if exists(select 1 from public.agreement_payouts where organization_id=p_org and id=p_key and owner_id=v_owner and reference_month=v_month and amount_cents=v_amount and paid_on=v_date) then return p_key; end if;
  if not exists(select 1 from public.agreement_installments i join public.agreements a on a.id=i.agreement_id where i.organization_id=p_org and a.owner_id=v_owner and i.paid_on>=v_month and i.paid_on<v_month+interval '1 month' and i.payout_id is null and i.payout>0) then raise exception 'Não há valores de acordos para repassar.' using errcode='22023'; end if;
  if (select sum(i.payout) from public.agreement_installments i join public.agreements a on a.id=i.agreement_id where i.organization_id=p_org and a.owner_id=v_owner and i.paid_on>=v_month and i.paid_on<v_month+interval '1 month' and i.payout_id is null and i.payout>0) is distinct from v_amount or exists(select 1 from public.agreement_installments i join public.agreements a on a.id=i.agreement_id where i.organization_id=p_org and a.owner_id=v_owner and i.paid_on>=v_month and i.paid_on<v_month+interval '1 month' and i.payout_id is null and i.payout>0 and i.paid_on>v_date) then raise exception 'Confira o total e a data do repasse após o último recebimento.' using errcode='22023'; end if;
  insert into public.finance_options(organization_id,kind,name) values(p_org,'expense_category','Repasses aos proprietários'),(p_org,'bank_account','Não informada (pagamento)'),(p_org,'payment_method','Não informado (pagamento)') on conflict do nothing;
  select id into strict v_category from public.finance_options where organization_id=p_org and kind='expense_category' and lower(name)='repasses aos proprietários';
  select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)='não informada (pagamento)';
  select id into strict v_method from public.finance_options where organization_id=p_org and kind='payment_method' and lower(name)='não informado (pagamento)';
  update public.finance_options set active=true where id in (v_category,v_bank,v_method) and not active;
  v_entry:=(public.finance_write(p_org,p_key,'create',jsonb_build_object('direction','outflow','description','Repasse de acordos · '||left(v_name,170),'expected_cents',v_amount::text,'due_on',v_date,'reference_month',v_month,'category_id',v_category,'counterparty',left(v_name,120)))->>'id')::uuid;
  perform public.finance_write(p_org,md5('agreement-payout:'||p_key)::uuid,'settle',jsonb_build_object('id',v_entry,'amount_cents',v_amount::text,'occurred_on',v_date,'bank_account_id',v_bank,'payment_method_id',v_method));
  insert into public.agreement_payouts(id,organization_id,owner_id,reference_month,paid_on,amount_cents,entry_id) values(p_key,p_org,v_owner,v_month,v_date,v_amount,v_entry);
  update public.agreement_installments i set payout_id=p_key from public.agreements a where i.agreement_id=a.id and i.organization_id=p_org and a.owner_id=v_owner and i.paid_on>=v_month and i.paid_on<v_month+interval '1 month' and i.payout_id is null and i.payout>0;
  return p_key;
 end if;
 raise exception 'Operação inválida.' using errcode='22023';
end; $$;

create function gsi_private.guard_agreement_finances() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.agreement_installments where entry_id=old.id) or exists(select 1 from public.agreement_payouts where entry_id=old.id) then raise exception 'Este lançamento pertence aos Acordos.' using errcode='22023'; end if;
 return case when tg_op='DELETE' then old else new end;
end; $$;
create trigger guard_agreement_finances before update or delete on public.finance_entries for each row execute function gsi_private.guard_agreement_finances();
revoke execute on function public.agreements_read(uuid,date,text),public.agreements_write(uuid,uuid,text,jsonb),gsi_private.guard_agreement_finances() from public,anon,authenticated;
grant execute on function public.agreements_read(uuid,date,text),public.agreements_write(uuid,uuid,text,jsonb) to authenticated;
