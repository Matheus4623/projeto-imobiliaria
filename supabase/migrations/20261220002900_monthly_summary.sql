-- Saldos informados no fechamento, sem criar movimentos no caixa.
create table public.summary_balances (
  organization_id uuid not null references public.organizations(id),
  reference_month date not null check(extract(day from reference_month)=1 and reference_month between date '2000-01-01' and date '2099-12-01'),
  version integer not null check(version>0),
  request_id uuid not null,
  previous_cents bigint not null check(previous_cents between -9007199254740991 and 9007199254740991),
  banks jsonb not null,
  recorded_by uuid not null references auth.users(id),
  recorded_at timestamptz not null default now(),
  primary key(organization_id,reference_month,version),
  unique(organization_id,request_id)
);
alter table public.summary_balances enable row level security;
revoke all on public.summary_balances from public,anon,authenticated;

create function gsi_private.seed_summary_banks() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.finance_options(organization_id,kind,name)
    values(new.id,'bank_account','Bradesco'),(new.id,'bank_account','Banco do Brasil'),(new.id,'bank_account','Santander')
    on conflict do nothing;
  return new;
end; $$;
revoke execute on function gsi_private.seed_summary_banks() from public,anon,authenticated;
create trigger seed_summary_banks after insert on public.organizations for each row execute function gsi_private.seed_summary_banks();
insert into public.finance_options(organization_id,kind,name)
select o.id,'bank_account',b.name from public.organizations o
cross join (values('Bradesco'),('Banco do Brasil'),('Santander')) b(name) on conflict do nothing;

create function public.summary_balances_save(p_org uuid,p_key uuid,p_data jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare
  v_month date:=(p_data->>'month')::date;
  v_previous bigint:=(p_data->>'previous')::bigint;
  v_banks jsonb:=p_data->'banks';
  v_old public.summary_balances%rowtype;
  v_version int;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_key is null or v_month is null or v_previous is null or jsonb_typeof(v_banks) is distinct from 'object' then
    raise exception 'Confira o mês e os saldos.' using errcode='22023';
  end if;
  perform 1 from public.organizations where id=p_org for update;
  select * into v_old from public.summary_balances where organization_id=p_org and request_id=p_key;
  if found then
    if (v_old.reference_month,v_old.previous_cents,v_old.banks,v_old.recorded_by) is distinct from (v_month,v_previous,v_banks,auth.uid()) then
      raise exception 'Identificador já utilizado.' using errcode='GSI02';
    end if;
    return v_old.version;
  end if;
  select coalesce(max(version),0) into v_version from public.summary_balances where organization_id=p_org and reference_month=v_month;
  if v_version is distinct from (p_data->>'version')::int then
    raise exception 'Os saldos mudaram. Atualize a página antes de salvar.' using errcode='GSI01';
  end if;
  if exists (
    select 1 from jsonb_each_text(v_banks) b
    left join public.finance_options f on f.organization_id=p_org and f.kind='bank_account' and f.id=b.key::uuid
    where f.id is null or f.name ilike 'Não informada (%' or b.value is null or b.value !~ '^-?[0-9]{1,16}$'
      or abs(b.value::numeric)>9007199254740991 or b.key<>f.id::text
  ) then raise exception 'Confira os bancos e valores.' using errcode='22023'; end if;
  if exists (
    select 1 from public.finance_options f where f.organization_id=p_org and f.kind='bank_account'
      and f.name not ilike 'Não informada (%' and (f.active or exists(
        select 1 from public.summary_balances s where s.organization_id=p_org and s.reference_month=v_month and s.version=v_version and s.banks ? f.id::text
      )) and not (v_banks ? f.id::text)
  ) then raise exception 'A lista de bancos mudou. Atualize a página.' using errcode='GSI01'; end if;
  insert into public.summary_balances(organization_id,reference_month,version,request_id,previous_cents,banks,recorded_by)
  values(p_org,v_month,v_version+1,p_key,v_previous,v_banks,auth.uid());
  return v_version+1;
end; $$;

create function public.monthly_summary(p_org uuid,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_saved public.summary_balances%rowtype;
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_month is null or extract(day from p_month)<>1 or p_month not between date '2000-01-01' and date '2099-12-01' then
    raise exception 'Competência inválida.' using errcode='22023';
  end if;
  select * into v_saved from public.summary_balances where organization_id=p_org and reference_month=p_month order by version desc limit 1;
  return (
    with cash as (
      -- O estorno reduz a linha original pela data em que foi efetivado.
      select coalesce(original.direction,m.direction) as direction,
        case when m.reverses_id is null then m.amount_cents else -m.amount_cents end as amount,
        c.name as category, m.finance_entry_id as entry_id, e.reference_month, e.due_on,
        coalesce(original.occurred_on,m.occurred_on) as paid_on
      from public.cash_movements m
      left join public.cash_movements original on original.organization_id=p_org and original.id=m.reverses_id
      left join public.finance_options c on c.organization_id=p_org and c.id=m.finance_category_id
      left join public.finance_entries e on e.organization_id=p_org and e.id=m.finance_entry_id
      where m.organization_id=p_org and m.occurred_on>=p_month and m.occurred_on<p_month+interval '1 month'
    ), classified as (
      select case
        when refund.entry_id is not null then 'guides'
        when bp.entry_id is not null then 'broker:'||bp.broker_id
        when payout.entry_id is not null or c.category='Repasses aos proprietários' then
          case when coalesce(payout.has_previous,c.reference_month<date_trunc('month',c.paid_on)::date)
            then 'previousPayout' else 'payout' end
        when c.direction='inflow' then case
          when c.category='Aluguéis antecipados' or (f.entry_id is not null and c.paid_on<f.reference_month) then 'advance'
          when c.category in ('Aluguéis','Multas e juros de aluguel','IPTU recebido','Condomínio recebido') then 'rent'
          when c.category='Acordos' then 'agreement'
          when c.category='Primeiro aluguel' then 'first'
          when c.category='Taxas de boletos compensados' then 'boleto'
          when c.category='Reembolsos recebidos' then 'miscRefund'
          else 'extra' end
        when c.category='IPTU' then 'iptu'
        when owner_cost.entry_id is not null then 'owner'
        when c.category='Despesas fixas Gran Sul' then 'fixed'
        when c.category='Despesas Vanilson' then 'vanilson'
        when c.category='Taxas bancárias' then 'fees'
        when c.category='Guias jurídicas' then 'guides'
        else 'other' end as bucket,
        case when refund.entry_id is not null or (c.direction='inflow' and c.category='Reembolsos recebidos') then -c.amount else c.amount end as amount
      from cash c
      left join public.lease_forecasts f on f.organization_id=p_org and f.entry_id=c.entry_id
      left join public.legal_guide_refunds refund on refund.organization_id=p_org and refund.entry_id=c.entry_id
      left join public.broker_payments bp on bp.organization_id=p_org and bp.entry_id=c.entry_id
      left join public.finance_payout_periods(p_org) payout on payout.entry_id=c.entry_id
      left join public.owner_expenses owner_cost on owner_cost.organization_id=p_org and owner_cost.entry_id=c.entry_id
    ), totals as (
      select bucket,sum(amount)::text as cents from classified group by bucket
    )
    select jsonb_build_object(
      'totals',coalesce((select jsonb_object_agg(bucket,cents) from totals),'{}'::jsonb),
      'brokers',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name) order by r.name,r.id)
        from public.registry_records r where r.organization_id=p_org and r.kind='partner'
        and (r.status='active' or exists(select 1 from totals where bucket='broker:'||r.id))),'[]'::jsonb),
      'banks',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'value',coalesce(v_saved.banks->>b.id::text,'0'))
        order by case b.name when 'Bradesco' then 1 when 'Banco do Brasil' then 2 when 'Santander' then 3 else 4 end,b.name)
        from public.finance_options b where b.organization_id=p_org and b.kind='bank_account' and b.name not ilike 'Não informada (%'
          and (b.active or v_saved.banks ? b.id::text)),'[]'::jsonb),
      'version',coalesce(v_saved.version,0),'previous',coalesce(v_saved.previous_cents,0)::text
    )
  );
end; $$;
revoke execute on function public.monthly_summary(uuid,date),public.summary_balances_save(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.monthly_summary(uuid,date),public.summary_balances_save(uuid,uuid,jsonb) to authenticated;
