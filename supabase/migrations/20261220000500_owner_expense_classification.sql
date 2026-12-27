create or replace function gsi_private.seed_finance_options(p_org uuid) returns void
language sql set search_path = '' as $$
  insert into public.finance_options (organization_id, kind, name)
  select p_org, kind::public.finance_option_kind, name from (values
    ('income_category', 'Entradas avulsas'), ('income_category', 'Aluguéis'),
    ('income_category', 'Acordos'), ('income_category', 'Primeiro aluguel'),
    ('income_category', 'Aluguéis antecipados'), ('income_category', 'Taxas de boletos compensados'),
    ('income_category', 'Taxas administrativas'), ('income_category', 'Comissões recebidas'),
    ('income_category', 'Reembolsos recebidos'), ('income_category', 'Outras receitas'),
    ('expense_category', 'Despesas fixas Gran Sul'), ('expense_category', 'Despesas variáveis'),
    ('expense_category', 'Despesas avulsas'), ('expense_category', 'Despesa do proprietário'), ('expense_category', 'Despesas Vanilson'),
    ('expense_category', 'Taxas bancárias'), ('expense_category', 'Guias jurídicas'),
    ('expense_category', 'IPTU'), ('expense_category', 'Corretagens'),
    ('expense_category', 'Comissões'), ('expense_category', 'Repasses aos proprietários'),
    ('expense_category', 'Outras despesas'),
    ('cost_center', 'Gran Sul'), ('cost_center', 'Vanilson'),
    ('payment_method', 'Pix'), ('payment_method', 'Boleto'),
    ('payment_method', 'Transferência'), ('payment_method', 'Dinheiro'),
    ('payment_method', 'Cartão')
  ) as defaults(kind, name)
  on conflict do nothing;
$$;

insert into public.finance_options (organization_id,kind,name) select id,'expense_category','Despesa do proprietário' from public.organizations on conflict do nothing;

create or replace function public.owner_rent_add_expenses(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_data jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_items jsonb;
  v_result jsonb;
  v_entry uuid;
  v_category uuid;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = v_actor and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'array' or octet_length(p_data::text) > 18000 then
    raise exception 'Confira os dados das despesas.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_data) not between 1 and 20 or exists (
    select 1 from jsonb_array_elements(p_data) item where jsonb_typeof(item) <> 'object'
  ) then
    raise exception 'Informe de 1 a 20 despesas válidas.' using errcode = '22023';
  end if;

  -- O formulário não exige categoria. Classifica despesas vinculadas ao proprietário.
  if exists (select 1 from jsonb_array_elements(p_data) item where item->>'category_id' is null) then
    select id into v_category from public.finance_options
      where organization_id = p_org and kind = 'expense_category'
        and lower(name) = lower('Despesa do proprietário') and active;
    if v_category is null then
      insert into public.finance_options (organization_id, kind, name)
        values (p_org, 'expense_category', 'Despesa do proprietário')
        on conflict (organization_id, kind, lower(name)) do update set active = true
        returning id into v_category;
    end if;
  end if;

  -- A data técnica da previsão é a data do lançamento. Reenvios reutilizam a data originalmente registrada.
  select jsonb_agg(item || jsonb_build_object(
    'due_on', coalesce(command.payload->>'due_on', v_today::text),
    'category_id', coalesce(item->>'category_id', command.payload->>'category_id', v_category::text)
  )) into v_items
  from jsonb_array_elements(p_data) item
  left join public.finance_commands command on command.organization_id = p_org
    and command.request_id = (item->>'request_id')::uuid and command.action = 'create';

  v_result := gsi_private.owner_rent_add_expenses(p_org, p_owner, p_lease, p_month, v_items);
  for v_entry in select value::uuid from jsonb_array_elements_text(v_result) loop
    perform gsi_private.confirm_rent_expense(p_org, v_actor, v_entry, v_today);
  end loop;
  return v_result;
end;
$$;

-- O vínculo identifica o proprietário, inclusive quando um lançamento antigo usava uma categoria genérica.
-- A identificação é feita na consulta, preservando a trilha de pagamentos e os repasses concluídos.
create function public.finance_owner_expense_labels(p_org uuid)
returns table(entry_id uuid, owner_name text, category_id uuid)
language sql stable security definer set search_path='' as $$
  select x.entry_id, owner.name, category.id
  from public.owner_expenses x
  join public.registry_records owner on (owner.organization_id,owner.id)=(x.organization_id,x.owner_id)
  left join public.finance_options category on category.organization_id=x.organization_id
    and category.kind='expense_category' and lower(category.name)=lower('Despesa do proprietário')
  where x.organization_id=p_org and exists(select 1 from public.organization_members
    where organization_id=p_org and user_id=auth.uid() and active);
$$;
revoke execute on function public.finance_owner_expense_labels(uuid) from public,anon,authenticated;
grant execute on function public.finance_owner_expense_labels(uuid) to authenticated;

create or replace function public.finance_list(
  p_org uuid, p_direction public.cash_direction, p_open_only boolean, p_month date,
  p_search text, p_status text, p_category uuid, p_page integer, p_recurring uuid default null
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with owner_expenses as materialized (
    select * from public.finance_owner_expense_labels(p_org) where p_direction='outflow'
  ), labeled as (
    select e.*, case when x.entry_id is not null then 'Despesa do proprietário' else e.category_name end as display_category,
      coalesce(x.owner_name,e.counterparty) as display_counterparty, coalesce(x.category_id,e.category_id) as display_category_id
    from public.finance_entry_status e left join owner_expenses x on x.entry_id=e.id
    where e.organization_id=p_org and e.direction=p_direction
  ), filtered as materialized (
    select id, description, display_category as category_name, display_counterparty as counterparty, due_on, reference_month,
      expected_cents, settled_cents, status
    from labeled
    where (not p_open_only or (cancelled_at is null and settled_cents < expected_cents))
      and (p_month is null or (case when p_open_only then
        due_on >= p_month and due_on < p_month + interval '1 month' else reference_month = p_month end))
      and (p_status is null or (p_status = 'not_cancelled' and status <> 'cancelled') or status = p_status)
      and (p_category is null or display_category_id = p_category)
      and (p_recurring is null or recurring_id = p_recurring)
      and (coalesce(p_search, '') = '' or
        strpos(lower(concat_ws(' ', description, display_counterparty, display_category)), lower(left(p_search, 100))) > 0)
  ), totals as (
    select count(*) as count,
      coalesce(sum(expected_cents) filter (where status <> 'cancelled'), 0)::text as expected,
      coalesce(sum(settled_cents) filter (where status <> 'cancelled'), 0)::text as settled,
      coalesce(sum(expected_cents - settled_cents) filter (where status <> 'cancelled'), 0)::text as pending
    from filtered
  ), results as (
    select id, description, category_name, counterparty, due_on, reference_month, status,
      expected_cents::text as expected, settled_cents::text as settled
    from filtered order by due_on, id limit 15
    offset ((greatest(1, least(10000, p_page, ceil((select count from totals) / 15.0)::integer)) - 1) * 15)
  )
  select jsonb_build_object(
    'totals', (select to_jsonb(t) from totals t),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.due_on, r.id) from results r), '[]'::jsonb),
    'page', greatest(1, least(10000, p_page, ceil((select count from totals) / 15.0)::integer))
  );
$$;
