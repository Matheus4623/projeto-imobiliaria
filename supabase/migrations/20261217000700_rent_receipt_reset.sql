-- Retorna a locação à situação pendente estornando os pagamentos ativos da competência.
-- Previsões de repasse ainda não pagas são canceladas na mesma operação.
create function public.owner_rent_reset_receipt(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_version integer, p_iptu_version integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_rent public.finance_entries%rowtype;
  v_iptu public.finance_entries%rowtype;
  v_payout record;
  v_movement uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_reason text := 'Recebimento retornado a pendente na tela de aluguéis';
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1 or p_version is null or p_iptu_version is null then
    raise exception 'Confira a competência do aluguel.' using errcode = '22023';
  end if;

  perform 1 from public.registry_records l
    where l.organization_id = p_org and l.id = p_lease and l.owner_id = p_owner and l.kind = 'lease'
    for update;
  if not found then raise exception 'Locação indisponível para este proprietário.' using errcode = 'P0002'; end if;

  select e.* into v_rent from public.lease_forecasts f
    join public.finance_entries e on (e.organization_id, e.id) = (f.organization_id, f.entry_id)
    where f.organization_id = p_org and f.lease_id = p_lease and f.reference_month = p_month
    for update of e;
  select e.* into v_iptu from public.lease_iptu_charges c
    join public.finance_entries e on (e.organization_id, e.id) = (c.organization_id, c.entry_id)
    where c.organization_id = p_org and c.lease_id = p_lease and c.reference_month = p_month
    for update of e;

  if coalesce(v_rent.settled_cents, 0) = 0 and coalesce(v_iptu.settled_cents, 0) = 0 then
    return p_lease;
  end if;
  if coalesce(v_rent.version, 0) <> p_version or coalesce(v_iptu.version, 0) <> p_iptu_version then
    raise exception 'Os recebimentos mudaram. Atualize a tela antes de estornar.' using errcode = 'GSI01';
  end if;

  -- A baixa de repasse pode ocorrer em paralelo; bloqueia todas as previsões antes de cancelar.
  for v_payout in
    select e.id, e.settled_cents
    from public.finance_entries e
    where e.organization_id = p_org and e.cancelled_at is null and (
      exists (
        select 1 from public.lease_payouts p
        join public.cash_movements m on (m.organization_id, m.id) = (p.organization_id, p.source_movement_id)
        where (p.organization_id, p.entry_id) = (e.organization_id, e.id)
          and m.finance_entry_id in (v_rent.id, v_iptu.id)
      ) or exists (
        select 1 from public.lease_iptu_payouts p
        join public.cash_movements m on (m.organization_id, m.id) = (p.organization_id, p.source_movement_id)
        where (p.organization_id, p.payout_entry_id) = (e.organization_id, e.id)
          and m.finance_entry_id in (v_rent.id, v_iptu.id)
      )
    ) order by e.id for update of e
  loop
    if v_payout.settled_cents > 0 then
      raise exception 'Existe um repasse já pago. Estorne o repasse antes de retornar o aluguel a pendente.' using errcode = '22023';
    end if;
    perform public.finance_write(p_org, gen_random_uuid(), 'cancel', jsonb_build_object(
      'id', v_payout.id, 'reason', v_reason
    ));
  end loop;

  for v_movement in
    select m.id from public.cash_movements m
    where m.organization_id = p_org and m.finance_entry_id in (v_rent.id, v_iptu.id)
      and m.direction = 'inflow' and m.reverses_id is null
      and not exists (
        select 1 from public.cash_movements r where r.organization_id = p_org and r.reverses_id = m.id
      )
    order by m.occurred_on, m.id
  loop
    perform public.finance_write(p_org, gen_random_uuid(), 'reverse', jsonb_build_object(
      'id', (select finance_entry_id from public.cash_movements where organization_id = p_org and id = v_movement),
      'movement_id', v_movement, 'occurred_on', v_today, 'reason', v_reason
    ));
  end loop;
  return p_lease;
end;
$$;
revoke execute on function public.owner_rent_reset_receipt(uuid, uuid, uuid, date, integer, integer) from public, anon, authenticated;
grant execute on function public.owner_rent_reset_receipt(uuid, uuid, uuid, date, integer, integer) to authenticated;
