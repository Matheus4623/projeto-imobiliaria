-- Executar uma vez pelo SQL Editor após a confirmação do e-mail no Auth.
do $$
declare
  principal uuid;
  org_id uuid;
begin
  select id into strict principal from auth.users
    where lower(email) = 'gransulmkt@gmail.com'
      and email_confirmed_at is not null and deleted_at is null;

  insert into public.organizations (slug, name)
    values ('gran-sul', 'Gran Sul Imóveis')
    on conflict (slug) do nothing;
  select id into strict org_id from public.organizations where slug = 'gran-sul' for update;

  if exists (select 1 from public.organization_members
      where organization_id = org_id and role = 'admin' and active) then
    raise exception 'A organização já tem administrador. Use Configurações > Usuários.';
  end if;
  insert into public.organization_members (organization_id, user_id, role)
    values (org_id, principal, 'admin');
exception
  when no_data_found then
    raise exception 'Confira se a conta principal está criada e confirmada no Supabase.';
end;
$$;
