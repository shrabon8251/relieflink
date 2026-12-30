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
  quantity int not null,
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
  quantity int not null,
  note text,
  status text not null default 'committed'
    check (status in ('committed','in_transit','delivered')),
  created_at timestamptz default now()
);

-- Row-Level Security
alter table profiles enable row level security;
alter table affected_areas enable row level security;
alter table needs enable row level security;
alter table offers enable row level security;

-- Public read for the landing page: anyone (even logged out) can SEE the
-- numbers and the map. Writes stay login-only (see the policies below).
create policy "read areas"    on affected_areas for select using (auth.role() in ('authenticated', 'anon'));
-- Any logged-in user can report a NEW affected area (their own district,
-- upazila, village) — locations are not limited to the seeded areas.
create policy "anyone can add an area" on affected_areas for insert
  with check (auth.role() = 'authenticated');
create policy "read needs"    on needs           for select using (auth.role() in ('authenticated', 'anon'));
create policy "read offers"   on offers          for select using (auth.role() in ('authenticated', 'anon'));
create policy "read profiles" on profiles       for select using (auth.role() in ('authenticated', 'anon'));

-- Anyone can create their OWN profile row on signup, but nobody can
-- give themselves the admin role that way.
create policy "create own profile" on profiles for insert
  with check (auth.uid() = id and role <> 'admin');

-- A community member posts a need as themselves.
create policy "post own need" on needs for insert
  with check (auth.uid() = posted_by);

-- An NGO / donor updates only their own offer (in transit, delivered).
create policy "update own offer" on offers for update
  using (auth.uid() = offered_by)
  with check (auth.uid() = offered_by);

-- A need row is updated by its poster (confirming delivery) or by an admin
-- (verifying / changing status). Nobody else may touch it.
create policy "admin or poster updates need" on needs for update
  using (
    auth.uid() = posted_by
    or exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  )
  with check (
    auth.uid() = posted_by
    or exists (select 1 from profiles where id = auth.uid() and role = 'admin')
  );

create policy "post need"   on needs  for insert with check (auth.uid() = posted_by);
create policy "make offer"  on offers for insert with check (auth.uid() = offered_by);
create policy "update own need"  on needs  for update using (auth.uid() = posted_by);

create policy "admin areas" on affected_areas for all using (
  (select role from profiles where id = auth.uid()) = 'admin'
);
create policy "admin needs" on needs for all using (
  (select role from profiles where id = auth.uid()) = 'admin'
);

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
grant select on public.profiles to anon;
grant select on public.affected_areas to anon;
grant select on public.needs to anon;
grant select on public.offers to anon;
