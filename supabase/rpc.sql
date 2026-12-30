-- ReliefLink RPC functions.
-- Run this file in the Supabase SQL editor AFTER schema.sql and seed.sql.
--
-- Why an RPC instead of a plain insert: two NGOs committing to the same
-- need at the same moment could both pass a frontend check and over-commit
-- the need. This function runs inside one transaction, locks the need row,
-- and rejects anything above the remaining quantity. It also runs as
-- SECURITY DEFINER, so the app never needs a permissive INSERT policy on
-- offers (there is none — direct inserts are blocked by RLS).

create or replace function public.commit_offer(
  p_need_id uuid,
  p_user_id uuid,
  p_org_name text,
  p_quantity int,
  p_note text
) returns uuid
language plpgsql
security definer
as $$
declare
  v_remaining int;
  v_status text;
  v_offer_id uuid;
begin
  -- Lock the need row so concurrent commits are serialised.
  select status into v_status
    from public.needs where id = p_need_id
    for update;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_status <> 'open' then
    raise exception 'This need is no longer open';
  end if;

  select quantity
      - coalesce((select sum(quantity) from public.offers where need_id = p_need_id), 0)
    into v_remaining
    from public.needs where id = p_need_id;

  if p_quantity > v_remaining then
    raise exception 'Only % still needed for this need', v_remaining;
  end if;

  insert into public.offers (need_id, offered_by, org_name, quantity, note, status)
    values (p_need_id, p_user_id, p_org_name, p_quantity, nullif(p_note, ''), 'committed')
    returning id into v_offer_id;

  update public.needs set status = 'committed' where id = p_need_id;

  return v_offer_id;
end;
$$;

grant execute on function public.commit_offer(uuid, uuid, text, int, text) to authenticated;
