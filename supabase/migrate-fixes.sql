-- ReliefLink — fix pack for the LIVE project. Run ONCE in the SQL Editor.
-- The live database already has the old schema and the old commit_offer,
-- so this brings it in line with the fixed supabase/schema.sql and
-- supabase/rpc.sql in the repo. Nothing here deletes any data.

-- 1. Drop the old 5-argument commit_offer (the new one takes 4 arguments).
drop function if exists public.commit_offer(uuid, uuid, text, int, text);

-- 2. Close the direct-insert bypass: offers are made only through the RPC.
drop policy if exists "make offer" on public.offers;

-- 3. Drop the duplicate policies (each rule is kept once, below).
drop policy if exists "post need" on public.needs;
drop policy if exists "update own need" on public.needs;

-- 4. Only community members and admins may post a need.
drop policy if exists "post own need" on public.needs;
create policy "post own need" on public.needs for insert
  with check (
    auth.uid() = posted_by
    and (select role from public.profiles where id = auth.uid()) in ('community', 'admin')
  );

-- 5. Profiles are login-only again (emails and phone numbers).
-- The landing page gets its numbers from public_stats() instead.
drop policy if exists "read profiles" on public.profiles;
create policy "read profiles" on public.profiles for select using (auth.role() = 'authenticated');
revoke select on public.profiles from anon;

-- 6. Quantities must be positive (seed data already is, so this passes).
do $$ begin
  alter table public.needs add constraint needs_quantity_positive check (quantity > 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.offers add constraint offers_quantity_positive check (quantity > 0);
exception when duplicate_object then null; end $$;

-- 7. New RPC functions — same as supabase/rpc.sql in the repo.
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

  select need_id, offered_by into v_need_id, v_offered_by
    from public.offers where id = p_offer_id
    for update;

  if not found then
    raise exception 'Offer not found';
  end if;

  -- Only the NGO / donor who made the offer may move it.
  if v_offered_by <> v_caller then
    raise exception 'You can only update your own offer';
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

-- The community member who posted the need confirms the relief arrived.
-- Only possible once at least one offer for the need is delivered.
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

  select posted_by into v_posted_by
    from public.needs where id = p_need_id;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_posted_by <> v_caller then
    raise exception 'Only the community member who posted this need can confirm delivery';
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
    'needsMatched', (select count(*) from public.needs where status <> 'open'),
    'needsDelivered', (select count(*) from public.needs where status = 'delivered'),
    'activeNgos', (select count(distinct org_name) from public.offers)
  );
$$;

grant execute on function public.public_stats() to anon, authenticated;
