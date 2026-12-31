-- migrate-v12-dispute-reopen.sql — A disputed delivery reopens its need.
-- Run ONCE in the SQL Editor, BEFORE the push that ships the matching
-- frontend code (data.ts calls the new clear_dispute RPC).
--
-- The bug (friend report): a disputed need stayed stranded as
-- Delivered — e.g. 2/4 received and 2/4 disputed, still "fully
-- covered" and counted in Delivered, with no reopen/top-up/resolve
-- path. Root cause, in two places:
--
-- 1. Disputing never recomputed the need status. dispute_offer only
--    set dispute_reason; the need kept whatever status it had.
-- 2. Every quantity sum counted a disputed offer as if the relief had
--    arrived: commit_offer's remaining check, update_offer_status's
--    delivered/total sums, and delete_offer's recompute all summed
--    status='delivered' offers without excluding disputed ones.
--
-- The rule, everywhere: a disputed offer counts neither as delivered
-- nor as committed. Disputed quantity is still needed, so the need
-- goes back to Open and can be topped up.
--
-- V12-1: commit_offer — the remaining-quantity check excludes
-- disputed offers, so a top-up commit after a dispute is not blocked
-- by the disputed quantity ("Only 0 still needed").
--
-- V12-2: update_offer_status — the delivered and total sums exclude
-- disputed offers, so moving another offer to delivered cannot flip
-- a need with a disputed offer to 'delivered'.
--
-- V12-3: dispute_offer — after recording the dispute it recomputes
-- the need's status with the same rule. A need whose only delivery
-- was disputed goes back to Open with its full quantity still needed.
-- A closed need keeps its terminal status (the admin's closure
-- stands; the dispute is still recorded and clearable).
--
-- V12-4: delete_offer — its recompute sums exclude disputed offers,
-- so deleting an offer while another is disputed cannot flip the
-- need to 'delivered' on the disputed quantity.
--
-- V12-5: NEW clear_dispute(p_offer_id) — an admin clears a dispute
-- and the need status recomputes. This RPC replaces the direct
-- "admin offers update" RLS update data.ts used to call: a plain
-- update cannot recompute, and confirm_offer never touches the need
-- status, so without the recompute a cleared-then-confirmed need
-- would sit at 'open' forever even though the delivery stands.
--
-- Safe to re-run (CREATE OR REPLACE). Touches no existing data — it
-- only changes what future calls compute. Run in the SQL Editor
-- BEFORE the push that ships the matching frontend code.

-- V12-1: remaining quantity excludes disputed offers.
create or replace function public.commit_offer(
  p_need_id uuid,
  p_org_name text,
  p_quantity int,
  p_note text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_role text;
  v_status text;
  v_quantity int;
  v_remaining int;
  v_offer_id uuid;
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  select role into v_role from public.profiles where id = v_caller;
  if v_role is null or v_role not in ('ngo', 'donor') then
    raise exception 'Only NGOs and donors can commit relief';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be more than zero';
  end if;

  -- Lock the need row so concurrent commits are serialised.
  select status, quantity into v_status, v_quantity
    from public.needs where id = p_need_id
    for update;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_status in ('delivered', 'closed') then
    raise exception 'This need is no longer open';
  end if;

  -- A disputed offer is relief that never arrived — it does not count
  -- toward the need, so a top-up after a dispute is not blocked by it.
  select v_quantity
      - coalesce((select sum(quantity) from public.offers where need_id = p_need_id and dispute_reason is null), 0)
    into v_remaining;

  if p_quantity > v_remaining then
    raise exception 'Only % still needed for this need', v_remaining;
  end if;

  insert into public.offers (need_id, offered_by, org_name, quantity, note, status)
    values (p_need_id, v_caller, p_org_name, p_quantity, nullif(p_note, ''), 'committed')
    returning id into v_offer_id;

  -- A need stays open until it is fully covered, so other NGOs can still
  -- commit the rest. Only a fully covered need becomes 'committed' (a need
  -- already in transit stays in transit — that is further along).
  if v_remaining - p_quantity = 0 then
    if v_status <> 'in_transit' then
      update public.needs set status = 'committed' where id = p_need_id;
    end if;
  else
    update public.needs set status = 'open' where id = p_need_id;
  end if;

  return v_offer_id;
end;
$$;

grant execute on function public.commit_offer(uuid, text, int, text) to authenticated;

-- V12-2: delivered/total sums exclude disputed offers.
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
  -- committed -> in transit -> delivered.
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

  -- A disputed offer counts neither as delivered nor as committed, so
  -- it is excluded from both sums — otherwise moving a second offer to
  -- delivered could flip a need with a disputed offer to 'delivered'
  -- on relief that never arrived.
  select coalesce(sum(quantity) filter (where status = 'delivered' and dispute_reason is null), 0),
         coalesce(sum(quantity) filter (where dispute_reason is null), 0),
         bool_or(status = 'in_transit' and dispute_reason is null)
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

-- V12-3: disputing now recomputes the need's status.
create or replace function public.dispute_offer(p_offer_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_need_id uuid;
  v_posted_by uuid;
  v_status text;
  v_confirmed boolean;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_need_quantity int;
  v_need_status text;
  v_delivered_qty int;
  v_total_qty int;
  v_any_in_transit boolean;
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  if v_reason is null then
    raise exception 'Please say what was not received';
  end if;

  select need_id, status, confirmed
    into v_need_id, v_status, v_confirmed
    from public.offers where id = p_offer_id
    for update;

  if not found then
    raise exception 'Offer not found';
  end if;

  select posted_by into v_posted_by from public.needs where id = v_need_id;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_posted_by <> v_caller then
    raise exception 'Only the community member who posted this need can report a missing delivery';
  end if;

  if v_status <> 'delivered' then
    raise exception 'Only a delivered offer can be disputed';
  end if;

  if v_confirmed then
    raise exception 'This offer is already confirmed and cannot be disputed';
  end if;

  update public.offers set dispute_reason = v_reason where id = p_offer_id;

  -- The dispute reopens the need: the disputed quantity is still
  -- needed. A closed need keeps its terminal status — the admin's
  -- closure stands; the dispute is still recorded and clearable.
  select quantity, status into v_need_quantity, v_need_status
    from public.needs where id = v_need_id
    for update;

  if v_need_status = 'closed' then
    return;
  end if;

  select coalesce(sum(quantity) filter (where status = 'delivered' and dispute_reason is null), 0),
         coalesce(sum(quantity) filter (where dispute_reason is null), 0),
         bool_or(status = 'in_transit' and dispute_reason is null)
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

grant execute on function public.dispute_offer(uuid, text) to authenticated;

-- V12-4: delete_offer's recompute excludes disputed offers.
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

  -- A disputed offer counts neither as delivered nor as committed.
  select coalesce(sum(quantity) filter (where status = 'delivered' and dispute_reason is null), 0),
         coalesce(sum(quantity) filter (where dispute_reason is null), 0),
         bool_or(status = 'in_transit' and dispute_reason is null)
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

-- V12-5: NEW — an admin clears a dispute and the need status
-- recomputes. Replaces the direct "admin offers update" RLS update
-- data.ts used to call: a plain update cannot recompute, and
-- confirm_offer never touches the need status, so without the
-- recompute a cleared-then-confirmed need would sit at 'open'
-- forever even though the delivery stands. Clearing the dispute on a
-- need a dispute had reopened restores 'delivered'.
create or replace function public.clear_dispute(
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
    raise exception 'Only an admin can clear a dispute.';
  end if;

  select need_id into v_need_id
    from public.offers where id = p_offer_id
    for update;

  if not found then
    raise exception 'Offer not found';
  end if;

  update public.offers set dispute_reason = null where id = p_offer_id;

  -- Same status rule as update_offer_status. A closed need keeps its
  -- terminal status — the clear only removes the dispute.
  select quantity, status into v_need_quantity, v_need_status
    from public.needs where id = v_need_id
    for update;

  if v_need_status = 'closed' then
    return;
  end if;

  select coalesce(sum(quantity) filter (where status = 'delivered' and dispute_reason is null), 0),
         coalesce(sum(quantity) filter (where dispute_reason is null), 0),
         bool_or(status = 'in_transit' and dispute_reason is null)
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

grant execute on function public.clear_dispute(uuid) to authenticated;
