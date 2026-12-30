-- ReliefLink — landing fix: admin checks must not read profiles directly.
-- Run ONCE in the Supabase SQL Editor (after the security migration).
--
-- Root cause: the "admin areas", "admin needs" and "admin or poster updates
-- need" policies contained a subquery on profiles. Anon cannot read profiles
-- (emails and phone numbers are login-only), so the subquery failed with
-- 42501 and every logged-out SELECT on affected_areas / needs failed with it.
-- That is why the landing page showed "Live numbers unavailable right now."
-- even though public_stats() itself returned 200.
-- is_admin() is SECURITY DEFINER, so the check runs with the function's
-- rights and the policies no longer touch profiles as the caller.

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

drop policy if exists "admin areas" on public.affected_areas;
create policy "admin areas" on public.affected_areas for all using (public.is_admin());

drop policy if exists "admin needs" on public.needs;
create policy "admin needs" on public.needs for all using (public.is_admin());

drop policy if exists "admin or poster updates need" on public.needs;
create policy "admin or poster updates need" on public.needs for update
  using (auth.uid() = posted_by or public.is_admin())
  with check (auth.uid() = posted_by or public.is_admin());
