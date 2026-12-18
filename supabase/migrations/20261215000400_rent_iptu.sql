alter table public.registry_records add constraint registry_property_iptu_choice check (
  not (details ? 'has_iptu') or (kind = 'property' and case details->>'has_iptu'
    when 'true' then coalesce((details->>'tax_cents')::bigint, 0) > 0
      and coalesce(details->>'iptu_destination', '') in ('owner', 'agency')
    when 'false' then coalesce((details->>'tax_cents')::bigint, 0) = 0
    else false end)
);

create function gsi_private.property_iptu(p_details jsonb)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_details->>'has_iptu' = 'false' then 0
    else coalesce((p_details->>'tax_cents')::bigint, 0) end;
$$;

create table public.lease_iptu_charges (
  organization_id uuid not null,
  property_id uuid not null,
  lease_id uuid not null,
  reference_month date not null,
  entry_id uuid not null unique,
  destination text not null check (destination in ('owner', 'agency')),
  primary key (organization_id, property_id, reference_month),
  foreign key (organization_id, property_id) references public.registry_records(organization_id, id),
  foreign key (organization_id, lease_id) references public.registry_records(organization_id, id),
  foreign key (organization_id, entry_id, reference_month) references public.finance_entries(organization_id, id, reference_month)
);
alter table public.lease_iptu_charges enable row level security;
revoke all on public.lease_iptu_charges from public, anon, authenticated;

create table public.lease_iptu_payouts (
  organization_id uuid not null,
  source_movement_id uuid not null,
  payout_entry_id uuid not null,
  primary key (organization_id, source_movement_id),
  unique (organization_id, payout_entry_id),
  foreign key (organization_id, source_movement_id) references public.cash_movements(organization_id, id),
  foreign key (organization_id, payout_entry_id) references public.finance_entries(organization_id, id)
);
alter table public.lease_iptu_payouts enable row level security;
revoke all on public.lease_iptu_payouts from public, anon, authenticated;

create or replace function gsi_private.seed_finance_on_org_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform gsi_private.seed_finance_options(new.id);
  insert into public.finance_options (organization_id, kind, name)
  values (new.id, 'income_category', 'IPTU recebido') on conflict do nothing;
  return new;
end;
$$;

insert into public.finance_options (organization_id, kind, name)
select id, 'income_category', 'IPTU recebido' from public.organizations on conflict do nothing;

create function public.owner_rent_receive_boleto(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_key uuid, p_data jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_payload jsonb := p_data || jsonb_build_object('owner', p_owner, 'lease', p_lease, 'month', p_month);
  v_prior public.finance_commands%rowtype;
  v_lease public.registry_records%rowtype;
  v_property public.registry_records%rowtype;
  v_charge public.lease_iptu_charges%rowtype;
  v_tax_entry public.finance_entries%rowtype;
  v_tax_entry_id uuid;
  v_rent_entry_id uuid;
  v_rent_key uuid;
  v_tax_key uuid;
  v_movement_id uuid;
  v_payout_entry_id uuid;
  v_destination text;
  v_category uuid;
  v_due date;
  v_receipt jsonb;
  v_rent bigint := (p_data->>'amount_cents')::bigint;
  v_tax bigint := (p_data->>'iptu_cents')::bigint;
  v_tax_version integer := (p_data->>'iptu_version')::integer;
  v_tax_expected bigint := (p_data->>'iptu_expected')::bigint;
  v_result jsonb;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = v_actor and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text) > 4000
    or p_key is null or p_month is null or extract(day from p_month) <> 1
    or p_month not between date '2000-01-01' and date '2099-12-01'
    or v_rent is null or v_rent < 0 or v_tax is null or v_tax < 0 or (v_rent = 0 and v_tax = 0) then
    raise exception 'Informe os valores recebidos do aluguel e do IPTU.' using errcode = '22023';
  end if;

  insert into public.finance_commands (organization_id, request_id, actor_id, action, payload)
    values (p_org, p_key, v_actor, 'owner_rent_boleto', v_payload) on conflict do nothing;
  if not found then
    select * into strict v_prior from public.finance_commands where organization_id = p_org and request_id = p_key;
    if (v_prior.actor_id, v_prior.action, v_prior.payload) is distinct from (v_actor, 'owner_rent_boleto'::text, v_payload) then
      raise exception 'O identificador já foi usado em outra solicitação.' using errcode = 'GSI02';
    end if;
    return v_prior.result;
  end if;

  select * into v_lease from public.registry_records where organization_id = p_org
    and id = p_lease and owner_id = p_owner and kind = 'lease' for update;
  if not found or not exists (select 1 from gsi_private.owner_rent_rows(p_org, p_month, p_owner)
      where lease_id = p_lease and not cancelled) then
    raise exception 'Locação indisponível nesta competência.' using errcode = 'P0002';
  end if;
  if v_rent > 0 then
    v_rent_key := gen_random_uuid();
    v_rent_entry_id := public.owner_rent_receive(p_org, p_owner, p_lease, p_month, v_rent_key, p_data);
  end if;

  if v_tax > 0 then
    select * into strict v_property from public.registry_records where organization_id = p_org and id = v_lease.property_id for update;
    select * into v_charge from public.lease_iptu_charges
      where (organization_id, property_id, reference_month) = (p_org, v_property.id, p_month);
    if v_charge.entry_id is not null then
      if v_charge.lease_id <> p_lease then
        raise exception 'O IPTU deste imóvel já foi lançado em outra locação na competência.' using errcode = 'GSI01';
      end if;
      select * into strict v_tax_entry from public.finance_entries where organization_id = p_org and id = v_charge.entry_id for update;
    end if;

    if coalesce(v_tax_entry.version, 0) is distinct from v_tax_version
      or coalesce(v_tax_entry.expected_cents, gsi_private.property_iptu(v_property.details)) is distinct from v_tax_expected then
      raise exception 'O IPTU mudou. Atualize a tela antes de confirmar o recebimento.' using errcode = 'GSI01';
    end if;
    v_destination := coalesce(v_charge.destination, v_property.details->>'iptu_destination');
    if v_destination is null or v_destination not in ('owner', 'agency') then
      raise exception 'Defina no cadastro do imóvel quem paga a guia do IPTU.' using errcode = '22023';
    end if;
    v_tax_entry_id := v_tax_entry.id;
    if v_tax_entry_id is null then
      if v_tax_expected <= 0 then
        raise exception 'Este imóvel não tem IPTU configurado.' using errcode = '22023';
      end if;
      select id into v_category from public.finance_options
        where organization_id = p_org and kind = 'income_category' and name = 'IPTU recebido' and active;
      if v_category is null then
        raise exception 'Ative a categoria de entrada IPTU recebido em Configurações.' using errcode = '22023';
      end if;
      select e.due_on into v_due from public.lease_forecasts f
        join public.finance_entries e on (e.organization_id, e.id) = (f.organization_id, f.entry_id)
        where (f.organization_id, f.lease_id, f.reference_month) = (p_org, p_lease, p_month);
      v_due := coalesce(v_due, least(p_month + (v_lease.due_day - 1), (p_month + interval '1 month - 1 day')::date));
      v_tax_entry_id := (public.finance_write(p_org, gen_random_uuid(), 'create', jsonb_build_object(
        'direction', 'inflow',
        'description', 'IPTU • ' || v_lease.name,
        'expected_cents', v_tax_expected::text,
        'due_on', v_due,
        'reference_month', p_month,
        'category_id', v_category
      ))->>'id')::uuid;
      insert into public.lease_iptu_charges (organization_id, property_id, lease_id, reference_month, entry_id, destination)
      values (p_org, v_property.id, p_lease, p_month, v_tax_entry_id, v_destination);
    end if;

    v_tax_key := gen_random_uuid();
    v_receipt := jsonb_build_object(
      'id', v_tax_entry_id,
      'amount_cents', v_tax::text,
      'occurred_on', p_data->>'occurred_on',
      'bank_account_id', p_data->>'bank_account_id',
      'payment_method_id', p_data->>'payment_method_id'
    );
    perform public.finance_write(p_org, v_tax_key, 'settle', v_receipt);

    if v_destination = 'owner' then
      select id into v_category from public.finance_options
        where organization_id = p_org and kind = 'expense_category' and name = 'Repasses aos proprietários' and active;
      if v_category is null then
        raise exception 'Ative a categoria Repasses aos proprietários em Configurações.' using errcode = '22023';
      end if;
      select id into strict v_movement_id from public.cash_movements
        where organization_id = p_org and idempotency_key = v_tax_key;
      v_payout_entry_id := (public.finance_write(p_org, gen_random_uuid(), 'create', jsonb_build_object(
        'direction', 'outflow',
        'description', 'Repasse de IPTU • ' || v_lease.name,
        'expected_cents', v_tax::text,
        'due_on', p_data->>'occurred_on',
        'reference_month', p_month,
        'category_id', v_category,
        'counterparty', (select left(name, 120) from public.registry_records where organization_id = p_org and id = p_owner)
      ))->>'id')::uuid;
      insert into public.lease_iptu_payouts (organization_id, source_movement_id, payout_entry_id)
        values (p_org, v_movement_id, v_payout_entry_id);
    end if;
  end if;

  v_result := jsonb_build_object('rent_entry', v_rent_entry_id, 'iptu_entry', v_tax_entry_id,
    'rent_settlement_key', v_rent_key, 'iptu_settlement_key', v_tax_key, 'iptu_payout_entry', v_payout_entry_id);
  update public.finance_commands set result = v_result where organization_id = p_org and request_id = p_key;
  return v_result;
end;
$$;

revoke execute on function gsi_private.property_iptu(jsonb),
  public.owner_rent_receive_boleto(uuid, uuid, uuid, date, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.owner_rent_receive_boleto(uuid, uuid, uuid, date, uuid, jsonb) to authenticated;

create or replace function public.owner_rent_detail(
  p_org uuid, p_owner uuid, p_month date, p_page integer, p_expense_page integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_detail jsonb := gsi_private.owner_rent_detail(p_org, p_owner, p_month, p_page, p_expense_page);
  v_rows jsonb;
  v_iptu_received numeric;
  v_iptu_payout numeric;
begin
  if v_detail is null then return null; end if;

  with items as materialized (
    select * from gsi_private.owner_rent_expense_items(p_org, p_month, p_owner)
    where lease_id is not null
  )
  select coalesce(jsonb_agg(
    r.data || jsonb_build_object(
      'iptu', (case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.expected_cents
        when tax.entry_id is not null then 0 else gsi_private.property_iptu(property.details) end)::text,
      'iptu_received', (case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.settled_cents else 0 end)::text,
      'iptu_entry', case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.id end,
      'iptu_version', case when tax.lease_id = (r.data->>'lease_id')::uuid then tax_entry.version else 0 end,
      'iptu_cancelled', coalesce(tax.lease_id = (r.data->>'lease_id')::uuid and tax_entry.cancelled_at is not null, false),
      'iptu_other_lease', coalesce(tax.lease_id <> (r.data->>'lease_id')::uuid, false),
      'iptu_destination', coalesce(tax.destination, property.details->>'iptu_destination'),
      'iptu_paid', details.iptu_paid,
      'expense_items', details.items,
      'item_count', details.count
    ) order by r.position
  ), '[]')
  into v_rows
  from jsonb_array_elements(v_detail->'rows') with ordinality r(data, position)
  join public.registry_records property
    on property.organization_id = p_org and property.id = (r.data->>'property_id')::uuid
  left join public.lease_iptu_charges tax
    on (tax.organization_id, tax.property_id, tax.reference_month) = (p_org, property.id, p_month)
  left join public.finance_entries tax_entry on (tax_entry.organization_id, tax_entry.id) = (tax.organization_id, tax.entry_id)
  cross join lateral (
    select (select count(*) from items e where e.lease_id = (r.data->>'lease_id')::uuid) as count,
      (select coalesce(sum(e.amount), 0)::text from items e
       where e.lease_id = (r.data->>'lease_id')::uuid and e.category = 'IPTU') as iptu_paid,
      coalesce(jsonb_agg(to_jsonb(selected) order by selected.due_on, selected.expense_id), '[]') as items
    from (
      select e.expense_id, e.description, e.category, e.due_on, e.expected::text, e.amount::text
      from items e where e.lease_id = (r.data->>'lease_id')::uuid
      order by e.due_on, e.expense_id limit 20
    ) selected
  ) details;

  select coalesce(sum(e.settled_cents), 0) into v_iptu_received
  from public.lease_iptu_charges tax
  join public.finance_entries e on (e.organization_id, e.id) = (tax.organization_id, tax.entry_id)
  join public.registry_records l on (l.organization_id, l.id) = (tax.organization_id, tax.lease_id)
  where tax.organization_id = p_org and tax.reference_month = p_month and l.owner_id = p_owner;

  select coalesce(sum(e.expected_cents), 0) into v_iptu_payout
  from public.lease_iptu_charges tax
  join public.registry_records l on (l.organization_id, l.id) = (tax.organization_id, tax.lease_id)
  join public.cash_movements m on (m.organization_id, m.finance_entry_id) = (tax.organization_id, tax.entry_id)
  join public.lease_iptu_payouts payout on (payout.organization_id, payout.source_movement_id) = (m.organization_id, m.id)
  join public.finance_entries e on (e.organization_id, e.id) = (payout.organization_id, payout.payout_entry_id)
  where tax.organization_id = p_org and tax.reference_month = p_month and l.owner_id = p_owner and e.cancelled_at is null;

  return v_detail || jsonb_build_object('rows', v_rows, 'expense_items_enabled', true,
    'iptu_enabled', true, 'iptu_received', v_iptu_received::text, 'iptu_payout', v_iptu_payout::text);
end;
$$;

revoke execute on function public.owner_rent_detail(uuid, uuid, date, integer, integer) from public, anon, authenticated;
grant execute on function public.owner_rent_detail(uuid, uuid, date, integer, integer) to authenticated;

create function gsi_private.guard_lease_iptu_edit()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.expected_cents, new.category_id, new.reference_month)
      is distinct from (old.expected_cents, old.category_id, old.reference_month)
    and exists (select 1 from public.lease_iptu_charges
      where organization_id = old.organization_id and entry_id = old.id) then
    raise exception 'O valor, a categoria e a competência do IPTU do boleto devem ser preservados.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger lease_iptu_financial_terms_guard before update of expected_cents, category_id, reference_month
on public.finance_entries for each row execute function gsi_private.guard_lease_iptu_edit();
revoke execute on function gsi_private.guard_lease_iptu_edit() from public, anon, authenticated;

create function gsi_private.check_lease_iptu_payout_movements()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.reverses_id is not null and exists (
    select 1 from public.lease_iptu_payouts p
    join public.finance_entries e on (e.organization_id, e.id) = (p.organization_id, p.payout_entry_id)
    where p.organization_id = new.organization_id and p.source_movement_id = new.reverses_id and e.cancelled_at is null
  ) then
    raise exception 'Cancele o repasse de IPTU antes de estornar seu recebimento. Se houve pagamento do repasse, estorne-o primeiro.' using errcode = '22023';
  end if;
  if new.reverses_id is null and exists (
    select 1 from public.lease_iptu_payouts p
    join public.cash_movements m on (m.organization_id, m.id) = (p.organization_id, p.source_movement_id)
    where p.organization_id = new.organization_id and p.payout_entry_id = new.finance_entry_id
      and new.occurred_on < m.occurred_on
  ) then
    raise exception 'O repasse de IPTU deve ser pago na data do recebimento ou depois.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger lease_iptu_payout_movement_guard before insert on public.cash_movements
for each row execute function gsi_private.check_lease_iptu_payout_movements();
revoke execute on function gsi_private.check_lease_iptu_payout_movements() from public, anon, authenticated;
