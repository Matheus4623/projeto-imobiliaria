-- O subtotal considera o IPTU que a imobiliária assumirá na competência.
-- Um único desconto por imóvel e mês, mesmo quando há troca de inquilino.
create or replace function gsi_private.owner_rent_statement(p_org uuid, p_month date, p_owner uuid)
returns table (
  lease_id uuid, property_id uuid, tenant text, property text, address text, rent bigint, paid bigint,
  administration_bps integer, administration bigint, expenses numeric, subtotal numeric,
  entry_id uuid, version integer, cancelled boolean
) language sql stable set search_path = '' as $$
  with expenses as (
    select e.lease_id, sum(e.amount) as amount,
      coalesce(sum(e.amount) filter (where e.category = 'IPTU'), 0) as iptu_paid
    from gsi_private.owner_rent_expense_items(p_org, p_month, p_owner) e
    where e.lease_id is not null and e.amount > 0 group by e.lease_id
  ), rows as (
    select r.*, coalesce(e.amount, 0) as expense_amount,
      sum(coalesce(e.iptu_paid, 0)) over (partition by r.property_id) as property_iptu_paid,
      row_number() over (partition by r.property_id
        order by r.cancelled, l.starts_on, r.lease_id) as property_position
    from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r
    join public.registry_records l on (l.organization_id, l.id) = (p_org, r.lease_id)
    left join expenses e on e.lease_id = r.lease_id
  )
  select r.lease_id, r.property_id, r.tenant, r.property, r.address, r.rent, r.paid,
    r.administration_bps, fee.amount, r.expense_amount,
    r.rent - fee.amount - r.expense_amount - deduction.amount,
    r.entry_id, r.version, r.cancelled
  from rows r
  join public.registry_records property on (property.organization_id, property.id) = (p_org, r.property_id)
  left join public.lease_iptu_charges tax
    on (tax.organization_id, tax.property_id, tax.reference_month) = (p_org, r.property_id, p_month)
  left join public.finance_entries tax_entry on (tax_entry.organization_id, tax_entry.id) = (tax.organization_id, tax.entry_id)
  cross join lateral (select round(r.rent::numeric * r.administration_bps / 10000)::bigint as amount) fee
  cross join lateral (
    select case when not r.cancelled and tax_entry.cancelled_at is null
      and coalesce(tax.destination, property.details->>'iptu_destination') = 'agency'
      and (case when tax.entry_id is not null then tax.lease_id = r.lease_id else r.property_position = 1 end)
      then greatest(0, coalesce(tax_entry.expected_cents, gsi_private.property_iptu(property.details)) - r.property_iptu_paid)
      else 0 end as amount
  ) deduction;
$$;
