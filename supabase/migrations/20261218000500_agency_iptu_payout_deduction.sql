-- IPTU pago pela imobiliária é deduzido do repasse, conforme a guia registrada.
create or replace function gsi_private.received_rent_rows(p_org uuid,p_owner uuid,p_month date)
returns table (
  lease_id uuid, rent_paid bigint, interest numeric, iptu_received bigint,
  condo_received numeric, condo_expected bigint, condo_destination text,
  received_subtotal numeric, collected numeric, fee numeric, other_expenses numeric, transfer numeric
) language sql stable set search_path = '' as $$
  with extras as (
    select a.lease_id,
      coalesce(sum(e.settled_cents) filter(where a.kind='interest'),0) as interest,
      coalesce(sum(e.settled_cents) filter(where a.kind='condo'),0) as condo,
      max(a.expected_condo) filter(where a.kind='condo') as condo_expected,
      max(a.destination) filter(where a.kind='condo') as condo_destination
    from public.lease_receipt_additions a join public.finance_entries e
      on (e.organization_id,e.id)=(a.organization_id,a.entry_id)
    where a.organization_id=p_org and a.reference_month=p_month and e.cancelled_at is null
    group by a.lease_id
  ), expenses as (
    select lease_id, sum(amount) as amount
    from gsi_private.owner_rent_expense_items(p_org,p_month,p_owner)
    where lease_id is not null and category <> 'IPTU' and amount > 0 group by lease_id
  ), condo_allocations as (
    select r.lease_id,r.property_id,
      row_number() over(partition by r.property_id order by (x.condo_expected is not null) desc,r.lease_id) as position
    from gsi_private.owner_rent_rows(p_org,p_month,p_owner) r
    left join extras x on x.lease_id=r.lease_id
    where not r.cancelled
  ), base as (
    select r.lease_id,r.paid,r.administration_bps,
      coalesce(x.interest,0) as interest,
      case when t.lease_id=r.lease_id then te.settled_cents else 0 end as tax,
      coalesce(t.destination,property.details->>'iptu_destination') as tax_destination,
      coalesce(x.condo,0) as condo,
      case when ca.position=1 then coalesce(x.condo_expected,nullif(property.details->>'condo_cents','')::bigint,0) else 0 end as condo_expected,
      coalesce(x.condo_destination,property.details->>'condo_destination') as condo_destination,
      coalesce(ex.amount,0) as expense
    from gsi_private.owner_rent_rows(p_org,p_month,p_owner) r
    join public.registry_records property on (property.organization_id,property.id)=(p_org,r.property_id)
    left join public.lease_iptu_charges t on (t.organization_id,t.property_id,t.reference_month)=(p_org,r.property_id,p_month)
    left join public.finance_entries te on (te.organization_id,te.id)=(t.organization_id,t.entry_id)
    left join extras x on x.lease_id=r.lease_id
    left join expenses ex on ex.lease_id=r.lease_id
    join condo_allocations ca on ca.lease_id=r.lease_id
    where not r.cancelled
  )
  select b.lease_id,b.paid,b.interest,b.tax,b.condo,b.condo_expected,b.condo_destination,
    b.paid+b.interest,b.paid+b.interest+b.tax+b.condo,
    round((b.paid+b.interest)*b.administration_bps/10000),
    b.expense,
    b.paid+b.interest-round((b.paid+b.interest)*b.administration_bps/10000)-b.expense
      +case when b.tax_destination='owner' then b.tax when b.tax_destination='agency' then -b.tax else 0 end
      +case when b.condo_destination='owner' then b.condo else 0 end
  from base b;
$$;
