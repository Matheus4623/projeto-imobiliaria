create function gsi_private.owner_rent_expense_items(p_org uuid, p_month date, p_owner uuid)
returns table (
  expense_id uuid, description text, property_id uuid, property text, amount bigint, expected bigint,
  category text, due_on date, lease_id uuid, choices jsonb, choice_count bigint
) language sql stable set search_path = '' as $$
  with candidates as materialized (
    select lease_id, property_id, tenant
    from gsi_private.owner_rent_rows(p_org, p_month, p_owner) where not cancelled
  )
  select e.id, e.description, o.property_id, property.name, e.settled_cents, e.expected_cents,
    category.name, e.due_on,
    case when choices.count = 1 then choices.ids[1]
         when a.lease_id = any(choices.ids) then a.lease_id end,
    coalesce(choices.items, '[]'), choices.count
  from public.owner_expenses o
  join public.finance_entries e on (e.organization_id, e.id) = (o.organization_id, o.entry_id)
  join public.finance_options category on (category.organization_id, category.id) = (e.organization_id, e.category_id)
  join public.registry_records property on (property.organization_id, property.id) = (o.organization_id, o.property_id)
  left join lateral (
    select allocation.lease_id from public.owner_rent_expense_allocations allocation
    where (allocation.organization_id, allocation.expense_entry_id, allocation.reference_month) =
      (o.organization_id, o.entry_id, p_month)
    order by allocation.id desc limit 1
  ) a on true
  cross join lateral (
    select count(*) as count, array_agg(c.lease_id) as ids,
      jsonb_agg(jsonb_build_object('lease_id', c.lease_id, 'tenant', c.tenant, 'lease', l.name)
        order by lower(c.tenant), c.lease_id) as items
    from candidates c
    join public.registry_records l on (l.organization_id, l.id) = (o.organization_id, c.lease_id)
    where c.property_id = o.property_id
  ) choices
  where o.organization_id = p_org and o.owner_id = p_owner and e.reference_month = p_month
    and e.cancelled_at is null;
$$;

create or replace function gsi_private.owner_rent_expenses(p_org uuid, p_month date, p_owner uuid)
returns table (
  expense_id uuid, description text, property text, amount bigint,
  lease_id uuid, choices jsonb, choice_count bigint
) language sql stable set search_path = '' as $$
  select e.expense_id, e.description, e.property, e.amount, e.lease_id, e.choices, e.choice_count
  from gsi_private.owner_rent_expense_items(p_org, p_month, p_owner) e where e.amount > 0;
$$;

create function public.owner_rent_add_expenses(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_data jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_property uuid;
  v_item jsonb;
  v_key uuid;
  v_entry uuid;
  v_previous_lease uuid;
  v_result jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01'
    or jsonb_typeof(p_data) is distinct from 'array' or octet_length(p_data::text) > 18000 then
    raise exception 'Confira o mês e as despesas informadas.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_data) not between 1 and 20 or exists (
    select 1 from jsonb_array_elements(p_data) item
    where jsonb_typeof(item) <> 'object' or item->>'request_id' is null or item->>'category_id' is null
      or char_length(trim(coalesce(item->>'description', ''))) not between 1 and 200
      or item->>'expected_cents' is null or item->>'due_on' is null
  ) or (select count(distinct item->>'request_id') from jsonb_array_elements(p_data) item) <> jsonb_array_length(p_data) then
    raise exception 'Informe a descrição, o valor, o vencimento e a categoria de cada despesa.' using errcode = '22023';
  end if;

  select property.id into v_property from public.registry_records l
    join public.registry_records property on (property.organization_id, property.id) = (l.organization_id, l.property_id)
    where l.organization_id = p_org and l.id = p_lease and l.owner_id = p_owner and property.owner_id = p_owner
      and exists (
        select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner) r
        where r.lease_id = l.id and not r.cancelled
      )
    for share of l, property;
  if not found then raise exception 'Esta locação não está disponível para despesas nesta competência.' using errcode = 'P0002'; end if;

  -- Ordena as chaves para que reenvios concorrentes adquiram bloqueios na mesma ordem.
  for v_item in select item from jsonb_array_elements(p_data) item order by (item->>'request_id')::uuid loop
    v_key := (v_item->>'request_id')::uuid;
    v_entry := public.owner_expense_create(p_org, v_property, v_key, jsonb_build_object(
      'description', v_item->>'description',
      'expected_cents', v_item->>'expected_cents',
      'due_on', v_item->>'due_on',
      'reference_month', p_month,
      'category_id', v_item->>'category_id'
    ));
    perform 1 from public.finance_entries where organization_id = p_org and id = v_entry for update;

    select a.lease_id into v_previous_lease from public.owner_rent_expense_allocations a
      where (a.organization_id, a.expense_entry_id, a.reference_month) = (p_org, v_entry, p_month)
      order by a.id limit 1;
    if not found then
      insert into public.owner_rent_expense_allocations (organization_id, expense_entry_id, lease_id, reference_month, changed_by)
        values (p_org, v_entry, p_lease, p_month, auth.uid());
    elsif v_previous_lease <> p_lease then
      raise exception 'A despesa já foi registrada em outra locação.' using errcode = 'GSI02';
    end if;
    v_result := v_result || jsonb_build_array(v_entry);
  end loop;
  return v_result;
end;
$$;

revoke execute on function gsi_private.owner_rent_expense_items(uuid, date, uuid),
  public.owner_rent_add_expenses(uuid, uuid, uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.owner_rent_add_expenses(uuid, uuid, uuid, date, jsonb) to authenticated;

alter function public.owner_rent_detail(uuid, uuid, date, integer, integer) set schema gsi_private;
revoke execute on function gsi_private.owner_rent_detail(uuid, uuid, date, integer, integer) from public, anon, authenticated;

create function public.owner_rent_detail(
  p_org uuid, p_owner uuid, p_month date, p_page integer, p_expense_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_detail jsonb := gsi_private.owner_rent_detail(p_org, p_owner, p_month, p_page, p_expense_page);
  v_rows jsonb;
begin
  if v_detail is null then return null; end if;

  with items as materialized (
    select * from gsi_private.owner_rent_expense_items(p_org, p_month, p_owner)
    where lease_id is not null
  )
  select coalesce(jsonb_agg(
    r.data || jsonb_build_object(
      'iptu', coalesce(property.details->>'tax_cents', '0'),
      'iptu_paid', details.iptu_paid,
      'expense_items', details.items,
      'item_count', details.count
    ) order by r.position
  ), '[]')
  into v_rows
  from jsonb_array_elements(v_detail->'rows') with ordinality r(data, position)
  join public.registry_records property
    on property.organization_id = p_org and property.id = (r.data->>'property_id')::uuid
  cross join lateral (
    select (select count(*) from items e where e.lease_id = (r.data->>'lease_id')::uuid) as count,
      (select coalesce(sum(e.amount), 0)::text from items e
       where e.lease_id = (r.data->>'lease_id')::uuid and e.category = 'IPTU') as iptu_paid,
      coalesce(jsonb_agg(to_jsonb(selected) order by selected.due_on, selected.expense_id), '[]') as items
    from (
      select e.expense_id, e.description, e.category, e.due_on, e.expected::text, e.amount::text
      from items e where e.lease_id = (r.data->>'lease_id')::uuid
      order by e.due_on, e.expense_id limit 20
    ) selected
  ) details;

  return v_detail || jsonb_build_object('rows', v_rows, 'expense_items_enabled', true);
end;
$$;

revoke execute on function public.owner_rent_detail(uuid, uuid, date, integer, integer) from public, anon, authenticated;
grant execute on function public.owner_rent_detail(uuid, uuid, date, integer, integer) to authenticated;
