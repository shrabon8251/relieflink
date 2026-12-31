-- ReliefLink — volunteer system MVP.
-- Run ONCE in the SQL Editor, BEFORE the push that ships the matching
-- frontend code (the new /volunteers pages read/write these tables —
-- both fail until this file runs). Safe to re-run (IF NOT EXISTS /
-- DROP POLICY IF EXISTS); touches no existing table and no existing data.
--
-- V09-1: volunteers — one profile per user (user_id is unique, so a
-- second signup updates the same row instead of creating a duplicate).
-- Any account can be a volunteer, whatever their role: a community
-- member, an NGO worker, a donor, or an admin.
--
-- V09-2: need_volunteers — a volunteer joins a need. The unique
-- (need_id, volunteer_id) pair blocks joining the same need twice;
-- the app turns that violation into an "Already joined" message.
-- status is 'joined' (there is no leave button in the MVP — the
-- column exists so a future leave/withdraw can reuse the same rows).

-- V09-1: the volunteer profile table.
create table if not exists public.volunteers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null,
  phone text not null,
  district text not null,
  upazila text not null default '',
  skills text not null default '',
  available boolean not null default true,
  created_at timestamptz default now()
);

-- V09-2: which volunteer joined which need.
create table if not exists public.need_volunteers (
  id uuid primary key default gen_random_uuid(),
  need_id uuid not null references public.needs(id) on delete cascade,
  volunteer_id uuid not null references public.volunteers(id) on delete cascade,
  status text not null default 'joined'
    check (status in ('joined', 'left')),
  created_at timestamptz default now(),
  unique (need_id, volunteer_id)
);

alter table public.volunteers enable row level security;
alter table public.need_volunteers enable row level security;

-- Any logged-in user can see the volunteer list — the same audience as
-- the "read profiles" policy. Logged-out visitors get nothing (there
-- is no anon policy), and the /volunteers pages are login-only.
drop policy if exists "read volunteers" on public.volunteers;
create policy "read volunteers" on public.volunteers for select
  using (auth.role() = 'authenticated');

-- A user creates their OWN volunteer row only.
drop policy if exists "create own volunteer" on public.volunteers;
create policy "create own volunteer" on public.volunteers for insert
  with check (auth.uid() = user_id);

-- A user edits their OWN volunteer row only.
drop policy if exists "update own volunteer" on public.volunteers;
create policy "update own volunteer" on public.volunteers for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- A user deletes their OWN volunteer row only.
drop policy if exists "delete own volunteer" on public.volunteers;
create policy "delete own volunteer" on public.volunteers for delete
  using (auth.uid() = user_id);

-- Any logged-in user can see who joined which need (the join list is
-- shown on the /volunteers page). Admins are authenticated too, so
-- this policy is also how an admin reads all joins.
drop policy if exists "read need_volunteers" on public.need_volunteers;
create policy "read need_volunteers" on public.need_volunteers for select
  using (auth.role() = 'authenticated');

-- A user joins a need only as their OWN volunteer row: the volunteer_id
-- they pass must belong to them. Nobody can sign someone else up.
drop policy if exists "join as own volunteer" on public.need_volunteers;
create policy "join as own volunteer" on public.need_volunteers for insert
  with check (
    exists (
      select 1 from public.volunteers
      where id = volunteer_id and user_id = auth.uid()
    )
  );

-- A user withdraws only their OWN joins.
drop policy if exists "leave own join" on public.need_volunteers;
create policy "leave own join" on public.need_volunteers for update
  using (
    exists (
      select 1 from public.volunteers
      where id = volunteer_id and user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.volunteers
      where id = volunteer_id and user_id = auth.uid()
    )
  );

drop policy if exists "delete own join" on public.need_volunteers;
create policy "delete own join" on public.need_volunteers for delete
  using (
    exists (
      select 1 from public.volunteers
      where id = volunteer_id and user_id = auth.uid()
    )
  );

-- Table-level grants (RLS policies alone are not enough — see schema.sql).
grant select, insert, update, delete on public.volunteers to authenticated;
grant select, insert, update, delete on public.need_volunteers to authenticated;
