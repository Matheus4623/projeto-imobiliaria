create function public.owner_monthly_payout_list_filtered(p_org uuid, p_month date, p_query text, p_page integer, p_origin text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with matched as (
    select p.entry_id, p.owner_id, o.name as owner, p.reference_month, e.due_on as paid_on,
      coalesce(origins.months, array[p.reference_month]) as origin_months,
      p.subtotal_cents::text as subtotal, p.iptu_cents::text as iptu,
      e.expected_cents, e.settled_cents, e.status
    from public.owner_monthly_payouts p
    join public.registry_records o on (o.organization_id, o.id) = (p.organization_id, p.owner_id)
    join public.finance_entry_status e on (e.organization_id, e.id) = (p.organization_id, p.entry_id)
    left join lateral (
      select array_agg(distinct source.reference_month order by source.reference_month) as months
      from public.owner_monthly_payout_sources s
      join public.finance_entries source on (source.organization_id,source.id)=(s.organization_id,s.source_entry_id)
      where s.organization_id=p.organization_id and s.payout_entry_id=p.entry_id and s.kind in ('rent','iptu')
    ) origins on true
    where p.organization_id = p_org and (p_month is null or (e.due_on >= p_month and e.due_on < p_month + interval '1 month'))
      and strpos(lower(o.name), lower(left(coalesce(p_query, ''), 120))) > 0
      and (coalesce(p_origin,'todas')='todas' or (
        e.status<>'cancelled' and e.settled_cents>0 and exists (
          select 1 from unnest(coalesce(origins.months,array[p.reference_month])) origin(month)
          where (p_origin='anterior' and origin.month=(date_trunc('month',e.due_on)-interval '1 month')::date)
            or (p_origin='anteriores' and origin.month<date_trunc('month',e.due_on)::date)
        )
      ))
  ), page as (
    select entry_id, owner_id, owner, reference_month, paid_on, origin_months, subtotal, iptu,
      expected_cents::text as expected, settled_cents::text as settled, status
    from matched order by paid_on desc, reference_month desc, owner, entry_id
    limit 15 offset (greatest(1, least(coalesce(p_page,1),100000))-1)*15
  )
  select jsonb_build_object('count', (select count(*) from matched),
    'paid', (select coalesce(sum(settled_cents),0)::text from matched where status <> 'cancelled'),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by paid_on desc, reference_month desc, owner, entry_id) from page), '[]'))
  where exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid() and active);
$$;

revoke execute on function public.owner_monthly_payout_list_filtered(uuid,date,text,integer,text) from public,anon,authenticated;
grant execute on function public.owner_monthly_payout_list_filtered(uuid,date,text,integer,text) to authenticated;

create or replace function public.owner_monthly_payout_list(p_org uuid,p_month date,p_query text,p_page integer)
returns jsonb language sql stable security definer set search_path='' as $$
  select public.owner_monthly_payout_list_filtered(p_org,p_month,p_query,p_page,'todas');
$$;
