-- ReliefLink — BUG-V04: posting a need is Community-only. Run ONCE in the
-- SQL Editor, AFTER the earlier migrations. Nothing here deletes any data.
--
-- What changes, and why:
-- The docs (in-app Docs §2, full doc §3) assign posting to Community only:
-- "Community posts a need... NGO / Donor picks a specific need and commits
-- a quantity... Admin watches impact statistics and can close or reopen a
-- need." But the UI showed "+ Post a need" to every role, the /needs/new
-- route let any logged-in user in, and the RLS policy let admins INSERT
-- needs too. NGO/donor INSERTs were already blocked by the policy; this
-- closes the remaining gaps.
--
-- V04-1: "post own need" now allows ONLY role = 'community' (was
-- 'community' OR 'admin'). The posted_by / status='open' / verified=false
-- checks are unchanged.
--
-- V04-2: the "admin needs" FOR ALL policy is split into UPDATE + DELETE.
-- This is required, not cosmetic: RLS policies are OR-ed, so leaving a
-- FOR ALL admin policy in place would silently keep admin INSERT allowed
-- even after V04-1. Admins keep everything they need — close/reopen
-- (direct UPDATE via updateNeedStatus) and delete — just not INSERT.
-- The RPCs (commit_offer, update_offer_status, confirm_delivery,
-- public_stats) are SECURITY DEFINER, so this split does not affect them;
-- seed.sql runs as postgres and bypasses RLS.
--
-- The matching frontend fix (hide the button for non-community roles,
-- RequireCommunity route guard, role check in PostNeed + postNeed) is in
-- the repo; Vercel redeploys it automatically on push, Netlify needs a
-- manual single-file redeploy.

-- V04-1: Community-only need posting.
drop policy if exists "post own need" on public.needs;
create policy "post own need" on public.needs for insert
  with check (
    auth.uid() = posted_by
    and (select role from public.profiles where id = auth.uid()) = 'community'
    and status = 'open'
    and verified = false
  );

-- V04-2: Admins manage needs (update/delete) but cannot insert them.
drop policy if exists "admin needs" on public.needs;
create policy "admin needs update" on public.needs for update using (public.is_admin());
create policy "admin needs delete" on public.needs for delete using (public.is_admin());
