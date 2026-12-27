-- Apenas a API administrativa pode definir raw_app_meta_data.
-- O vínculo é criado na mesma transação da conta.
create function gsi_private.provision_workspace_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  provision jsonb := new.raw_app_meta_data -> 'workspace_provision';
  org uuid := (provision ->> 'organization')::uuid;
begin
  if provision is null then return new; end if;
  -- O Auth pode gravar os metadados depois do INSERT, ainda na mesma transação.
  if tg_op = 'UPDATE' and old.raw_app_meta_data -> 'workspace_provision' is not null then
    return new;
  end if;
  perform 1 from public.organization_members
    where organization_id = org and user_id = (provision ->> 'actor')::uuid
      and active and role = 'admin' for share;
  if not found then
    raise exception 'Administrador indisponível' using errcode = '42501';
  end if;
  insert into public.organization_members (organization_id, user_id, role)
    values (org, new.id, (provision ->> 'role')::public.organization_role);
  return new;
end;
$$;
revoke all on function gsi_private.provision_workspace_user() from public, anon, authenticated;
create trigger provision_workspace_user after insert or update of raw_app_meta_data on auth.users
  for each row execute function gsi_private.provision_workspace_user();

create function public.workspace_users(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.organization_members
      where organization_id = p_org and user_id = auth.uid() and active and role = 'admin') then
    raise exception 'Acesso restrito' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.user_id, 'email', u.email, 'role', m.role
  ) order by u.email, m.user_id), '[]'::jsonb)
    from public.organization_members m join auth.users u on u.id = m.user_id
    where m.organization_id = p_org and m.active);
end;
$$;

create function public.workspace_change_role(p_org uuid, p_user uuid,
  p_previous public.organization_role, p_role public.organization_role)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.organization_members
    where organization_id = p_org and user_id = auth.uid() and active
      and role = 'admin' and user_id <> p_user for share;
  if not found then
    raise exception 'Acesso restrito' using errcode = '42501';
  end if;
  update public.organization_members set role = p_role, updated_at = now()
    where organization_id = p_org and user_id = p_user and active and role = p_previous;
  if not found then
    raise exception 'Vínculo indisponível ou alterado' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.workspace_users(uuid),
  public.workspace_change_role(uuid, uuid, public.organization_role, public.organization_role)
  from public, anon;
grant execute on function public.workspace_users(uuid),
  public.workspace_change_role(uuid, uuid, public.organization_role, public.organization_role)
  to authenticated;
