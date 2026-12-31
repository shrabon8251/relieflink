-- ReliefLink — profile photo upload (Supabase Storage).
-- Run ONCE in the SQL Editor, AFTER migrate-v06.sql and BEFORE the push
-- that ships the matching frontend code (the new /profile photo section
-- reads/writes profiles.avatar_url and calls storage — both fail until
-- this file runs).
--
-- V07-1: profiles.avatar_url (text) — public URL of the profile photo
-- (null when no photo). Shown on the own profile form and the public
-- /profile/:id view; the reusable Avatar component falls back to a
-- colored initial when it is null.
--
-- V07-2: a public Storage bucket "profile-photos". Files are public
-- so any logged-in user can see another profile's photo (the same
-- audience as the "read profiles" policy).
--
-- V07-3: storage policies on storage.objects for this bucket only.
-- Writes are per-user: the object path must start with the caller's
-- own user id (<uid>/avatar.<ext>), so nobody can upload over or
-- delete anyone else's photo. Reads are public (bucket is public).

-- V07-1: photo URL on the profile row.
alter table public.profiles
  add column if not exists avatar_url text;

-- V07-2: the bucket (public read).
insert into storage.buckets (id, name, public)
values ('profile-photos', 'profile-photos', true)
on conflict (id) do nothing;

-- V07-3: anyone may read photos in this bucket.
drop policy if exists "public read profile photos" on storage.objects;
create policy "public read profile photos"
  on storage.objects for select
  using (bucket_id = 'profile-photos');

-- Only the owner may upload into their own folder (<uid>/...).
drop policy if exists "own profile photo upload" on storage.objects;
create policy "own profile photo upload"
  on storage.objects for insert
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Only the owner may replace their own photo.
drop policy if exists "own profile photo update" on storage.objects;
create policy "own profile photo update"
  on storage.objects for update
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Only the owner may delete their own photo.
drop policy if exists "own profile photo delete" on storage.objects;
create policy "own profile photo delete"
  on storage.objects for delete
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
