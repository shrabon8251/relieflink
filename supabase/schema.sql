-- ReliefLink — Supabase schema
-- Run in Supabase Dashboard -> SQL Editor. Run this file first, then seed.sql.

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null,
  role text not null check (role in ('community','ngo','donor','admin')),
  org_name text,
  phone text,
  district text,
  -- Short description of the NGO / community, edited on the /profile
  -- page (migrate-v06). Shown on the public profile view.
  about text,
  -- Public URL of the profile photo (migrate-v07), or null when no
  -- photo. The Avatar component falls back to a colored initial.
  avatar_url text,
  created_at timestamptz default now()
);

create table affected_areas (
  id uuid primary key default gen_random_uuid(),
  district text not null,
  upazila text not null,
  village text,
  disaster_type text not null default 'flood'
    check (disaster_type in ('flood','cyclone','earthquake','landslide','drought','cold_wave')),
  severity text not null check (severity in ('critical','high','moderate')),
  families_affected int not null default 0,
  water_level text,
  lat numeric not null,
  lng numeric not null,
  updated_at timestamptz default now()
);

create table needs (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references affected_areas(id),
  posted_by uuid not null references profiles(id),
  category text not null check (category in ('food','water','medicine','shelter','boat','clothes')),
  item text not null,
  quantity int not null check (quantity > 0),
  unit text not null,
  urgency text not null check (urgency in ('urgent','high','normal')),
  status text not null default 'open'
    check (status in ('open','committed','in_transit','delivered','closed')),
  verified boolean not null default false,
  created_at timestamptz default now()
);

create table offers (
  id uuid primary key default gen_random_uuid(),
  need_id uuid not null references needs(id),
  offered_by uuid not null references profiles(id),
  org_name text not null,
  quantity int not null check (quantity > 0),
  note text,
  status text not null default 'committed'
    check (status in ('committed','in_transit','delivered')),
  -- Per-offer delivery confirmation (migrate-v05): the poster confirms
  -- each delivered offer separately. A disputed offer records why it
  -- never arrived; it cannot be confirmed until an admin clears it.
  confirmed boolean not null default false,
  dispute_reason text,
  created_at timestamptz default now()
);

-- Row-Level Security
alter table profiles enable row level security;
alter table affected_areas enable row level security;
alter table needs enable row level security;
alter table offers enable row level security;

-- Helper for admin checks: a SECURITY DEFINER function, so policies that
-- call it do not need to read the profiles table themselves. That matters
-- for anon: the profiles table is login-only, and a policy subquery that
-- touches it fails the whole query with 42501 for logged-out visitors.
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;

-- Signup with email confirmation ON returns no session, so the app
-- cannot insert the profile row itself: anon has no privileges on
-- profiles, and the insert fails with "permission denied for table
-- profiles". This trigger builds the profile row when the auth user
-- is created, from the metadata the signup form sends (name, role,
-- district, org_name). The app's own insert is an upsert that ignores
-- duplicates, so it stays harmless when the trigger already made the row.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, role, org_name, phone, district)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    case
      -- Signup can never create an admin: 'admin' is deliberately not in
      -- this list (the "create own profile" RLS policy enforces the same
      -- rule for direct inserts). Admin accounts are made by the team.
      when (new.raw_user_meta_data ->> 'role') in ('community', 'ngo', 'donor')
        then new.raw_user_meta_data ->> 'role'
      else 'community'
    end,
    new.raw_user_meta_data ->> 'org_name',
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'district'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Public read for the landing page: anyone (even logged out) can SEE the
-- numbers and the map. Writes stay login-only (see the policies below).
create policy "read areas"    on affected_areas for select using (auth.role() in ('authenticated', 'anon'));
-- Any logged-in user can report a NEW affected area (their own district,
-- upazila, village) — locations are not limited to the seeded areas.
create policy "anyone can add an area" on affected_areas for insert
  with check (auth.role() = 'authenticated');
create policy "read needs"    on needs           for select using (auth.role() in ('authenticated', 'anon'));
create policy "read offers"   on offers          for select using (auth.role() in ('authenticated', 'anon'));
-- Profiles are visible to other LOGGED-IN users (public profile view,
-- migrate-v06): name, org, role, district, phone and about. Logged-out
-- visitors still get nothing — there is no anon policy, and the landing
-- page gets its numbers from the public_stats() RPC instead.
create policy "read profiles" on profiles for select
  using (auth.role() = 'authenticated');

-- A user edits their own profile (name, org, phone, district, about).
-- The with check requires the role to stay what it already is, so
-- nobody can promote themselves to admin (or switch roles) through a
-- direct update — the app only ever sends the five editable fields.
create policy "update own profile" on profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select role from public.profiles where id = auth.uid())
  );

-- Anyone can create their OWN profile row on signup, but nobody can
-- give themselves the admin role that way.
create policy "create own profile" on profiles for insert
  with check (auth.uid() = id and role <> 'admin');

-- A community member posts a need as themselves. NGOs, donors and admins
-- cannot post needs — NGOs and donors commit relief instead, and Admin
-- watches impact statistics and closes/reopens needs (Docs §2, full doc §3).
-- A new need always starts open and unverified: nobody can insert a
-- need that is already delivered or verified.
create policy "post own need" on needs for insert
  with check (
    auth.uid() = posted_by
    and (select role from profiles where id = auth.uid()) = 'community'
    and status = 'open'
    and verified = false
  );

-- Offers change through the update_offer_status / confirm_offer /
-- dispute_offer RPCs (in transit, delivered, confirmed, disputed).
-- There is no general UPDATE policy on offers, so a direct update —
-- changing quantity, need or owner — is blocked by RLS. The one
-- exception is the admin-only policy below, which exists only so an
-- admin can clear a dispute (dispute_reason back to null).
create policy "admin offers update" on public.offers for update
  using (public.is_admin())
  with check (public.is_admin());

-- Needs change through the RPCs (confirm_offer / dispute_offer set
-- verified) or an admin (the "admin needs" policy below). The poster
-- has no direct UPDATE on needs, so verified, status and quantity
-- cannot be faked with a direct update — including lowering the
-- quantity below what is already committed.

-- Admins manage needs (close/reopen, delete) but cannot INSERT them:
-- posting is Community-only ("post own need" above), and RLS policies are
-- OR-ed, so a FOR ALL admin policy would silently keep admin INSERT open.
-- (The RPCs are SECURITY DEFINER, so they are unaffected by this split.)
create policy "admin areas" on affected_areas for all using (public.is_admin());
create policy "admin needs update" on needs for update using (public.is_admin());
create policy "admin needs delete" on needs for delete using (public.is_admin());

-- Table-level grants: RLS policies alone are not enough. Without these,
-- PostgREST (anon / authenticated roles) gets 42501 "permission denied
-- for table" on every query even when a policy would allow it.
-- (Found by the live-mode QA audit, 2026-12-30: login returned 200 but
-- the profile fetch 403d, so nobody could use the app live.)
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.affected_areas to authenticated;
grant select, insert, update, delete on public.needs to authenticated;
grant select, insert, update, delete on public.offers to authenticated;

-- Public read for the landing page (logged-out visitors see the numbers).
-- Writes stay authenticated-only: there is no anon INSERT/UPDATE/DELETE.
-- Profiles are NOT public (emails and phone numbers) — see public_stats().
grant select on public.affected_areas to anon;
grant select on public.needs to anon;
grant select on public.offers to anon;
