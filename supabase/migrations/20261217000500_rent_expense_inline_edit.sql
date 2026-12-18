-- Edição restrita à descrição e ao valor, preservando a competência e os vínculos financeiros.
create function public.owner_rent_edit_expense(
  p_org uuid, p_owner uuid, p_month date, p_expense uuid, p_data jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_entry public.finance_entries%rowtype;
  v_movement public.cash_movements%rowtype;
  v_description text := trim(p_data->>'description');
  v_amount bigint := (p_data->>'expected_cents')::bigint;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_reason text := 'Correção de valor da despesa na tela de aluguéis';
  v_difference bigint;
  v_repay bigint := 0;
  v_bank uuid;
  v_method uuid;
  v_version integer;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or coalesce(char_length(v_description), 0) not between 1 and 200
    or v_amount is null or v_amount not between 1 and 9007199254740991 then
    raise exception 'Informe uma descrição e um valor válidos.' using errcode = '22023';
  end if;

  select e.* into v_entry from public.finance_entries e
    join public.owner_expenses o on (o.organization_id, o.entry_id) = (e.organization_id, e.id)
    where e.organization_id = p_org and e.id = p_expense and o.owner_id = p_owner
      and e.reference_month = p_month and e.cancelled_at is null for update of e;
  if not found then raise exception 'Despesa indisponível nesta competência.' using errcode = 'P0002'; end if;
  if (v_entry.description, v_entry.expected_cents) = (v_description, v_amount) then return p_expense; end if;
  if (v_entry.description, v_entry.expected_cents, v_entry.settled_cents) is distinct from
    (p_data->>'previous_description', (p_data->>'previous_expected')::bigint, (p_data->>'previous_paid')::bigint) then
    raise exception 'Esta despesa mudou. Atualize a tela antes de editar.' using errcode = 'GSI01';
  end if;

  if v_amount <> v_entry.expected_cents then
    if exists (
      select 1 from public.owner_expense_deductions d
      join public.finance_entries payout on (payout.organization_id, payout.id) = (d.organization_id, d.payout_entry_id)
      where d.organization_id = p_org and d.expense_entry_id = p_expense and payout.cancelled_at is null
    ) then
      raise exception 'Esta despesa está vinculada a um repasse. Cancele o repasse antes de alterar o valor.' using errcode = '22023';
    end if;
    if v_entry.settled_cents = v_entry.expected_cents then
      -- Despesas integralmente pagas continuam quitadas após a correção de valor.
      -- Para reduções, estorna apenas as baixas necessárias, da mais recente para a mais antiga.
      v_difference := v_entry.expected_cents - v_amount;
      if v_difference > 0 then
        for v_movement in
          select m.* from public.cash_movements m
          where m.organization_id = p_org and m.finance_entry_id = p_expense and m.reverses_id is null
            and not exists (select 1 from public.cash_movements r
              where r.organization_id = p_org and r.reverses_id = m.id)
          order by m.occurred_on desc, m.created_at desc, m.id
        loop
          perform public.finance_write(p_org, gen_random_uuid(), 'reverse', jsonb_build_object(
            'id', p_expense, 'movement_id', v_movement.id, 'occurred_on', v_today, 'reason', v_reason
          ));
          if v_movement.amount_cents >= v_difference then
            v_repay := v_movement.amount_cents - v_difference;
            v_bank := v_movement.bank_account_id;
            v_method := v_movement.payment_method_id;
            v_difference := 0;
            exit;
          end if;
          v_difference := v_difference - v_movement.amount_cents;
        end loop;
        if v_difference <> 0 then raise exception 'Não foi possível localizar os pagamentos desta despesa.' using errcode = '22023'; end if;
      else
        select m.bank_account_id, m.payment_method_id into v_bank, v_method from public.cash_movements m
          where m.organization_id = p_org and m.finance_entry_id = p_expense and m.reverses_id is null
            and not exists (select 1 from public.cash_movements r
              where r.organization_id = p_org and r.reverses_id = m.id)
          order by m.occurred_on desc, m.created_at desc, m.id limit 1;
        v_repay := -v_difference;
      end if;
    elsif v_amount < v_entry.settled_cents then
      raise exception 'O valor não pode ser menor que o pagamento parcial já registrado.' using errcode = '22023';
    end if;
  end if;

  select version into strict v_version from public.finance_entries where organization_id = p_org and id = p_expense;
  perform public.finance_write(p_org, gen_random_uuid(), 'edit', jsonb_build_object(
    'id', p_expense, 'version', v_version, 'description', v_description, 'expected_cents', v_amount::text,
    'due_on', v_entry.due_on, 'reference_month', v_entry.reference_month, 'category_id', v_entry.category_id,
    'cost_center_id', v_entry.cost_center_id, 'counterparty', v_entry.counterparty, 'notes', v_entry.notes
  ));
  if v_repay > 0 then
    perform public.finance_write(p_org, gen_random_uuid(), 'settle', jsonb_build_object(
      'id', p_expense, 'amount_cents', v_repay::text, 'occurred_on', v_today,
      'bank_account_id', v_bank, 'payment_method_id', v_method
    ));
  end if;
  return p_expense;
end;
$$;
revoke execute on function public.owner_rent_edit_expense(uuid, uuid, date, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.owner_rent_edit_expense(uuid, uuid, date, uuid, jsonb) to authenticated;
