-- ReliefLink — register trigger (BUG 1: signup broken live). Run ONCE in
-- the SQL Editor. Re-runnable: the function is created-or-replaced and the
-- trigger is dropped first.
--
-- Why: with email confirmation ON, supabase.auth.signUp returns no session,
-- so the app's profile insert runs as anon and fails with "permission
-- denied for table profiles". This trigger creates the profile row when
-- the auth user is created, from the signup metadata (name, role,
-- district, org_name). The app now also passes that metadata in
-- options.data, skips the insert when there is no session, and upserts
-- (ignoreDuplicates) when there is one — so a row the trigger made is
-- never an error. Nothing here deletes any data.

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
