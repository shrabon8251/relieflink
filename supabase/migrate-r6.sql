-- ReliefLink — fix pack R1–R6 (Codex report). Run ONCE in the SQL Editor.
-- The live database already has the security migration and the landing fix,
-- so this brings it in line with the fixed supabase/schema.sql and
-- supabase/rpc.sql in the repo. Nothing here deletes any data.
--
-- What changes, and why:
-- R1: no direct UPDATE on offers at all — status changes go only through
--     the update_offer_status RPC, so quantity / need / owner cannot be
--     rewritten with a direct update.
-- R2: the poster can no longer UPDATE needs directly (verified / status /
--     quantity cannot be faked), and new needs must start open + unverified.
-- R3: covered by R2 — the poster cannot lower a quantity below what is
--     already committed, because the poster cannot update needs at all.
--     (Admins still can, via the "admin needs" policy.)
-- R4: profiles are readable only by their owner or an admin.
-- R5: offers move forward only (committed -> in_transit -> delivered).
-- R6: a closed need never counts as matched.

-- R1: drop the offer UPDATE policy.
drop policy if exists "update own offer" on public.offers;

-- R2: drop the poster UPDATE policy on needs. Admins are still covered by
-- the "admin needs" FOR ALL policy (is_admin()).
drop policy if exists "admin or poster updates need" on public.needs;

-- R2: a new need must start open and unverified.
drop policy if exists "post own need" on public.needs;
create policy "post own need" on public.needs for insert
  with check (
    auth.uid() = posted_by
    and (select role from public.profiles where id = auth.uid()) in ('community', 'admin')
    and status = 'open'
    and verified = false
  );

-- R4: a user reads only their own profile row; admins may read any.
drop policy if exists "read profiles" on public.profiles;
create policy "read profiles" on public.profiles for select
  using (auth.uid() = id or public.is_admin());

-- R5: update_offer_status with forward-only transitions.
-- (Same as supabase/rpc.sql in the repo.)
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

  -- Offers only move forward: committed -> in_transit -> delivered.
  -- A delivered offer cannot go back to in transit — otherwise a
  -- verified delivery could be undone while verified stays true.
  if v_current_status = 'delivered' then
    raise exception 'This offer is already delivered and cannot be moved back';
  end if;

  update public.offers set status = p_status where id = p_offer_id;

  select quantity, status into v_need_quantity, v_need_status
    from public.needs where id = v_need_id
    for update;

  -- A closed need stays closed.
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

grant execute on function public.update_offer_status(uuid, text) to authenticated;

-- R6: a closed need never counts as matched.
-- (Same as supabase/rpc.sql in the repo.)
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
    'needsMatched', (select count(*) from public.needs where status in ('committed', 'in_transit', 'delivered')),
    'needsDelivered', (select count(*) from public.needs where status = 'delivered'),
    'activeNgos', (select count(distinct org_name) from public.offers)
  );
$$;

grant execute on function public.public_stats() to anon, authenticated;
