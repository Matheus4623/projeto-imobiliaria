-- Agrega as colunas financeiras da competência sem depender da página de inquilinos.
create or replace function public.owner_rent_detail(
  p_org uuid, p_owner uuid, p_month date, p_page integer, p_expense_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_detail jsonb := gsi_private.owner_rent_detail_without_due(p_org, p_owner, p_month, p_page, p_expense_page);
  v_rows jsonb;
  v_iptu numeric;
  v_other_expenses numeric;
begin
  if v_detail is null then return null; end if;

  select coalesce(jsonb_agg(r.data || jsonb_build_object(
    'due_on', coalesce(e.due_on,
      least(p_month + (l.due_day - 1), (p_month + interval '1 month - 1 day')::date))
  ) order by r.position), '[]')
  into v_rows
  from jsonb_array_elements(v_detail->'rows') with ordinality r(data, position)
  join public.registry_records l on l.organization_id = p_org and l.id = (r.data->>'lease_id')::uuid
  left join public.finance_entries e on e.organization_id = p_org and e.id = (r.data->>'entry_id')::uuid;

  select coalesce(sum(case
    when tax.lease_id = r.lease_id then tax_entry.expected_cents
    when tax.entry_id is not null then 0
    else gsi_private.property_iptu(property.details)
  end), 0)
  into v_iptu
  from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r
  join public.registry_records property on (property.organization_id, property.id) = (p_org, r.property_id)
  left join public.lease_iptu_charges tax
    on (tax.organization_id, tax.property_id, tax.reference_month) = (p_org, r.property_id, p_month)
  left join public.finance_entries tax_entry
    on (tax_entry.organization_id, tax_entry.id) = (tax.organization_id, tax.entry_id)
  where not r.cancelled;

  select coalesce(sum(e.amount), 0)
  into v_other_expenses
  from gsi_private.owner_rent_expense_items(p_org, p_month, p_owner) e
  where e.lease_id is not null and e.amount > 0 and e.category <> 'IPTU';

  return v_detail || jsonb_build_object(
    'rows', v_rows, 'iptu_total', v_iptu::text, 'other_expenses', v_other_expenses::text
  );
end;
$$;
