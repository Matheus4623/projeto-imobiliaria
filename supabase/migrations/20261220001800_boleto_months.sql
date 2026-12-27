create table public.boleto_months (
 organization_id uuid not null references public.organizations(id), reference_month date not null,
 generated integer not null check(generated between 0 and 10000000), compensated integer not null check(compensated between 0 and 10000000),
 entry_id uuid unique, request_id uuid not null, version integer not null default 1,
 updated_at timestamptz not null default now(), updated_by uuid not null,
 primary key(organization_id,reference_month), unique(organization_id,request_id),
 check(extract(day from reference_month)=1 and reference_month between date '2000-01-01' and date '2099-12-01'),
 foreign key(organization_id,entry_id) references public.finance_entries(organization_id,id)
);
alter table public.boleto_months enable row level security;
revoke all on public.boleto_months from public,anon,authenticated;

create function public.boleto_month_read(p_org uuid,p_month date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.boleto_months%rowtype;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then raise exception 'Acesso restrito.' using errcode='42501';end if;
 select * into r from public.boleto_months where organization_id=p_org and reference_month=p_month;
 return jsonb_build_object('generated',coalesce(r.generated,0),'compensated',coalesce(r.compensated,0),'version',coalesce(r.version,0));
end; $$;

create function public.boleto_month_save(p_org uuid,p_key uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_month date:=(p_data->>'month')::date;v_generated int:=(p_data->>'generated')::int;v_compensated int:=(p_data->>'compensated')::int;v_version int:=(p_data->>'version')::int;
 v_old public.boleto_months%rowtype;v_entry public.finance_entries%rowtype;v_entry_id uuid;v_category uuid;v_bank uuid;v_method uuid;v_manual bigint;v_target bigint;v_today date:=(now() at time zone 'America/Sao_Paulo')::date;v_date date;v_movement record;v_description text:='Taxas de boletos compensados';
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501';end if;
 if p_key is null or v_month is null or extract(day from v_month)<>1 or v_month not between date '2000-01-01' and date '2099-12-01' or v_generated is null or v_generated not between 0 and 10000000 or v_compensated is null or v_compensated not between 0 and 10000000 or v_version is null or (v_month>v_today and v_compensated>0) then raise exception 'Confira as quantidades e a competência.' using errcode='22023';end if;
 perform 1 from public.organizations where id=p_org for update;
 select * into v_old from public.boleto_months where organization_id=p_org and reference_month=v_month for update;
 if v_old.request_id=p_key then
  if v_old.generated<>v_generated or v_old.compensated<>v_compensated then raise exception 'Solicitação já utilizada.' using errcode='22023';end if;
  return jsonb_build_object('generated',v_old.generated,'compensated',v_old.compensated,'version',v_old.version);
 end if;
 if coalesce(v_old.version,0)<>v_version then raise exception 'Os dados deste mês mudaram. Atualize a página.' using errcode='GSI01';end if;
 insert into public.finance_options(organization_id,kind,name) values(p_org,'income_category',v_description),(p_org,'bank_account','Não informada (entrada)'),(p_org,'payment_method','Não informado (entrada)') on conflict do nothing;
 select id into strict v_category from public.finance_options where organization_id=p_org and kind='income_category' and lower(name)=lower(v_description);
 select id into strict v_bank from public.finance_options where organization_id=p_org and kind='bank_account' and lower(name)='não informada (entrada)';
 select id into strict v_method from public.finance_options where organization_id=p_org and kind='payment_method' and lower(name)='não informado (entrada)';
 update public.finance_options set active=true where organization_id=p_org and id in(v_category,v_bank,v_method) and not active;
 select coalesce(sum(settled_cents),0) into v_manual from public.finance_entries where organization_id=p_org and direction='inflow' and reference_month=v_month and category_id=v_category and cancelled_at is null and id is distinct from v_old.entry_id;
 v_target:=v_compensated::bigint*550-v_manual;
 if v_target<0 then raise exception 'Já existem entradas de boletos neste mês acima do valor informado. Revise esses lançamentos antes de salvar.' using errcode='22023';end if;
 v_date:=least(v_today,(v_month+interval '1 month - 1 day')::date);
 v_entry_id:=v_old.entry_id;
 if v_entry_id is not null then
  select * into strict v_entry from public.finance_entries where organization_id=p_org and id=v_entry_id for update;
  if v_target<>v_entry.settled_cents then
   update public.boleto_months set entry_id=null where organization_id=p_org and reference_month=v_month;
   if v_target>v_entry.settled_cents then
    perform public.finance_write(p_org,md5('boleto-edit:'||p_key)::uuid,'edit',jsonb_build_object('id',v_entry_id,'version',v_entry.version,'description',v_description,'expected_cents',v_target::text,'due_on',v_entry.due_on,'reference_month',v_month,'category_id',v_category));
    perform public.finance_write(p_org,md5('boleto-increase:'||p_key)::uuid,'settle',jsonb_build_object('id',v_entry_id,'amount_cents',(v_target-v_entry.settled_cents)::text,'occurred_on',v_date,'bank_account_id',v_bank,'payment_method_id',v_method));
   else
    for v_movement in select m.id,m.occurred_on from public.cash_movements m where m.organization_id=p_org and m.finance_entry_id=v_entry_id and m.reverses_id is null and not exists(select 1 from public.cash_movements r where r.organization_id=p_org and r.reverses_id=m.id) loop
     perform public.finance_write(p_org,md5('boleto-reverse:'||p_key||':'||v_movement.id)::uuid,'reverse',jsonb_build_object('id',v_entry_id,'movement_id',v_movement.id,'occurred_on',v_movement.occurred_on,'reason','Correção da quantidade de boletos compensados'));
    end loop;
    perform public.finance_write(p_org,md5('boleto-cancel:'||p_key)::uuid,'cancel',jsonb_build_object('id',v_entry_id,'reason','Substituído pela quantidade de boletos corrigida'));
    v_entry_id:=null;
   end if;
  end if;
 end if;
 if v_entry_id is null and v_target>0 then
  v_entry_id:=(public.finance_receive_now(p_org,md5('boleto-receive:'||p_key)::uuid,jsonb_build_object('description',v_description,'expected_cents',v_target::text,'occurred_on',v_date,'category_id',v_category))->>'id')::uuid;
 end if;
 insert into public.boleto_months(organization_id,reference_month,generated,compensated,entry_id,request_id,updated_by) values(p_org,v_month,v_generated,v_compensated,v_entry_id,p_key,auth.uid())
 on conflict(organization_id,reference_month) do update set generated=excluded.generated,compensated=excluded.compensated,entry_id=excluded.entry_id,request_id=excluded.request_id,updated_by=excluded.updated_by,updated_at=now(),version=public.boleto_months.version+1;
 return public.boleto_month_read(p_org,v_month);
end; $$;
create function gsi_private.guard_boleto_entry() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.boleto_months where organization_id=old.organization_id and entry_id=old.id) then raise exception 'Este lançamento é controlado pela tela de Boletos.' using errcode='22023';end if;
 return case when tg_op='DELETE' then old else new end;
end; $$;
create trigger guard_boleto_entry before update or delete on public.finance_entries for each row execute function gsi_private.guard_boleto_entry();
revoke execute on function public.boleto_month_read(uuid,date),public.boleto_month_save(uuid,uuid,jsonb),gsi_private.guard_boleto_entry() from public,anon,authenticated;
grant execute on function public.boleto_month_read(uuid,date),public.boleto_month_save(uuid,uuid,jsonb) to authenticated;
