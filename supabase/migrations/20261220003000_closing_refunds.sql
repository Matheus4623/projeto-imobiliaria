create or replace function public.monthly_summary(p_org uuid,p_month date)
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
          when c.category in ('Aluguéis','Multas e juros de aluguel','Condomínio recebido') then 'rent'
          when c.category='IPTU recebido' then 'iptu'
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
        case when refund.entry_id is not null or (c.direction='inflow' and c.category in ('Reembolsos recebidos','IPTU recebido')) then -c.amount else c.amount end as amount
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
