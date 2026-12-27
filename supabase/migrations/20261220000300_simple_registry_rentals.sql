-- Preserve the existing rental records and create them from either registration.
create function public.registry_write_with_rental(p_org uuid,p_kind public.registry_kind,p_id uuid,p_version integer,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_id uuid;
  v_property uuid;
  v_tenant uuid;
  v_rental jsonb:=p_data->'rental';
  v_rent text;
begin
  if p_kind not in ('tenant','property') or p_id is not null or v_rental is null then
    raise exception 'Cadastro inválido para vincular aluguel.' using errcode='22023';
  end if;
  v_id:=public.registry_write(p_org,p_kind,null,p_version,p_data-'rental');
  v_property:=case when p_kind='property' then v_id else (v_rental->>'other_id')::uuid end;
  v_tenant:=case when p_kind='tenant' then v_id else (v_rental->>'other_id')::uuid end;
  select coalesce(nullif(v_rental->>'rent_cents',''),rent_cents::text) into v_rent
    from public.registry_records where organization_id=p_org and id=v_property and kind='property';
  if v_rent is null or v_rent::bigint<=0 then
    raise exception 'Informe o valor do aluguel.' using errcode='22023';
  end if;
  perform public.registry_write(p_org,'lease',null,null,jsonb_build_object(
    'name','Locação '||gen_random_uuid()::text,'status','active','details','{}'::jsonb,
    'property_id',v_property,'tenant_id',v_tenant,'starts_on',v_rental->>'starts_on',
    'ends_on',v_rental->>'ends_on','due_day',v_rental->>'due_day','rent_cents',v_rent));
  return v_id;
end;
$$;

create function public.registry_rental_context(p_org uuid,p_kind public.registry_kind,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active) then
    raise exception 'Acesso restrito.' using errcode='42501';
  end if;
  if p_kind not in ('owner','tenant','property') then return '[]'::jsonb; end if;
  if not exists(select 1 from public.registry_records where organization_id=p_org and id=p_id and kind=p_kind) then
    return '[]'::jsonb;
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'property_id',p.id,'property',p.name,'address',concat_ws(', ',nullif(p.details->>'address',''),nullif(p.details->>'number','')),
    'owner_id',o.id,'owner',o.name,'tenant_id',t.id,'tenant',t.name,
    'lease_id',l.id,'version',l.version,'status',l.status,'starts_on',l.starts_on,'ends_on',l.ends_on,
    'rent_cents',coalesce(l.rent_cents,p.rent_cents)::text,'due_day',l.due_day
  ) order by lower(p.name),l.starts_on desc nulls last,l.id),'[]'::jsonb)
  from public.registry_records p
  left join public.registry_records l on l.organization_id=p.organization_id and l.property_id=p.id and l.kind='lease' and (p_kind <> 'owner' or l.owner_id=p_id)
  join public.registry_records o on o.organization_id=p.organization_id and o.id=coalesce(l.owner_id,p.owner_id)
  left join public.registry_records t on t.organization_id=p.organization_id and t.id=l.tenant_id
  where p.organization_id=p_org and p.kind='property' and
    ((p_kind='owner' and (p.owner_id=p_id or l.owner_id=p_id))
      or (p_kind='property' and p.id=p_id)
      or (p_kind='tenant' and l.tenant_id=p_id)));
end;
$$;
revoke execute on function public.registry_write_with_rental(uuid,public.registry_kind,uuid,integer,jsonb),
  public.registry_rental_context(uuid,public.registry_kind,uuid) from public,anon,authenticated;
grant execute on function public.registry_write_with_rental(uuid,public.registry_kind,uuid,integer,jsonb),
  public.registry_rental_context(uuid,public.registry_kind,uuid) to authenticated;
