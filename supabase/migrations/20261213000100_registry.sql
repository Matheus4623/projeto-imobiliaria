create type public.registry_kind as enum ('owner', 'tenant', 'property', 'lease', 'partner');

create table public.registry_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  kind public.registry_kind not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  status text not null,
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 12000
    and not jsonb_path_exists(details, '$.* ? (@.type() != "string")')
    and (details->>'condo_cents' is null or details->>'condo_cents' ~ '^[0-9]{1,16}$')
    and (details->>'tax_cents' is null or details->>'tax_cents' ~ '^[0-9]{1,16}$')),
  document text check (document ~ '^([0-9]{11}|[0-9]{14})$'),
  owner_id uuid,
  tenant_id uuid,
  property_id uuid,
  starts_on date,
  ends_on date,
  rent_cents bigint check (rent_cents between 0 and 9007199254740991),
  fee_bps integer check (fee_bps between 0 and 10000),
  due_day integer check (due_day between 1 and 31),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  unique (organization_id, id),
  foreign key (organization_id, owner_id) references public.registry_records(organization_id, id),
  foreign key (organization_id, tenant_id) references public.registry_records(organization_id, id),
  foreign key (organization_id, property_id) references public.registry_records(organization_id, id),
  check (
    (kind in ('owner', 'tenant', 'partner') and status in ('active', 'inactive') and owner_id is null)
    or (kind = 'property' and status in ('available', 'sold', 'inactive') and owner_id is not null)
    or (kind = 'lease' and status in ('active', 'ended', 'cancelled')
      and owner_id is not null and starts_on is not null and ends_on >= starts_on
      and ends_on is not null and rent_cents > 0 and rent_cents is not null and due_day is not null)
  ),
  check ((kind = 'lease') = (tenant_id is not null)),
  check ((kind = 'lease') = (property_id is not null))
);

create unique index registry_party_document on public.registry_records (organization_id, kind, document) where document is not null;
create unique index registry_reference on public.registry_records (organization_id, kind, lower(name)) where kind in ('property', 'lease');
create index registry_search on public.registry_records (organization_id, kind, lower(name), id);
create index registry_owners on public.registry_records (organization_id, owner_id) where owner_id is not null;
create index registry_tenants on public.registry_records (organization_id, tenant_id) where tenant_id is not null;
create index registry_properties on public.registry_records (organization_id, property_id, starts_on, ends_on) where property_id is not null;

alter table public.registry_records enable row level security;
revoke all on public.registry_records from public, anon, authenticated;

alter table public.finance_entries add unique (organization_id, id, reference_month);
create table public.lease_forecasts (
  organization_id uuid not null,
  lease_id uuid not null,
  reference_month date not null,
  entry_id uuid not null unique,
  request_id uuid not null,
  primary key (organization_id, lease_id, reference_month),
  foreign key (organization_id, lease_id) references public.registry_records(organization_id, id),
  foreign key (organization_id, entry_id, reference_month) references public.finance_entries(organization_id, id, reference_month)
);
alter table public.lease_forecasts enable row level security;
revoke all on public.lease_forecasts from public, anon, authenticated;

create function public.lease_forecast_create(p_org uuid, p_lease uuid, p_key uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_lease public.registry_records%rowtype;
  v_link public.lease_forecasts%rowtype;
  v_month date := (p_data->>'reference_month')::date;
  v_amount bigint := (p_data->>'expected_cents')::bigint;
  v_due date := (p_data->>'due_on')::date;
  v_category uuid := (p_data->>'category_id')::uuid;
  v_entry uuid;
  v_cash_data jsonb;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid()
      and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  select * into v_lease from public.registry_records where organization_id = p_org and id = p_lease and kind = 'lease' for update;
  if not found then raise exception 'Contrato indisponível.' using errcode = '22023'; end if;
  if v_month is null or extract(day from v_month) <> 1 or v_due is null
    or v_amount is null or v_amount <= 0 or v_category is null or p_key is null then
    raise exception 'Confira competência, valor, vencimento e categoria.' using errcode = '22023';
  end if;
  select * into v_link from public.lease_forecasts where organization_id = p_org and lease_id = p_lease and reference_month = v_month;
  if found then
    if v_link.request_id = p_key and exists (select 1 from public.finance_commands where organization_id = p_org and request_id = p_key
      and actor_id = auth.uid() and payload->>'expected_cents' = v_amount::text
      and payload->>'due_on' = v_due::text and payload->>'category_id' = v_category::text) then
      return v_link.entry_id;
    end if;
    raise exception 'Já existe uma previsão de aluguel para esta competência.' using errcode = '23505';
  end if;
  if exists (select 1 from public.finance_commands where organization_id = p_org and request_id = p_key) then
    raise exception 'Identificador de operação já utilizado.' using errcode = '22023';
  end if;
  if v_lease.status <> 'active' or v_lease.ends_on < v_month or v_lease.starts_on >= v_month + interval '1 month' then
    raise exception 'Selecione uma competência dentro da vigência do contrato ativo.' using errcode = '22023';
  end if;
  v_cash_data := jsonb_build_object('direction', 'inflow', 'description', 'Aluguel • ' || v_lease.name,
    'category_id', v_category, 'expected_cents', v_amount::text, 'due_on', v_due::text, 'reference_month', v_month::text,
    'lease_id', p_lease, 'counterparty', (select name from public.registry_records where organization_id = p_org and id = v_lease.tenant_id));
  v_entry := (public.finance_write(p_org, p_key, 'create', v_cash_data)->>'id')::uuid;
  insert into public.lease_forecasts (organization_id, lease_id, reference_month, entry_id, request_id)
    values (p_org, p_lease, v_month, v_entry, p_key);
  return v_entry;
end;
$$;

create function public.registry_write(p_org uuid, p_kind public.registry_kind, p_id uuid, p_version integer, p_data jsonb)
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
      select 1 from public.registry_records where organization_id = p_org and property_id = v_property_id and status = 'active'
        and id is distinct from p_id and starts_on <= v_end and ends_on >= v_start
    ) then raise exception 'Já existe contrato ativo para o imóvel no período informado.' using errcode = '22023'; end if;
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

create function public.registry_read(p_org uuid, p_kind public.registry_kind, p_id uuid, p_query text, p_status text, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.organization_role;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_record jsonb;
  v_links jsonb;
  v_query text := lower(btrim(left(coalesce(p_query, ''), 120)));
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select role into v_role from public.organization_members where organization_id = p_org and user_id = auth.uid() and active;
  if v_role is null then raise exception 'Acesso restrito.' using errcode = '42501'; end if;
  if p_id is not null then
    select (to_jsonb(r) - array['document', 'details', 'updated_by', 'organization_id', 'rent_cents'])
      || jsonb_build_object('rent_cents', r.rent_cents::text, 'occupied', r.kind = 'property' and exists (
        select 1 from public.registry_records c where c.organization_id = p_org and c.property_id = r.id
          and c.status = 'active' and v_today between c.starts_on and c.ends_on))
      || case when v_role in ('admin', 'finance') then jsonb_build_object('document', r.document, 'details', r.details)
        else jsonb_build_object('details', case when r.kind = 'property' then coalesce(
          (select jsonb_object_agg(key, value) from jsonb_each(r.details)
           where key in ('property_type', 'postal_code', 'address', 'number', 'complement', 'neighborhood', 'city', 'state', 'condo_cents', 'tax_cents')),
          '{}'::jsonb) else '{}'::jsonb end) end
      into v_record from public.registry_records r where r.organization_id = p_org and r.id = p_id and r.kind = p_kind;
    if v_record is null then return null; end if;
    select coalesce(jsonb_agg(to_jsonb(related) order by related.name), '[]'::jsonb) into v_links
      from (select id, kind, name, status, starts_on, ends_on from public.registry_records
        where organization_id = p_org and (p_id in (owner_id, tenant_id, property_id)
          or id in ((v_record->>'owner_id')::uuid, (v_record->>'tenant_id')::uuid, (v_record->>'property_id')::uuid))
        order by lower(name), id limit 100) related;
    return v_record || jsonb_build_object('related', v_links, 'forecasts', (
      select coalesce(jsonb_agg(to_jsonb(forecast) order by forecast.reference_month desc), '[]'::jsonb)
      from (select f.entry_id, f.reference_month, e.due_on, e.expected_cents::text, e.settled_cents::text,
        e.cancelled_at is not null as cancelled from public.lease_forecasts f
        join public.finance_entries e on e.organization_id = f.organization_id and e.id = f.entry_id
        where f.organization_id = p_org and f.lease_id = p_id order by f.reference_month desc limit 24) forecast));
  end if;
  return (
    with filtered as (
      select r.id, r.kind, r.name, r.starts_on, r.ends_on,
        case when r.kind = 'property' and r.status = 'available' and exists (
          select 1 from public.registry_records c where c.organization_id = p_org and c.property_id = r.id
            and c.status = 'active' and v_today between c.starts_on and c.ends_on
        ) then 'rented' else r.status end as status
      from public.registry_records r
      where r.organization_id = p_org and r.kind = p_kind and (
        strpos(lower(r.name), v_query) > 0 or
        (v_role in ('admin', 'finance') and v_query ~ '^[0-9. /-]+$'
          and regexp_replace(v_query, '[^0-9]', '', 'g') <> ''
          and strpos(r.document, regexp_replace(v_query, '[^0-9]', '', 'g')) > 0))
    ), matched as (select * from filtered where p_status is null or status = p_status
      or (p_kind = 'lease' and p_status = 'expiring' and status = 'active' and ends_on between v_today and v_today + 30)),
    page as (select * from matched order by lower(name), id limit 20 offset v_offset)
    select jsonb_build_object('rows', coalesce((select jsonb_agg(to_jsonb(page) order by lower(name), id) from page), '[]'),
      'count', (select count(*) from matched))
  );
end;
$$;

create function public.registry_options(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org and user_id = auth.uid()
      and active and role in ('admin', 'finance')) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'status', status)
    order by lower(name), id), '[]'::jsonb) from public.registry_records
    where organization_id = p_org and ((kind in ('owner', 'tenant') and status = 'active') or (kind = 'property' and status = 'available')));
end;
$$;

create function public.lease_forecast_origin(p_org uuid, p_entry uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'name', r.name) from public.lease_forecasts f
  join public.registry_records r on r.organization_id = f.organization_id and r.id = f.lease_id
  where f.organization_id = p_org and f.entry_id = p_entry and exists (
    select 1 from public.organization_members m where m.organization_id = p_org and m.user_id = auth.uid() and m.active
  );
$$;

revoke execute on function public.registry_write(uuid, public.registry_kind, uuid, integer, jsonb),
  public.registry_read(uuid, public.registry_kind, uuid, text, text, integer), public.registry_options(uuid),
  public.lease_forecast_create(uuid, uuid, uuid, jsonb), public.lease_forecast_origin(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.registry_write(uuid, public.registry_kind, uuid, integer, jsonb),
  public.registry_read(uuid, public.registry_kind, uuid, text, text, integer), public.registry_options(uuid),
  public.lease_forecast_create(uuid, uuid, uuid, jsonb), public.lease_forecast_origin(uuid, uuid)
  to authenticated;
