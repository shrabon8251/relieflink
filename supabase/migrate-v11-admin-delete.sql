-- migrate-v11-admin-delete.sql — Admin delete (bug 44): an admin can
-- delete a wrong need (with all its offers) or a single wrong offer.
-- The Admin page asks first; deletion cannot be undone.
--
-- Both RPCs are SECURITY DEFINER and check public.is_admin() first,
-- so a non-admin caller gets an exception even though the functions
-- are granted to authenticated. Deleting a need cascades to its
-- volunteer joins too (need_volunteers.need_id is ON DELETE CASCADE).
--
-- The offer delete recomputes the need's status from its remaining
-- offers with the same rule as update_offer_status: delivered only
-- when the delivered quantity covers the need, committed/in_transit
-- when the total covers it, otherwise open. A closed need stays
-- closed (its status is terminal — use Reopen to bring it back).
-- Safe to re-run (CREATE OR REPLACE). Touches no existing data.
-- Run in the SQL Editor BEFORE the push that ships the Admin UI.

-- Delete a whole need, with every offer on it.
create or replace function public.delete_need(
  p_need_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  if not public.is_admin() then
    raise exception 'Only an admin can delete a need.';
  end if;

  -- Lock the need row first so the offers delete and the need delete
  -- happen against the same snapshot.
  perform 1 from public.needs where id = p_need_id for update;

  if not found then
    raise exception 'Need not found';
  end if;

  -- Offers first, then the need (needs has no ON DELETE CASCADE for
  -- offers, so the order matters).
  delete from public.offers where need_id = p_need_id;
  delete from public.needs where id = p_need_id;
end;
$$;

grant execute on function public.delete_need(uuid) to authenticated;

-- Delete one offer, then recompute its need's status from the offers
-- that remain — deleting the only offer on a committed need puts the
-- need back to Open, never a stale status.
create or replace function public.delete_offer(
  p_offer_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_need_id uuid;
  v_need_quantity int;
  v_need_status text;
  v_delivered_qty int;
  v_total_qty int;
  v_any_in_transit boolean;
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  if not public.is_admin() then
    raise exception 'Only an admin can delete an offer.';
  end if;

  select need_id into v_need_id
    from public.offers where id = p_offer_id
    for update;

  if not found then
    raise exception 'Offer not found';
  end if;

  delete from public.offers where id = p_offer_id;

  -- Same status rule as update_offer_status. A closed need keeps its
  -- terminal status — the delete only removes the offer.
  select quantity, status into v_need_quantity, v_need_status
    from public.needs where id = v_need_id
    for update;

  if v_need_status = 'closed' then
    return;
  end if;

  select coalesce(sum(quantity) filter (where status = 'delivered'), 0),
         coalesce(sum(quantity), 0),
         bool_or(status = 'in_transit')
    into v_delivered_qty, v_total_qty, v_any_in_transit
    from public.offers where need_id = v_need_id;

  if v_delivered_qty >= v_need_quantity then
    update public.needs set status = 'delivered' where id = v_need_id;
  elsif v_total_qty >= v_need_quantity and v_any_in_transit then
    update public.needs set status = 'in_transit' where id = v_need_id;
  elsif v_total_qty >= v_need_quantity then
    update public.needs set status = 'committed' where id = v_need_id;
  else
    update public.needs set status = 'open' where id = v_need_id;
  end if;
end;
$$;

grant execute on function public.delete_offer(uuid) to authenticated;
