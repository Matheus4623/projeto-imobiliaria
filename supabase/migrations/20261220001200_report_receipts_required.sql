-- Guarda apenas os metadados dos anexos enviados; comprovantes não são armazenados neste histórico.
alter table public.owner_report_deliveries
  add column receipt_count integer not null default 0 check(receipt_count between 0 and 10),
  add column receipt_digest text check(receipt_digest is null or receipt_digest ~ '^[a-f0-9]{64}$');

create or replace function public.owner_report_delivery(p_org uuid,p_owner uuid,p_month date,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_row public.owner_report_deliveries;
  v_request uuid;
  v_channel text;
  v_receipt_count integer;
  v_receipt_digest text;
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
      select id,channel,destination,status,created_at,receipt_count from public.owner_report_deliveries
      where organization_id=p_org and owner_id=p_owner and reference_month=p_month
      order by created_at desc limit 30) d);
  end if;
  v_request:=(p_data->>'request_id')::uuid;
  v_channel:=p_data->>'channel';
  if p_action='claim' then
    v_receipt_count:=coalesce((p_data->>'receipt_count')::integer,0);
    v_receipt_digest:=p_data->>'receipt_digest';
    if v_receipt_count not between 1 and 10 or v_receipt_digest is null or v_receipt_digest !~ '^[a-f0-9]{64}$' then
      raise exception 'Anexe pelo menos um comprovante válido antes de enviar.' using errcode='22023';
    end if;
    insert into public.owner_report_deliveries(organization_id,owner_id,reference_month,request_id,channel,destination,created_by,receipt_count,receipt_digest)
      values(p_org,p_owner,p_month,v_request,v_channel,p_data->>'destination',auth.uid(),v_receipt_count,v_receipt_digest)
      on conflict(organization_id,owner_id,reference_month,request_id,channel) do nothing
      returning * into v_row;
    if found then return jsonb_build_object('claimed',true,'status',v_row.status); end if;
    select * into v_row from public.owner_report_deliveries where organization_id=p_org and owner_id=p_owner
      and reference_month=p_month and request_id=v_request and channel=v_channel;
    if v_row.created_by is distinct from auth.uid() or v_row.destination is distinct from p_data->>'destination'
      or v_row.receipt_count is distinct from v_receipt_count or v_row.receipt_digest is distinct from v_receipt_digest then
      raise exception 'O identificador já foi usado em outro envio.' using errcode='GSI02';
    end if;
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
