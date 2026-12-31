-- ReliefLink — profile setup + public profiles.
-- Run ONCE in the SQL Editor, AFTER migrate-v05.sql and BEFORE the push
-- that ships the matching frontend code (the new /profile page reads and
-- writes the about column, which does not exist until this file runs).
--
-- What changes, and why:
-- Until now a profile was name + role + org + phone + district, and
-- nobody could see anyone else's row: the "read profiles" policy let
-- each user read only their own row (admins any row). That blocks two
-- things the product needs. First, users need a place to fill in their
-- details — especially a contact number — so NGOs and communities can
-- reach each other before any donation. Second, an org name on a need
-- or offer should open that org's public profile, so the other side can
-- see who they are dealing with.
--
-- V06-1: profiles.about (text) — a short description of the NGO or
-- community, edited on the /profile page.
--
-- V06-2: any LOGGED-IN user can read any profile row (name, org, role,
-- district, phone, about). Logged-out visitors still get nothing — there
-- is no anon policy, and the landing page keeps using public_stats().
-- Phone numbers are therefore visible only inside the logged-in app,
-- exactly where the contact is needed.
--
-- V06-3: a user can UPDATE their own profile row (name, org, phone,
-- district, about). The with check requires the role to stay what it
-- already is, so nobody can promote themselves to admin (or switch
-- roles) through a direct update — the app only ever sends the five
-- editable fields.
--
-- The contact-number gate (no phone → cannot post a need or commit an
-- offer) is enforced in the app, not here: the commit_offer RPC and the
-- needs INSERT policy are unchanged, so a direct API caller could still
-- bypass it. The gate is a product rule for the app's own flows, and
-- the write-up says so honestly.

-- V06-1: short "about" text for the profile page.
alter table public.profiles
  add column if not exists about text;

-- V06-2: logged-in users can read each other's profiles.
drop policy if exists "read profiles" on public.profiles;
create policy "read profiles" on public.profiles for select
  using (auth.role() = 'authenticated');

-- V06-3: a user edits their own profile, but can never change own role.
create policy "update own profile" on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select role from public.profiles where id = auth.uid())
  );
