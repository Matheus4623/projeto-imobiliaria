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

  -- O formulário não exige categoria. Mantém a classificação geral de despesas no financeiro.
  if exists (select 1 from jsonb_array_elements(p_data) item where item->>'category_id' is null) then
    select id into v_category from public.finance_options
      where organization_id = p_org and kind = 'expense_category'
        and lower(name) = lower('Despesas avulsas') and active;
    if v_category is null then
      insert into public.finance_options (organization_id, kind, name)
        values (p_org, 'expense_category', 'Despesas de aluguel')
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


-- Excluir uma despesa retira-a do subtotal preservando as movimentações e a trilha de auditoria.
-- O bloqueio da despesa é compartilhado com o fluxo de repasse e estorno.
create function public.owner_rent_remove_expense(
  p_org uuid, p_owner uuid, p_month date, p_expense uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_entry public.finance_entries%rowtype;
  v_movement uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_reason text := 'Despesa excluída na tela de aluguéis';
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  select e.* into v_entry
    from public.finance_entries e
    join public.owner_expenses o on (o.organization_id, o.entry_id) = (e.organization_id, e.id)
    where e.organization_id = p_org and e.id = p_expense and o.owner_id = p_owner
      and e.reference_month = p_month
    for update of e;
  if not found then
    raise exception 'Despesa indisponível nesta competência.' using errcode = 'P0002';
  end if;
  if v_entry.cancelled_at is not null then return p_expense; end if;

  if exists (
    select 1 from public.owner_expense_deductions d
    join public.finance_entries payout on (payout.organization_id, payout.id) = (d.organization_id, d.payout_entry_id)
    where d.organization_id = p_org and d.expense_entry_id = p_expense and payout.cancelled_at is null
  ) then
    raise exception 'Esta despesa está vinculada a um repasse. Cancele o repasse antes de excluir a despesa.' using errcode = '22023';
  end if;

  for v_movement in
    select m.id from public.cash_movements m
    where m.organization_id = p_org and m.finance_entry_id = p_expense and m.reverses_id is null
      and not exists (select 1 from public.cash_movements reversal
        where reversal.organization_id = p_org and reversal.reverses_id = m.id)
    order by m.occurred_on, m.id
  loop
    perform public.finance_write(p_org, gen_random_uuid(), 'reverse', jsonb_build_object(
      'id', p_expense, 'movement_id', v_movement, 'occurred_on', v_today, 'reason', v_reason
    ));
  end loop;
  perform public.finance_write(p_org, gen_random_uuid(), 'cancel', jsonb_build_object(
    'id', p_expense, 'reason', v_reason
  ));
  return p_expense;
end;
$$;
revoke execute on function public.owner_rent_remove_expense(uuid, uuid, date, uuid) from public, anon, authenticated;
grant execute on function public.owner_rent_remove_expense(uuid, uuid, date, uuid) to authenticated;