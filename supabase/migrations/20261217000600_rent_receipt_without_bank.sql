-- A confirmação de aluguel pode ser feita sem informar conta e forma de pagamento.
-- Registra explicitamente a ausência desses dados, sem criar uma conta bancária real.
create function gsi_private.rent_receipt_metadata(p_org uuid, p_key uuid, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_payload jsonb;
  v_bank uuid;
  v_method uuid;
begin
  if not exists (select 1 from public.organization_members where organization_id = p_org
    and user_id = auth.uid() and active and role in ('admin', 'finance') for share) then
    raise exception 'Acesso restrito.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'Confira os dados do recebimento.' using errcode = '22023';
  end if;
  select payload into v_payload from public.finance_commands where organization_id = p_org
    and request_id = p_key and actor_id = auth.uid() and action in ('settle', 'owner_rent_boleto');
  v_bank := coalesce(nullif(p_data->>'bank_account_id', ''), v_payload->>'bank_account_id')::uuid;
  v_method := coalesce(nullif(p_data->>'payment_method_id', ''), v_payload->>'payment_method_id')::uuid;

  if v_bank is null then
    insert into public.finance_options (organization_id, kind, name)
      values (p_org, 'bank_account', 'Não informada (recebimento de aluguel)')
      on conflict (organization_id, kind, lower(name)) do nothing;
    select id into strict v_bank from public.finance_options where organization_id = p_org
      and kind = 'bank_account' and lower(name) = lower('Não informada (recebimento de aluguel)');
    update public.finance_options set active = true where organization_id = p_org and id = v_bank and not active;
  end if;
  if v_method is null then
    insert into public.finance_options (organization_id, kind, name)
      values (p_org, 'payment_method', 'Não informado (recebimento de aluguel)')
      on conflict (organization_id, kind, lower(name)) do nothing;
    select id into strict v_method from public.finance_options where organization_id = p_org
      and kind = 'payment_method' and lower(name) = lower('Não informado (recebimento de aluguel)');
    update public.finance_options set active = true where organization_id = p_org and id = v_method and not active;
  end if;
  return p_data || jsonb_build_object('bank_account_id', v_bank, 'payment_method_id', v_method);
end;
$$;

alter function public.owner_rent_receive(uuid, uuid, uuid, date, uuid, jsonb) set schema gsi_private;
alter function public.owner_rent_receive_boleto(uuid, uuid, uuid, date, uuid, jsonb) set schema gsi_private;
revoke execute on function gsi_private.rent_receipt_metadata(uuid, uuid, jsonb),
  gsi_private.owner_rent_receive(uuid, uuid, uuid, date, uuid, jsonb),
  gsi_private.owner_rent_receive_boleto(uuid, uuid, uuid, date, uuid, jsonb) from public, anon, authenticated;

create function public.owner_rent_receive(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_key uuid, p_data jsonb
) returns uuid language sql security definer set search_path = '' as $$
  select gsi_private.owner_rent_receive(p_org, p_owner, p_lease, p_month, p_key,
    gsi_private.rent_receipt_metadata(p_org, p_key, p_data));
$$;

create function public.owner_rent_receive_boleto(
  p_org uuid, p_owner uuid, p_lease uuid, p_month date, p_key uuid, p_data jsonb
) returns jsonb language sql security definer set search_path = '' as $$
  select gsi_private.owner_rent_receive_boleto(p_org, p_owner, p_lease, p_month, p_key,
    gsi_private.rent_receipt_metadata(p_org, p_key, p_data));
$$;

revoke execute on function public.owner_rent_receive(uuid, uuid, uuid, date, uuid, jsonb),
  public.owner_rent_receive_boleto(uuid, uuid, uuid, date, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.owner_rent_receive(uuid, uuid, uuid, date, uuid, jsonb),
  public.owner_rent_receive_boleto(uuid, uuid, uuid, date, uuid, jsonb) to authenticated;

-- Os registros internos de informação ausente não entram nas opções dos formulários financeiros.
create or replace function public.finance_options_list(p_org uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name, 'active', active)
    order by kind, name, id), '[]'::jsonb)
  from public.finance_options where organization_id = p_org
    and not (kind = 'bank_account' and lower(name) in (
      lower('Não informada (despesa de aluguel)'), lower('Não informada (recebimento de aluguel)')
    ))
    and not (kind = 'payment_method' and lower(name) in (
      lower('Não informado (despesa de aluguel)'), lower('Não informado (recebimento de aluguel)')
    ));
$$;
