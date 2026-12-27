-- O relatório usa os mesmos dados da tela e reúne todas as páginas na mesma consulta.
create function public.owner_rent_report(p_org uuid,p_owner uuid,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_detail jsonb;
  v_rows jsonb;
  v_page integer;
  v_pages integer;
  v_expenses jsonb;
  v_previous_expenses jsonb;
  v_payouts jsonb;
begin
  if not exists(select 1 from public.organization_members
    where organization_id=p_org and user_id=auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_month is null or extract(day from p_month)<>1 then return null; end if;
  v_detail:=public.owner_rent_detail(p_org,p_owner,p_month,1,1);
  if v_detail is null then return null; end if;
  v_rows:=v_detail->'rows';
  v_pages:=ceil((v_detail->>'count')::numeric/15)::int;
  for v_page in 2..v_pages loop
    v_rows:=v_rows||(public.owner_rent_detail(p_org,p_owner,p_month,v_page,1)->'rows');
  end loop;

  with assigned as materialized (
    select expense_id,lease_id from gsi_private.owner_rent_expense_items(p_org,p_month,p_owner)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',b.entry_id,'reference_month',e.reference_month,'property',property.name,
    'tenant',tenant.name,'description',b.description,'category',category.name,
    'status',b.status,'expected',b.expected_cents::text,'paid',b.settled_cents::text,
    'deducted',b.deducted_cents::text,'available',b.available_cents::text
  ) order by lower(property.name),b.due_on,b.entry_id),'[]')
  into v_expenses
  from gsi_private.owner_expense_balances b
  join public.finance_entries e on (e.organization_id,e.id)=(b.organization_id,b.entry_id)
  join public.registry_records property on (property.organization_id,property.id)=(b.organization_id,b.property_id)
  join public.finance_options category on (category.organization_id,category.id)=(e.organization_id,e.category_id)
  left join assigned a on a.expense_id=b.entry_id
  left join public.registry_records l on (l.organization_id,l.id)=(b.organization_id,a.lease_id)
  left join public.registry_records tenant on (tenant.organization_id,tenant.id)=(l.organization_id,l.tenant_id)
  where b.organization_id=p_org and b.owner_id=p_owner and e.reference_month=p_month;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',x.expense_id,'reference_month',x.reference_month,'property',property.name,
    'tenant',tenant.name,'description',x.description,'amount',x.amount::text
  ) order by x.reference_month,lower(property.name),x.expense_id),'[]')
  into v_previous_expenses
  from gsi_private.owner_payout_period_expenses(p_org,p_owner,p_month) x
  join public.registry_records l on (l.organization_id,l.id)=(p_org,x.lease_id)
  join public.registry_records tenant on (tenant.organization_id,tenant.id)=(l.organization_id,l.tenant_id)
  join public.registry_records property on (property.organization_id,property.id)=(l.organization_id,l.property_id)
  where x.reference_month<p_month;

  select coalesce(jsonb_agg(jsonb_build_object('date',e.due_on,'amount',e.expected_cents::text,
    'settled',e.settled_cents::text,'status',e.status) order by e.due_on,p.created_at,p.entry_id),'[]')
  into v_payouts
  from public.owner_monthly_payouts p
  join public.finance_entry_status e on (e.organization_id,e.id)=(p.organization_id,p.entry_id)
  where p.organization_id=p_org and p.owner_id=p_owner and p.reference_month=p_month and e.cancelled_at is null;

  return jsonb_build_object('detail',v_detail||jsonb_build_object('rows',v_rows),
    'expenses',v_expenses,'previous_expenses',v_previous_expenses,'payouts',v_payouts,
    'payout',public.owner_monthly_payout_status(p_org,p_owner,p_month));
end;
$$;
revoke execute on function public.owner_rent_report(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.owner_rent_report(uuid,uuid,date) to authenticated;
