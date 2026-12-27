create table public.owner_report_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  owner_id uuid not null,
  reference_month date not null check (extract(day from reference_month)=1),
  request_id uuid not null,
  channel text not null check (channel in ('email','whatsapp')),
  destination text not null,
  status text not null default 'processing' check (status in ('processing','accepted','failed','unknown')),
  provider_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null,
  foreign key (organization_id,owner_id) references public.registry_records(organization_id,id),
  unique (organization_id,owner_id,reference_month,request_id,channel)
);
create index owner_report_deliveries_lookup
  on public.owner_report_deliveries(organization_id,owner_id,reference_month,created_at desc);
alter table public.owner_report_deliveries enable row level security;
revoke all on public.owner_report_deliveries from public,anon,authenticated;

create function public.owner_report_delivery(p_org uuid,p_owner uuid,p_month date,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_row public.owner_report_deliveries;
  v_request uuid;
  v_channel text;
begin
  if not exists (select 1 from public.organization_members where organization_id=p_org
      and user_id=auth.uid() and active and role in ('admin','finance')) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if not exists (select 1 from public.registry_records where organization_id=p_org and id=p_owner and kind='owner') then
    raise exception 'Proprietário indisponível.' using errcode='22023';
  end if;
  if p_action='list' then
    return (select coalesce(jsonb_agg(to_jsonb(d) order by created_at desc),'[]') from (
      select id,channel,destination,status,created_at from public.owner_report_deliveries
      where organization_id=p_org and owner_id=p_owner and reference_month=p_month
      order by created_at desc limit 30) d);
  end if;
  v_request:=(p_data->>'request_id')::uuid;
  v_channel:=p_data->>'channel';
  if p_action='claim' then
    insert into public.owner_report_deliveries(organization_id,owner_id,reference_month,request_id,channel,destination,created_by)
      values(p_org,p_owner,p_month,v_request,v_channel,p_data->>'destination',auth.uid())
      on conflict(organization_id,owner_id,reference_month,request_id,channel) do nothing
      returning * into v_row;
    if found then return jsonb_build_object('claimed',true,'status',v_row.status); end if;
    select * into v_row from public.owner_report_deliveries where organization_id=p_org and owner_id=p_owner
      and reference_month=p_month and request_id=v_request and channel=v_channel;
    return jsonb_build_object('claimed',false,'status',v_row.status);
  elsif p_action='finish' then
    update public.owner_report_deliveries set status=p_data->>'status',provider_id=p_data->>'provider_id',updated_at=now()
      where organization_id=p_org and owner_id=p_owner and reference_month=p_month and request_id=v_request
      and channel=v_channel and created_by=auth.uid() and status='processing'
      returning * into v_row;
    if not found then raise exception 'Envio indisponível.' using errcode='22023'; end if;
    return jsonb_build_object('status',v_row.status);
  end if;
  raise exception 'Ação inválida.' using errcode='22023';
end;
$$;
revoke execute on function public.owner_report_delivery(uuid,uuid,date,text,jsonb) from public,anon,authenticated;
grant execute on function public.owner_report_delivery(uuid,uuid,date,text,jsonb) to authenticated;
