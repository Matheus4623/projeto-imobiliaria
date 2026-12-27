-- Guias pagas e reembolsos efetivos mantêm seus próprios lançamentos financeiros.
create table public.legal_guides (
  organization_id uuid not null,
  entry_id uuid not null,
  owner_id uuid not null,
  tenant_id uuid not null,
  primary key(organization_id,entry_id),
  foreign key(organization_id,entry_id) references public.finance_entries(organization_id,id),
  foreign key(organization_id,owner_id) references public.registry_records(organization_id,id),
  foreign key(organization_id,tenant_id) references public.registry_records(organization_id,id)
);
create table public.legal_guide_refunds (
  organization_id uuid not null,
  guide_entry_id uuid not null,
  entry_id uuid not null,
  request_id uuid not null,
  primary key(organization_id,entry_id),
  unique(organization_id,request_id),
  foreign key(organization_id,guide_entry_id) references public.legal_guides(organization_id,entry_id),
  foreign key(organization_id,entry_id) references public.finance_entries(organization_id,id)
);
create index legal_guide_refunds_guide_idx on public.legal_guide_refunds(organization_id,guide_entry_id);
alter table public.legal_guides enable row level security;
alter table public.legal_guide_refunds enable row level security;
revoke all on public.legal_guides,public.legal_guide_refunds from public,anon,authenticated;

create function public.legal_guide_refund(p_org uuid,p_key uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_guide uuid:=(p_data->>'guide_id')::uuid;
  v_amount bigint:=(p_data->>'amount_cents')::bigint;
  v_date date:=(p_data->>'occurred_on')::date;
  v_guide_date date;
  v_paid bigint;
  v_refunded numeric;
  v_name text;
  v_category uuid;
  v_entry uuid;
  v_prior record;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  select e.due_on,e.settled_cents,o.name into v_guide_date,v_paid,v_name
    from public.legal_guides g join public.finance_entries e on (e.organization_id,e.id)=(g.organization_id,g.entry_id)
    join public.registry_records o on (o.organization_id,o.id)=(g.organization_id,g.owner_id)
    where g.organization_id=p_org and g.entry_id=v_guide and e.cancelled_at is null for update of e;
  if not found then raise exception 'Guia indisponível.' using errcode='P0002'; end if;
  if p_key is null or v_amount is null or v_amount not between 1 and 9007199254740991 or v_date is null or v_date<v_guide_date or v_date>(now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Informe um valor e uma data de reembolso válida, desde o pagamento da guia.' using errcode='22023';
  end if;
  select r.guide_entry_id,r.entry_id,e.expected_cents,e.due_on,c.actor_id into v_prior
    from public.legal_guide_refunds r join public.finance_entries e on (e.organization_id,e.id)=(r.organization_id,r.entry_id)
    join public.finance_commands c on c.organization_id=r.organization_id and c.request_id=r.request_id
    where r.organization_id=p_org and r.request_id=p_key;
  if found then
    if (v_prior.guide_entry_id,v_prior.expected_cents,v_prior.due_on,v_prior.actor_id) is distinct from (v_guide,v_amount,v_date,auth.uid()) then
      raise exception 'Identificador já utilizado.' using errcode='GSI02';
    end if;
    return v_prior.entry_id;
  end if;
  select coalesce(sum(e.settled_cents),0) into v_refunded from public.legal_guide_refunds r
    join public.finance_entries e on (e.organization_id,e.id)=(r.organization_id,r.entry_id)
    where r.organization_id=p_org and r.guide_entry_id=v_guide and e.cancelled_at is null;
  if v_amount>v_paid-v_refunded then raise exception 'O reembolso ultrapassa o saldo da guia.' using errcode='22023'; end if;
  select id into v_category from public.finance_options where organization_id=p_org and kind='income_category' and lower(name)='reembolsos recebidos' and active;
  if v_category is null then raise exception 'A categoria Reembolsos recebidos está indisponível.' using errcode='22023'; end if;
  v_entry:=(public.finance_receive_now(p_org,p_key,jsonb_build_object('description','Reembolso de guia jurídica · '||left(v_name,168),'expected_cents',v_amount::text,
    'occurred_on',v_date,'category_id',v_category,'counterparty',left(v_name,120),'notes','')) ->>'id')::uuid;
  insert into public.legal_guide_refunds(organization_id,guide_entry_id,entry_id,request_id) values(p_org,v_guide,v_entry,p_key);
  return v_entry;
end;
$$;

create function public.legal_guide_create(p_org uuid,p_key uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_owner uuid:=(p_data->>'owner_id')::uuid;
  v_tenant uuid:=(p_data->>'tenant_id')::uuid;
  v_date date:=(p_data->>'occurred_on')::date;
  v_amount bigint:=(p_data->>'amount_cents')::bigint;
  v_refund bigint:=coalesce((p_data->>'refund_cents')::bigint,0);
  v_refund_date date:=coalesce(nullif(p_data->>'refund_on','')::date,v_date);
  v_owner_name text;
  v_category uuid;
  v_entry uuid;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501'; end if;
  if p_key is null or v_date is null or v_date<date '2000-01-01' or v_date>(now() at time zone 'America/Sao_Paulo')::date or v_amount is null or v_amount not between 1 and 9007199254740991 or v_refund not between 0 and v_amount then
    raise exception 'Confira a data, o valor da guia e o reembolso.' using errcode='22023';
  end if;
  select name into v_owner_name from public.registry_records where organization_id=p_org and id=v_owner and kind='owner';
  if not found or not exists(select 1 from public.registry_records where organization_id=p_org and id=v_tenant and kind='tenant') then raise exception 'Selecione um proprietário e um inquilino cadastrados.' using errcode='22023'; end if;
  select id into v_category from public.finance_options where organization_id=p_org and kind='expense_category' and lower(name)='guias jurídicas' and active;
  if v_category is null then raise exception 'A categoria Guias jurídicas está indisponível.' using errcode='22023'; end if;
  v_entry:=(public.finance_write(p_org,p_key,'create',jsonb_build_object('direction','outflow','description','Guia jurídica · '||left(v_owner_name,175),'expected_cents',v_amount::text,
    'due_on',v_date,'reference_month',date_trunc('month',v_date)::date,'category_id',v_category,'counterparty',left(v_owner_name,120),
    'legal_owner',v_owner,'legal_tenant',v_tenant,'initial_refund',v_refund,'refund_on',v_refund_date)) ->>'id')::uuid;
  perform public.finance_payable_settle(p_org,md5('legal-guide-pay:'||p_org::text||':'||p_key::text)::uuid,jsonb_build_object('id',v_entry,'amount_cents',v_amount::text,'occurred_on',v_date));
  insert into public.legal_guides(organization_id,entry_id,owner_id,tenant_id) values(p_org,v_entry,v_owner,v_tenant) on conflict do nothing;
  if v_refund>0 then perform public.legal_guide_refund(p_org,md5('legal-guide-refund:'||p_org::text||':'||p_key::text)::uuid,
    jsonb_build_object('guide_id',v_entry,'amount_cents',v_refund::text,'occurred_on',v_refund_date)); end if;
  return v_entry;
end;
$$;

create function public.legal_guides_read(p_org uuid,p_month date,p_search text,p_page integer)
returns jsonb language sql stable security definer set search_path='' as $$
  with matched as materialized (
    select g.entry_id,e.due_on as paid_on,o.name as owner,t.name as tenant,e.settled_cents as amount,
      coalesce((select sum(re.settled_cents) from public.legal_guide_refunds r join public.finance_entries re on (re.organization_id,re.id)=(r.organization_id,r.entry_id)
        where r.organization_id=g.organization_id and r.guide_entry_id=g.entry_id and re.cancelled_at is null),0) as refund
    from public.legal_guides g join public.finance_entries e on (e.organization_id,e.id)=(g.organization_id,g.entry_id)
    join public.registry_records o on (o.organization_id,o.id)=(g.organization_id,g.owner_id)
    join public.registry_records t on (t.organization_id,t.id)=(g.organization_id,g.tenant_id)
    where g.organization_id=p_org and e.reference_month=p_month and e.cancelled_at is null and e.settled_cents>0
      and strpos(lower(concat_ws(' ',o.name,t.name)),lower(left(coalesce(p_search,''),120)))>0
  ), totals as (
    select count(*) as count,coalesce(sum(amount),0)::text as amount,coalesce(sum(refund),0)::text as refund,coalesce(sum(amount-refund),0)::text as net from matched
  ), rows as (
    select entry_id,paid_on,owner,tenant,amount::text as amount,refund::text as refund from matched order by paid_on,entry_id limit 15 offset ((greatest(1,least(coalesce(p_page,1),10000))-1)*15)
  )
  select jsonb_build_object('totals',(select to_jsonb(t) from totals t),'rows',coalesce((select jsonb_agg(to_jsonb(r) order by paid_on,entry_id) from rows r),'[]'))
  where exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active);
$$;

-- Protege vínculos e impede estornar uma guia abaixo do total reembolsado.
create function gsi_private.guard_legal_guide_finance() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_refund numeric;
begin
  if exists(select 1 from public.legal_guides where organization_id=old.organization_id and entry_id=old.id) then
    if tg_op='DELETE' then raise exception 'A guia jurídica possui histórico financeiro.' using errcode='22023'; end if;
    select coalesce(sum(e.settled_cents),0) into v_refund from public.legal_guide_refunds r join public.finance_entries e on (e.organization_id,e.id)=(r.organization_id,r.entry_id)
      where r.organization_id=old.organization_id and r.guide_entry_id=old.id and e.cancelled_at is null;
    if new.settled_cents<v_refund then raise exception 'Estorne os reembolsos antes de estornar a guia.' using errcode='22023'; end if;
    if (new.reference_month,new.due_on,new.category_id,new.expected_cents) is distinct from (old.reference_month,old.due_on,old.category_id,old.expected_cents) then raise exception 'A guia jurídica possui vínculos financeiros.' using errcode='22023'; end if;
  elsif exists(select 1 from public.legal_guide_refunds where organization_id=old.organization_id and entry_id=old.id) then
    if tg_op='DELETE' then raise exception 'O reembolso possui histórico financeiro.' using errcode='22023'; end if;
    if (new.reference_month,new.due_on,new.category_id,new.expected_cents) is distinct from (old.reference_month,old.due_on,old.category_id,old.expected_cents) then raise exception 'O reembolso pertence a uma guia jurídica.' using errcode='22023'; end if;
    if new.settled_cents>old.settled_cents then raise exception 'Registre um novo reembolso na guia jurídica.' using errcode='22023'; end if;
  end if;
  return case when tg_op='DELETE' then old else new end;
end;
$$;
create trigger guard_legal_guide_finance before update or delete on public.finance_entries for each row execute function gsi_private.guard_legal_guide_finance();
revoke execute on function public.legal_guide_create(uuid,uuid,jsonb),public.legal_guide_refund(uuid,uuid,jsonb),public.legal_guides_read(uuid,date,text,integer),gsi_private.guard_legal_guide_finance() from public,anon,authenticated;
grant execute on function public.legal_guide_create(uuid,uuid,jsonb),public.legal_guide_refund(uuid,uuid,jsonb),public.legal_guides_read(uuid,date,text,integer) to authenticated;
