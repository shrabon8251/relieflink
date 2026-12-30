-- ReliefLink migration: update_offer_status — one step at a time and
-- no changes on a closed need.
--
-- N2: an offer could jump committed -> delivered, skipping in_transit.
-- The function now enforces the exact next step (committed -> in_transit
-- -> delivered) with the same messages as the UI/demo branch.
--
-- N3: the offer row was updated BEFORE the need was fetched, so an offer
-- on a closed need changed with no recompute. The need (quantity +
-- status, FOR UPDATE) is now fetched and checked BEFORE the update;
-- a closed need raises 'This need is closed' and changes nothing.
--
-- Standalone and re-runnable: create or replace function + grant only.
-- Safe to run after migrate-fixes.sql / migrate-landing-fix.sql /
-- migrate-r6.sql / migrate-register-trigger.sql /
-- migrate-confirm-delivery.sql. Run once in the Supabase SQL editor
-- (project zzrjucwmjjlyptwkfkfd). Deletes no data.
create or replace function public.update_offer_status(
  p_offer_id uuid,
  p_status text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_need_id uuid;
  v_offered_by uuid;
  v_current_status text;
  v_need_quantity int;
  v_need_status text;
  v_delivered_qty int;
  v_total_qty int;
  v_any_in_transit boolean;
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  if p_status not in ('in_transit', 'delivered') then
    raise exception 'Invalid offer status';
  end if;

  select need_id, offered_by, status into v_need_id, v_offered_by, v_current_status
    from public.offers where id = p_offer_id
    for update;

  if not found then
    raise exception 'Offer not found';
  end if;

  -- Only the NGO / donor who made the offer may move it.
  if v_offered_by <> v_caller then
    raise exception 'You can only update your own offer';
  end if;

  -- Offers only move forward, one step at a time:
  -- committed -> in_transit -> delivered.
  -- A delivered offer cannot go back to in transit — otherwise a
  -- verified delivery could be undone while verified stays true.
  if v_current_status = 'delivered' then
    raise exception 'This offer is already delivered and cannot be moved back';
  end if;

  if v_current_status = 'committed' and p_status <> 'in_transit' then
    raise exception 'Offer must go through in transit first';
  end if;

  if v_current_status = 'in_transit' and p_status <> 'delivered' then
    raise exception 'Offer is already in transit';
  end if;

  -- The need is locked and checked BEFORE the offer changes, so an
  -- offer on a closed need cannot change at all.
  select quantity, status into v_need_quantity, v_need_status
    from public.needs where id = v_need_id
    for update;

  if v_need_status = 'closed' then
    raise exception 'This need is closed';
  end if;

  update public.offers set status = p_status where id = p_offer_id;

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

grant execute on function public.update_offer_status(uuid, text) to authenticated;
