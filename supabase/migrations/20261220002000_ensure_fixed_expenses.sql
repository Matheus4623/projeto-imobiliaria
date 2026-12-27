-- Ensure recurring expenses exist when an operator opens a monthly competence.
create function public.finance_ensure_recurring_month(p_org uuid,p_month date) returns integer
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and active and role in ('admin','finance')) then raise exception 'Acesso restrito.' using errcode='42501';end if;
 return gsi_private.generate_finance_recurring(p_org,auth.uid(),p_month,case when p_month>=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date then 12 else 1 end);
end; $$;
revoke execute on function public.finance_ensure_recurring_month(uuid,date) from public,anon,authenticated;
grant execute on function public.finance_ensure_recurring_month(uuid,date) to authenticated;
