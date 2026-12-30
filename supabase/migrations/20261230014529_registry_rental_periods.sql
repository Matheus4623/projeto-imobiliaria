-- Aluguéis simultâneos são independentes por inquilino. O bloqueio do imóvel protege a verificação concorrente.
create or replace function public.registry_write(p_org uuid, p_kind public.registry_kind, p_id uuid, p_version integer, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_current public.registry_records%rowtype;
  v_property public.registry_records%rowtype;
  v_owner uuid := nullif(p_data->>'owner_id', '')::uuid;
  v_tenant uuid := nullif(p_data->>'tenant_id', '')::uuid;
  v_property_id uuid := nullif(p_data->>'property_id', '')::uuid;
  v_status text := p_data->>'status';
  v_start date := nullif(p_data->>'starts_on', '')::date;
  v_end date := nullif(p_data->>'ends_on', '')::date;
  v_id uuid;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org and user_id = v_actor and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_id is not null then
    select * into v_current from public.registry_records
      where organization_id = p_org and kind = p_kind and id = p_id for update;
    if not found then raise exception 'Cadastro indisponível.' using errcode = 'P0002'; end if;
    if v_current.version is distinct from p_version then raise exception 'O cadastro mudou. Atualize a página.' using errcode = 'GSI01'; end if;
  end if;

  if p_kind = 'property' then
    if not exists (select 1 from public.registry_records where organization_id = p_org and id = v_owner and kind = 'owner'
      and (status = 'active' or id = v_current.owner_id) for share) then
      raise exception 'Selecione um proprietário ativo da imobiliária.' using errcode = '22023';
    end if;
  elsif p_kind = 'lease' then
    if p_id is not null and (v_tenant is distinct from v_current.tenant_id or v_property_id is distinct from v_current.property_id) then
      raise exception 'Encerre ou cancele o contrato para registrar um novo vínculo.' using errcode = '22023';
    end if;
    select * into v_property from public.registry_records
      where organization_id = p_org and id = v_property_id and kind = 'property' for update;
    if not found or (p_id is null and v_property.status <> 'available') then
      raise exception 'Selecione um imóvel disponível para cadastro de contrato.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.registry_records where organization_id = p_org and id = v_tenant and kind = 'tenant'
      and (status = 'active' or id = v_current.tenant_id) for share) then
      raise exception 'Selecione um inquilino ativo da imobiliária.' using errcode = '22023';
    end if;
    v_owner := coalesce(v_current.owner_id, v_property.owner_id);
    if v_status = 'active' and exists (
      select 1 from public.registry_records where organization_id = p_org and property_id = v_property_id
        and tenant_id = v_tenant and status = 'active'
        and id is distinct from p_id and starts_on <= v_end and ends_on >= v_start
    ) then raise exception 'Este inquilino já tem aluguel ativo neste imóvel no período informado.' using errcode = '22023'; end if;
  end if;

  insert into public.registry_records (
    id, organization_id, kind, name, status, details, document, owner_id, tenant_id, property_id,
    starts_on, ends_on, rent_cents, fee_bps, due_day, updated_by
  ) values (
    coalesce(p_id, gen_random_uuid()), p_org, p_kind, btrim(p_data->>'name'), v_status,
    coalesce(p_data->'details', '{}'::jsonb), nullif(p_data->>'document', ''), v_owner, v_tenant, v_property_id,
    v_start, v_end, nullif(p_data->>'rent_cents', '')::bigint, nullif(p_data->>'fee_bps', '')::integer,
    nullif(p_data->>'due_day', '')::integer, v_actor
  ) on conflict (id) do update set
    name = excluded.name, status = excluded.status, details = excluded.details, document = excluded.document,
    owner_id = excluded.owner_id, starts_on = excluded.starts_on, ends_on = excluded.ends_on,
    rent_cents = excluded.rent_cents, fee_bps = excluded.fee_bps, due_day = excluded.due_day,
    updated_by = excluded.updated_by, updated_at = now(), version = registry_records.version + 1
  returning id into v_id;
  return v_id;
end;
$$;
