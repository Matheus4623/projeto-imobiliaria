-- Expõe o vencimento individual: preserva a previsão existente ou usa o dia
-- cadastrado na locação para a competência consultada (limitado ao fim do mês).
alter function public.owner_rent_detail(uuid, uuid, date, integer, integer) rename to owner_rent_detail_without_due;
alter function public.owner_rent_detail_without_due(uuid, uuid, date, integer, integer) set schema gsi_private;
revoke execute on function gsi_private.owner_rent_detail_without_due(uuid, uuid, date, integer, integer)
  from public, anon, authenticated;

create function public.owner_rent_detail(
  p_org uuid, p_owner uuid, p_month date, p_page integer, p_expense_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_detail jsonb := gsi_private.owner_rent_detail_without_due(p_org, p_owner, p_month, p_page, p_expense_page);
  v_rows jsonb;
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
  return v_detail || jsonb_build_object('rows', v_rows);
end;
$$;
revoke execute on function public.owner_rent_detail(uuid, uuid, date, integer, integer) from public, anon, authenticated;
grant execute on function public.owner_rent_detail(uuid, uuid, date, integer, integer) to authenticated;
