-- ReliefLink migration: confirm_delivery must require the need itself to
-- be fully delivered (status = 'delivered').
--
-- Before this fix, the RPC only checked that ANY offer on the need had
-- status = 'delivered', so a poster calling the RPC directly could mark a
-- need verified = true while part of it was still only committed or
-- in_transit. The UI already gates the confirm button on
-- need.status === 'delivered'; this makes the RPC match the UI.
--
-- Standalone and re-runnable: create or replace function + grant only.
-- Safe to run after migrate-fixes.sql / migrate-landing-fix.sql /
-- migrate-r6.sql / migrate-register-trigger.sql. Run once in the Supabase
-- SQL editor (project zzrjucwmjjlyptwkfkfd). Deletes no data.
create or replace function public.confirm_delivery(
  p_need_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_posted_by uuid;
  v_status text;
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  select posted_by, status into v_posted_by, v_status
    from public.needs where id = p_need_id;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_posted_by <> v_caller then
    raise exception 'Only the community member who posted this need can confirm delivery';
  end if;

  if v_status <> 'delivered' then
    raise exception 'Need is not fully delivered yet';
  end if;

  if not exists (
    select 1 from public.offers
    where need_id = p_need_id and status = 'delivered'
  ) then
    raise exception 'Nothing delivered yet — the NGO has not marked any offer as delivered';
  end if;

  update public.needs set verified = true where id = p_need_id;
end;
$$;

grant execute on function public.confirm_delivery(uuid) to authenticated;
