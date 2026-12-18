-- Consulta mensal de todas as despesas pelo mesmo proprietário da tela de aluguéis.
-- Inclui registros históricos sem locação e cancelamentos, além das despesas exibidas nas linhas.
create function public.owner_rent_expense_list(
  p_org uuid, p_owner uuid, p_month date, p_property uuid, p_query text, p_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  return (
    with matched as (
      select b.*, property.name as property, owner.name as owner, category.name as category
      from gsi_private.owner_expense_balances b
      join public.finance_entries e on (e.organization_id, e.id) = (b.organization_id, b.entry_id)
      join public.finance_options category on (category.organization_id, category.id) = (e.organization_id, e.category_id)
      join public.registry_records property on (property.organization_id, property.id) = (b.organization_id, b.property_id)
      join public.registry_records owner on (owner.organization_id, owner.id) = (b.organization_id, b.owner_id)
      where b.organization_id = p_org and b.owner_id = p_owner and e.reference_month = p_month
        and (p_property is null or b.property_id = p_property)
        and strpos(lower(concat_ws(' ', b.description, property.name, category.name)), lower(left(coalesce(p_query, ''), 120))) > 0
    ), page as (
      select entry_id, property, owner, description, category, status, due_on, expected_cents::text,
        settled_cents::text, deducted_cents::text, available_cents::text
      from matched order by due_on desc, entry_id limit 15 offset (greatest(1, least(coalesce(p_page, 1), 100000)) - 1) * 15
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(page) order by due_on desc, entry_id) from page), '[]'),
      'count', (select count(*) from matched),
      'paid', (select coalesce(sum(settled_cents), 0)::text from matched),
      'deducted', (select coalesce(sum(deducted_cents), 0)::text from matched),
      'remaining', (select coalesce(sum(available_cents), 0)::text from matched)
    )
  );
end;
$$;
revoke execute on function public.owner_rent_expense_list(uuid, uuid, date, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.owner_rent_expense_list(uuid, uuid, date, uuid, text, integer) to authenticated;
