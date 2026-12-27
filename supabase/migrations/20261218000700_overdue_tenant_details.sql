create function gsi_private.owner_overdue_rent_items(p_org uuid,p_owner uuid,p_month date)
returns table (reference_month date, lease_id uuid, tenant text, balance numeric)
language sql stable set search_path='' as $$
  with leases as materialized (
    select l.* from public.registry_records l
    where l.organization_id=p_org and l.kind='lease' and l.owner_id=p_owner
  ), eligible as materialized (
    select l.id as lease_id,p.reference_month::date as reference_month
    from leases l
    cross join lateral generate_series(
      date_trunc('month',l.starts_on::timestamp),
      least(date_trunc('month',l.ends_on::timestamp),p_month-interval '1 month',
        date_trunc('month',now() at time zone 'America/Sao_Paulo')),
      interval '1 month'
    ) p(reference_month)
    where l.status='active'
    union
    select f.lease_id,f.reference_month
    from public.lease_forecasts f join leases l on l.id=f.lease_id
    where f.organization_id=p_org and f.reference_month<p_month
  ), condo_payments as (
    select a.lease_id,a.reference_month,
      coalesce(sum(e.settled_cents),0) as received,
      max(a.expected_condo) as expected
    from public.lease_receipt_additions a
    join eligible q on (q.lease_id,q.reference_month)=(a.lease_id,a.reference_month)
    join public.finance_entries e on (e.organization_id,e.id)=(a.organization_id,a.entry_id)
    where a.organization_id=p_org and a.kind='condo' and e.cancelled_at is null
    group by a.lease_id,a.reference_month
  ), candidates as (
    select q.reference_month,l.id as lease_id,l.property_id,
      coalesce(e.due_on,least(q.reference_month+(l.due_day-1),
        (q.reference_month+interval '1 month - 1 day')::date)) as due_on,
      greatest(coalesce(e.expected_cents,l.rent_cents)-coalesce(e.settled_cents,0),0) as rent_balance,
      case when tax.entry_id is not null and (tax.lease_id<>l.id or te.cancelled_at is not null) then 0
        else greatest(coalesce(te.expected_cents,gsi_private.property_iptu(property.details))-coalesce(te.settled_cents,0),0)
      end as iptu_balance,
      greatest(coalesce(cp.expected,nullif(property.details->>'condo_cents','')::bigint,0)-coalesce(cp.received,0),0) as condo_balance,
      row_number() over(partition by l.property_id,q.reference_month order by (cp.expected is not null) desc,l.id) as condo_position
    from eligible q join leases l on l.id=q.lease_id
    join public.registry_records property on (property.organization_id,property.id)=(p_org,l.property_id)
    left join public.lease_forecasts f on (f.organization_id,f.lease_id,f.reference_month)=(p_org,l.id,q.reference_month)
    left join public.finance_entries e on (e.organization_id,e.id)=(f.organization_id,f.entry_id)
    left join public.lease_iptu_charges tax on (tax.organization_id,tax.property_id,tax.reference_month)=(p_org,l.property_id,q.reference_month)
    left join public.finance_entries te on (te.organization_id,te.id)=(tax.organization_id,tax.entry_id)
    left join condo_payments cp on (cp.lease_id,cp.reference_month)=(l.id,q.reference_month)
    where e.cancelled_at is null
      and not exists (
        select 1 from public.owner_monthly_payouts p
        join public.finance_entries pe on (pe.organization_id,pe.id)=(p.organization_id,p.entry_id)
        where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=q.reference_month
          and pe.cancelled_at is null and pe.settled_cents=pe.expected_cents
      )
  ), unpaid as (
    select c.reference_month,c.lease_id,c.rent_balance+c.iptu_balance+
      case when c.condo_position=1 then c.condo_balance else 0 end as amount
    from candidates c where c.due_on<(now() at time zone 'America/Sao_Paulo')::date
  )
  select u.reference_month,u.lease_id,t.name,u.amount
  from unpaid u
  join leases l on l.id=u.lease_id
  join public.registry_records t on (t.organization_id,t.id)=(p_org,l.tenant_id)
  where u.amount>0;
$$;
revoke execute on function gsi_private.owner_overdue_rent_items(uuid,uuid,date) from public,anon,authenticated;

create or replace function gsi_private.owner_overdue_rent_months(p_org uuid,p_owner uuid,p_month date)
returns table (reference_month date, overdue_count bigint, balance numeric)
language sql stable set search_path='' as $$
  select i.reference_month,count(*),sum(i.balance)
  from gsi_private.owner_overdue_rent_items(p_org,p_owner,p_month) i
  group by i.reference_month;
$$;

create or replace function public.owner_rent_detail(p_org uuid,p_owner uuid,p_month date,p_page integer,p_expense_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_detail jsonb:=gsi_private.owner_rent_detail_before_overdue(p_org,p_owner,p_month,p_page,p_expense_page);
  v_months jsonb;
begin
  if v_detail is null then return null; end if;
  with monthly as (
    select i.reference_month,count(*) as count,sum(i.balance) as balance,
      jsonb_agg(jsonb_build_object('lease_id',i.lease_id,'tenant',i.tenant,'balance',i.balance::text)
        order by lower(i.tenant),i.lease_id) as tenants
    from gsi_private.owner_overdue_rent_items(p_org,p_owner,p_month) i
    group by i.reference_month
  )
  select coalesce(jsonb_agg(jsonb_build_object('reference_month',reference_month,'count',count,'balance',balance::text,'tenants',tenants)
    order by reference_month desc),'[]') into v_months from monthly;
  return v_detail||jsonb_build_object('overdue_months',v_months);
end;
$$;
