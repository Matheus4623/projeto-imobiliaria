-- A visão mensal usa os mesmos cálculos e registros da tela de cada proprietário.
create function public.owner_rent_overview(p_org uuid,p_month date,p_query text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_list jsonb:=public.owner_rent_list(p_org,p_month,p_query,p_page);
  v_rows jsonb;
begin
  if v_list is null then return null; end if;
  with selected as materialized (
    select r.data,r.position,(r.data->>'id')::uuid as owner_id
    from jsonb_array_elements(v_list->'rows') with ordinality r(data,position)
  ), summary as materialized (
    select r.*,public.owner_monthly_payout_status(p_org,r.owner_id,p_month) as payout
    from selected r
  )
  select coalesce(jsonb_agg(r.data||jsonb_build_object(
    'payment_pending',coalesce((r.payout->>'pending')::int,0),
    'payout_paid',coalesce((r.payout->>'paid_total')::numeric,0)>0,
    'payout_pending',coalesce((r.payout->>'suggested')::numeric,0)>0 or coalesce((r.payout->>'open_payout')::boolean,false),
    'payout_legacy',coalesce((r.payout->>'legacy_conflict')::boolean,false),
    'payout_date',coalesce(p.date,(r.payout->'active'->>'date')::date),
    'report_status',case
      when d.sent_at is not null and p.paid_at is not null and d.sent_at<p.paid_at then 'outdated'
      when d.sent_at is not null then 'sent'
      when d.last_status='failed' then 'failed'
      when d.last_status in ('unknown','processing') then 'unconfirmed'
      else 'not_sent' end,
    'report_date',(d.sent_at at time zone 'America/Sao_Paulo')::date
  ) order by r.position),'[]') into v_rows
  from summary r
  cross join lateral (
    select max(m.created_at) as paid_at,max(m.occurred_on) as date
    from public.owner_monthly_payouts payout
    join public.finance_entries e on (e.organization_id,e.id)=(payout.organization_id,payout.entry_id)
    join public.cash_movements m on (m.organization_id,m.finance_entry_id)=(e.organization_id,e.id)
    where payout.organization_id=p_org and payout.owner_id=r.owner_id and payout.reference_month=p_month
      and e.cancelled_at is null and e.settled_cents>0 and m.reverses_id is null
      and not exists(select 1 from public.cash_movements reversal where reversal.organization_id=p_org and reversal.reverses_id=m.id)
  ) p
  cross join lateral (
    select max(delivery.updated_at) filter(where delivery.status='accepted') as sent_at,
      (array_agg(delivery.status order by delivery.updated_at desc,delivery.id desc))[1] as last_status
    from public.owner_report_deliveries delivery
    where delivery.organization_id=p_org and delivery.owner_id=r.owner_id and delivery.reference_month=p_month
  ) d;
  return v_list||jsonb_build_object('rows',v_rows);
end;
$$;
revoke execute on function public.owner_rent_overview(uuid,date,text,integer) from public,anon,authenticated;
grant execute on function public.owner_rent_overview(uuid,date,text,integer) to authenticated;
