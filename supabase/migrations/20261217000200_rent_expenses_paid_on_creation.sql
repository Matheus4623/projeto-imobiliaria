-- Uma despesa lançada na locação já foi paga pela imobiliária.
-- Preserva o fluxo de criação e atribuição existente, com baixa e auditoria na mesma transação.
alter function public.owner_rent_add_expenses(uuid, uuid, uuid, date, jsonb) set schema gsi_private;
revoke execute on function gsi_private.owner_rent_add_expenses(uuid, uuid, uuid, date, jsonb) from public, anon, authenticated;

create function gsi_private.confirm_rent_expense(p_org uuid, p_actor uuid, p_entry uuid, p_paid_on date)
returns void language plpgsql set search_path = '' as $$
declare
  v_entry public.finance_entries%rowtype;
  v_bank uuid;
  v_method uuid;
  v_key uuid := gen_random_uuid();
  v_payload jsonb;
begin
  select e.* into strict v_entry from public.finance_entries e
    join public.owner_expenses o on (o.organization_id, o.entry_id) = (e.organization_id, e.id)
    where e.organization_id = p_org and e.id = p_entry for update of e;

  -- Reenvios não recriam pagamentos, inclusive depois de um estorno intencional.
  if v_entry.cancelled_at is not null or v_entry.settled_cents <> 0 or exists (
    select 1 from public.cash_movements m where m.organization_id = p_org and m.finance_entry_id = p_entry
  ) then return; end if;

  -- O caixa exige conta e forma de pagamento; estes rótulos registram a ausência dessa informação.
  insert into public.finance_options (organization_id, kind, name) values
    (p_org, 'bank_account', 'Não informada (despesa de aluguel)'),
    (p_org, 'payment_method', 'Não informado (despesa de aluguel)')
  on conflict (organization_id, kind, lower(name)) do nothing;

  select id into strict v_bank from public.finance_options where organization_id = p_org
    and kind = 'bank_account' and lower(name) = lower('Não informada (despesa de aluguel)');
  select id into strict v_method from public.finance_options where organization_id = p_org
    and kind = 'payment_method' and lower(name) = lower('Não informado (despesa de aluguel)');
  update public.finance_options set active = true where organization_id = p_org and id in (v_bank, v_method) and not active;

  v_payload := jsonb_build_object(
    'id', p_entry, 'amount_cents', v_entry.expected_cents::text, 'occurred_on', p_paid_on,
    'bank_account_id', v_bank, 'payment_method_id', v_method
  );
  perform gsi_private.apply_finance_event(p_org, p_actor, v_key, 'settle', v_payload);
  insert into public.finance_commands (organization_id, request_id, actor_id, action, payload, result)
    values (p_org, v_key, p_actor, 'settle', v_payload, jsonb_build_object('id', p_entry));
end;
$$;

create function public.owner_rent_add_expenses(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_data jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_items jsonb;
  v_result jsonb;
  v_entry uuid;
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

  -- A data técnica da previsão é a data do lançamento. Reenvios reutilizam a data originalmente registrada.
  select jsonb_agg(item || jsonb_build_object(
    'due_on', coalesce(command.payload->>'due_on', v_today::text)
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

revoke execute on function gsi_private.confirm_rent_expense(uuid, uuid, uuid, date),
  public.owner_rent_add_expenses(uuid, uuid, uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.owner_rent_add_expenses(uuid, uuid, uuid, date, jsonb) to authenticated;

-- Os registros internos não são contas ou meios para escolher nos outros formulários.
create or replace function public.finance_options_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'active', active)
    order by kind, name, id), '[]'::jsonb)
  from public.finance_options where organization_id = p_org
    and not (kind = 'bank_account' and lower(name) = lower('Não informada (despesa de aluguel)'))
    and not (kind = 'payment_method' and lower(name) = lower('Não informado (despesa de aluguel)'));
$$;

-- Antes desta atualização o cadastro inline criava a atribuição antes da baixa.
-- As atribuições manuais exigiam pagamento; portanto, uma despesa atribuída,
-- sem nenhuma movimentação e ainda em aberto, veio do antigo fluxo inline.
-- Usa a data do cadastro original, sem tocar em pagamentos, estornos ou cancelamentos existentes.
do $$
declare
  v_expense record;
begin
  for v_expense in
    select e.organization_id, e.id, e.created_by, (e.created_at at time zone 'America/Sao_Paulo')::date as paid_on
    from public.finance_entries e
    join public.owner_expenses o on (o.organization_id, o.entry_id) = (e.organization_id, e.id)
    where e.cancelled_at is null and e.settled_cents = 0
      and exists (
        select 1 from public.owner_rent_expense_allocations a
        where (a.organization_id, a.expense_entry_id, a.reference_month) = (e.organization_id, e.id, e.reference_month)
      )
      and not exists (
        select 1 from public.cash_movements m where (m.organization_id, m.finance_entry_id) = (e.organization_id, e.id)
      )
  loop
    perform gsi_private.confirm_rent_expense(v_expense.organization_id, v_expense.created_by, v_expense.id, v_expense.paid_on);
  end loop;
end;
$$;
