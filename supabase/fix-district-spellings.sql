-- ReliefLink — fix 3 district misspellings in the LIVE data
--   Brahamanbaria -> Brahmanbaria
--   Maulvibazar  -> Moulvibazar
--   Nawabganj    -> Chapai Nawabganj
--
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run (a second run
-- updates 0 rows). Updates ONLY rows exactly matching the old spellings;
-- nothing is deleted and no other district is touched.
--
-- Notes on the tables:
--   * affected_areas.district — the area's district (the app's Area type
--     reads this; the brief's "areas.name" does not exist).
--   * profiles.district and volunteers.district — the user's home district.
--   * needs has NO district column: a need inherits its district from its
--     area (area_id -> affected_areas), so fixing affected_areas fixes
--     every need's district too.

-- STEP 0 — count the affected rows first (run this alone to see what
-- will change; nothing is updated yet).
select 'affected_areas' as table_name, district as old_spelling, count(*) as rows
  from public.affected_areas
  where district in ('Brahamanbaria', 'Maulvibazar', 'Nawabganj')
  group by district
union all
select 'profiles', district, count(*)
  from public.profiles
  where district in ('Brahamanbaria', 'Maulvibazar', 'Nawabganj')
  group by district
union all
select 'volunteers', district, count(*)
  from public.volunteers
  where district in ('Brahamanbaria', 'Maulvibazar', 'Nawabganj')
  group by district
order by table_name, old_spelling;

-- STEP 1 — rename the districts.
update public.affected_areas set district = 'Brahmanbaria'    where district = 'Brahamanbaria';
update public.affected_areas set district = 'Moulvibazar'     where district = 'Maulvibazar';
update public.affected_areas set district = 'Chapai Nawabganj' where district = 'Nawabganj';

update public.profiles set district = 'Brahmanbaria'    where district = 'Brahamanbaria';
update public.profiles set district = 'Moulvibazar'     where district = 'Maulvibazar';
update public.profiles set district = 'Chapai Nawabganj' where district = 'Nawabganj';

update public.volunteers set district = 'Brahmanbaria'    where district = 'Brahamanbaria';
update public.volunteers set district = 'Moulvibazar'     where district = 'Moulvibazar';
update public.volunteers set district = 'Chapai Nawabganj' where district = 'Nawabganj';

-- STEP 2 — verify: expect 0 rows (no old spelling left anywhere).
select 'affected_areas' as table_name, count(*) as old_spelling_rows
  from public.affected_areas
  where district in ('Brahamanbaria', 'Maulvibazar', 'Nawabganj')
union all
select 'profiles', count(*)
  from public.profiles
  where district in ('Brahamanbaria', 'Maulvibazar', 'Nawabganj')
union all
select 'volunteers', count(*)
  from public.volunteers
  where district in ('Brahamanbaria', 'Maulvibazar', 'Nawabganj');
