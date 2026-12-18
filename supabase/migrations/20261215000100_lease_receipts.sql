create function public.owner_rent_receive(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_key uuid, p_data jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_lease public.registry_records%rowtype;
  v_entry public.finance_entries%rowtype;
  v_entry_id uuid;
  v_category uuid;
  v_version integer := (p_data->>'version')::integer;
  v_settlement jsonb;
begin
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_org and user_id = auth.uid()
      and active and role in ('admin', 'finance') for share
  ) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01'
    or p_key is null or v_version is null or v_version < 0 then
    raise exception 'Confira a competência do recebimento.' using errcode = '22023';
  end if;

  select * into v_lease from public.registry_records
    where organization_id = p_org and id = p_lease and owner_id = p_owner and kind = 'lease'
    for update;
  if not found then raise exception 'Locação indisponível para este proprietário.' using errcode = 'P0002'; end if;

  select e.* into v_entry from public.lease_forecasts f
    join public.finance_entries e on (e.organization_id, e.id) = (f.organization_id, f.entry_id)
    where f.organization_id = p_org and f.lease_id = p_lease and f.reference_month = p_month
    for update of e;

  if v_entry.id is not null then
    v_entry_id := v_entry.id;
  end if;

  if not exists (select 1 from public.finance_commands where organization_id = p_org and request_id = p_key) then
    if coalesce(v_entry.version, 0) <> v_version then
      raise exception 'O lançamento mudou. Atualize a tela antes de confirmar o recebimento.' using errcode = 'GSI01';
    end if;
    if v_entry_id is null then
      select id into v_category from public.finance_options
        where organization_id = p_org and kind = 'income_category' and name = 'Aluguéis' and active;
      if v_category is null then
        raise exception 'Ative a categoria de entrada Aluguéis em Configurações.' using errcode = '22023';
      end if;
      v_entry_id := public.lease_forecast_create(p_org, p_lease, gen_random_uuid(), jsonb_build_object(
        'reference_month', p_month,
        'expected_cents', v_lease.rent_cents::text,
        'due_on', least(p_month + (v_lease.due_day - 1), (p_month + interval '1 month - 1 day')::date),
        'category_id', v_category
      ));
    end if;
  end if;

  v_settlement := jsonb_build_object(
    'id', v_entry_id,
    'version', v_version,
    'source', 'owner_rent',
    'amount_cents', p_data->>'amount_cents',
    'occurred_on', p_data->>'occurred_on',
    'bank_account_id', p_data->>'bank_account_id',
    'payment_method_id', p_data->>'payment_method_id'
  );
  return (public.finance_write(p_org, p_key, 'settle', v_settlement)->>'id')::uuid;
end;
$$;

revoke execute on function public.owner_rent_receive(uuid, uuid, uuid, date, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.owner_rent_receive(uuid, uuid, uuid, date, uuid, jsonb) to authenticated;
