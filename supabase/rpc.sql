-- ReliefLink RPC functions.
-- Run this file in the Supabase SQL editor AFTER schema.sql and seed.sql.
--
-- Why RPCs instead of plain inserts: two NGOs committing to the same
-- need at the same moment could both pass a frontend check and over-commit
-- the need. The functions below run inside one transaction, lock the rows
-- they touch, and check the caller's identity and role on the server —
-- the app never trusts a user id or role sent from the frontend.
-- Direct inserts into offers are blocked by RLS (there is no INSERT
-- policy on offers), so these functions are the only way offers are made.

-- Offers are made only through this function. The caller is taken from
-- auth.uid() — never from a parameter — and must be an NGO or a donor.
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

  select v_quantity
      - coalesce((select sum(quantity) from public.offers where need_id = p_need_id), 0)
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

-- An NGO or donor moves their own offer forward (in transit, delivered).
-- The need status is recomputed from all its offers, so one delivered
-- offer does not mark the whole need delivered while the rest is still
-- on its way.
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

-- The community member who posted the need confirms ONE delivered
-- offer (migrate-v05). A need gets verified=true only when EVERY offer
-- on it is confirmed, so one NGO's confirmed delivery never verifies
-- another NGO's share.
create or replace function public.confirm_offer(
  p_offer_id uuid
) returns void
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
  v_dispute text;
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  select need_id, status, confirmed, dispute_reason
    into v_need_id, v_status, v_confirmed, v_dispute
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
    raise exception 'Only the community member who posted this need can confirm delivery';
  end if;

  if v_status <> 'delivered' then
    raise exception 'This offer has not been delivered yet';
  end if;

  if v_confirmed then
    raise exception 'This offer is already confirmed';
  end if;

  if v_dispute is not null then
    raise exception 'This offer is disputed — ask the admin to clear the dispute first';
  end if;

  update public.offers set confirmed = true where id = p_offer_id;

  if not exists (
    select 1 from public.offers
    where need_id = v_need_id and confirmed = false
  ) then
    update public.needs set verified = true where id = v_need_id;
  end if;
end;
$$;

grant execute on function public.confirm_offer(uuid) to authenticated;

-- The community member who posted the need reports a delivered offer
-- that never arrived (migrate-v05). A disputed offer cannot be
-- confirmed until an admin clears the dispute; a confirmed offer
-- cannot be disputed.
create or replace function public.dispute_offer(
  p_offer_id uuid,
  p_reason text
) returns void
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
end;
$$;

grant execute on function public.dispute_offer(uuid, text) to authenticated;

-- Compatibility shim (migrate-v08) for pre-push-10 clients: re-creates
-- the old need-level confirm_delivery(p_need_id) that migrate-v05
-- dropped. Old builds (cached tab, Netlify v6, old Vercel URL) still
-- call it; without this function their "Confirm received" fails with
-- "Could not find the function public.confirm_delivery(p_need_id) in
-- the schema cache" and the need can never complete. New clients use
-- confirm_offer/dispute_offer and never call this. The shim confirms
-- every confirmable delivered offer on the need under the same rules
-- as confirm_offer, and verifies the need only when EVERY offer on it
-- is confirmed.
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
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  -- Lock the need row so concurrent confirms are serialised.
  select posted_by into v_posted_by
    from public.needs where id = p_need_id
    for update;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_posted_by <> v_caller then
    raise exception 'Only the community member who posted this need can confirm delivery';
  end if;

  -- Confirm every delivered offer that can still be confirmed.
  -- Disputed offers are skipped (never confirmed here); non-delivered
  -- offers are untouched.
  update public.offers
     set confirmed = true
   where need_id = p_need_id
     and status = 'delivered'
     and confirmed = false
     and dispute_reason is null;

  -- The need is verified only when EVERY offer on it is confirmed, so
  -- one NGO's confirmed delivery never verifies another NGO's share —
  -- the same all-confirmed rule as confirm_offer.
  if not exists (
    select 1 from public.offers
    where need_id = p_need_id and confirmed = false
  ) then
    update public.needs set verified = true where id = p_need_id;
  end if;
end;
$$;

grant execute on function public.confirm_delivery(uuid) to authenticated;

-- Public numbers for the landing page. No profile rows are exposed —
-- the NGO count comes from the orgs that actually committed relief.
-- Safe to call without logging in.
create or replace function public.public_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'areasAffected', (select count(*) from public.affected_areas),
    'familiesAffected', (select coalesce(sum(families_affected), 0) from public.affected_areas),
    'needsOpen', (select count(*) from public.needs where status = 'open'),
    -- Non-overlapping headline buckets (friend report 14:47): "Matched"
    -- used to count committed + in_transit + DELIVERED, so the headline
    -- read "9 open + 7 matched + 3 delivered = 19 vs 16 needs". Now it
    -- counts only committed + in_transit, so Open + Matched + Delivered
    -- sums exactly to the needs on the board. A delivered + verified need
    -- later closed by an admin stays in Delivered (BUG-V24) but leaves
    -- Matched — it is no longer merely promised. Keep in sync with
    -- computeStats in src/lib/data.ts.
    'needsMatched', (select count(*) from public.needs where status in ('committed', 'in_transit')),
    'needsDelivered', (select count(*) from public.needs where status = 'delivered' or (status = 'closed' and verified)),
    'activeNgos', (select count(distinct org_name) from public.offers)
  );
$$;

grant execute on function public.public_stats() to anon, authenticated;
