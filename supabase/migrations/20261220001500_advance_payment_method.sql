create or replace function public.lease_cash_list(
  p_org uuid, p_mode text, p_month date, p_basis text, p_status text, p_query text, p_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  return (
    with base as (
      select m.id as source_id, m.finance_entry_id as receipt_entry, p.entry_id as payout_entry,
        f.lease_id, r.name as lease_name, owner.name as owner_name, tenant.name as tenant_name, property.name as property_name,
        f.reference_month, m.occurred_on, coalesce(e.due_on, receipt.due_on) as due_on,
        m.amount_cents as received, e.expected_cents as expected, e.settled_cents as settled,
        case when p_mode = 'payout' then e.status
             when reversal.id is not null then 'reversed' else 'confirmed' end as status,
        reversal.occurred_on as reversed_on,
        case when payment.name is null or lower(payment.name) like 'não informado%' then 'Não informada' else payment.name end as payment_method
      from public.lease_forecasts f
      join public.cash_movements m on m.organization_id = f.organization_id and m.finance_entry_id = f.entry_id
        and m.direction = 'inflow' and m.reverses_id is null
      join public.finance_entries receipt on receipt.organization_id = f.organization_id and receipt.id = f.entry_id
      join public.registry_records r on r.organization_id = f.organization_id and r.id = f.lease_id
      join public.registry_records owner on owner.organization_id = r.organization_id and owner.id = r.owner_id
      join public.registry_records tenant on tenant.organization_id = r.organization_id and tenant.id = r.tenant_id
      join public.registry_records property on property.organization_id = r.organization_id and property.id = r.property_id
      left join public.finance_options payment on payment.organization_id = m.organization_id and payment.id = m.payment_method_id
      left join public.cash_movements reversal on reversal.organization_id = m.organization_id and reversal.reverses_id = m.id
      left join public.lease_payouts p on p_mode = 'payout' and p.organization_id = m.organization_id and p.source_movement_id = m.id
      left join public.finance_entry_status e on e.organization_id = p.organization_id and e.id = p.entry_id
      where f.organization_id = p_org
        and ((p_mode = 'payout' and p.entry_id is not null) or (p_mode = 'advance' and m.occurred_on < f.reference_month))
        and (p_month is null or (case when p_mode = 'advance' and p_basis = 'cash'
          then date_trunc('month', m.occurred_on::timestamp)::date else f.reference_month end) = p_month)
        and strpos(lower(concat_ws(' ', owner.name, tenant.name, property.name, r.name)), lower(left(coalesce(p_query, ''), 120))) > 0
    ), matched as (
      select * from base where p_status is null or status = p_status
    ), page as (
      select source_id, receipt_entry, payout_entry, lease_id, lease_name, owner_name, tenant_name, property_name,
        reference_month, occurred_on, due_on, received::text, expected::text, settled::text, status, reversed_on, payment_method
      from matched order by reference_month desc, occurred_on desc, source_id, payout_entry
      limit 15 offset (greatest(1, least(coalesce(p_page, 1), 100000)) - 1) * 15
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(page) order by reference_month desc, occurred_on desc, source_id, payout_entry) from page), '[]'),
      'count', (select count(*) from matched),
      'total', (select coalesce(sum(received) filter (where reversed_on is null), 0)::text from matched),
      'expected', (select coalesce(sum(expected) filter (where status <> 'cancelled'), 0)::text from matched),
      'settled', (select coalesce(sum(settled) filter (where status <> 'cancelled'), 0)::text from matched)
    )
  );
end;
$$;


