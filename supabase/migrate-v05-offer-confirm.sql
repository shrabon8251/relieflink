-- ReliefLink — per-offer delivery confirmation + dispute.
-- Run ONCE in the SQL Editor, AFTER migrate-v04.sql and BEFORE the push
-- that ships the matching frontend code (the new UI calls confirm_offer /
-- dispute_offer, which do not exist until this file runs).
--
-- What changes, and why:
-- Until now confirmation was per-NEED: once the whole need was fully
-- delivered, the poster clicked one "Confirm received" and the need got
-- verified=true. That had two gaps. First, the poster could never say
-- "I did not receive this" — there was no reject/dispute, so a delivery
-- the NGO only claimed stayed "Delivered" forever unless the poster
-- simply never confirmed. Second, with two NGOs on one need the poster
-- could not confirm one NGO's delivery and dispute the other's — the
-- single button covered the whole need.
--
-- V05-1: offers.confirmed (boolean) + offers.dispute_reason (text).
-- An offer is confirmed by the poster once that NGO's goods actually
-- arrived; a dispute records why they did not.
--
-- V05-2: confirm_offer(p_offer_id) — the poster confirms ONE delivered
-- offer. The need gets verified=true only when EVERY offer on it is
-- confirmed, so one NGO's delivery can no longer verify the other
-- NGO's undelivered share.
--
-- V05-3: dispute_offer(p_offer_id, p_reason) — the poster reports a
-- delivered offer that never arrived. A disputed offer cannot be
-- confirmed until an admin clears the dispute; a confirmed offer
-- cannot be disputed.
--
-- V05-4: the old need-level confirm_delivery RPC is dropped — there is
-- exactly one confirmation path now (per-offer). The frontend no
-- longer calls it.
--
-- V05-5: an admin UPDATE policy on offers, so an admin can clear a
-- dispute (dispute_reason = null) with a direct update. Nothing else
-- changes: non-admins still have no UPDATE on offers, so quantities,
-- owners and statuses cannot be faked with a direct update.
--
-- Photo / OTP proof-of-delivery is deliberately NOT part of this
-- change — the dispute mechanism is the accountability for now.

-- V05-1: per-offer confirmation + dispute columns.
alter table public.offers
  add column if not exists confirmed boolean not null default false;
alter table public.offers
  add column if not exists dispute_reason text;

-- V05-2: confirm one delivered offer. Caller must be the need's poster.
create or replace function public.confirm_offer(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_need_id uuid;
  v_posted_by uuid;
  v_status text;
  v_confirmed boolean;
  v_dispute text;
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  select need_id, status, confirmed, dispute_reason
    into v_need_id, v_status, v_confirmed, v_dispute
    from public.offers where id = p_offer_id
    for update;

  if not found then
    raise exception 'Offer not found';
  end if;

  select posted_by into v_posted_by from public.needs where id = v_need_id;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_posted_by <> v_caller then
    raise exception 'Only the community member who posted this need can confirm delivery';
  end if;

  if v_status <> 'delivered' then
    raise exception 'This offer has not been delivered yet';
  end if;

  if v_confirmed then
    raise exception 'This offer is already confirmed';
  end if;

  if v_dispute is not null then
    raise exception 'This offer is disputed — ask the admin to clear the dispute first';
  end if;

  update public.offers set confirmed = true where id = p_offer_id;

  -- The need is verified only when EVERY offer on it is confirmed, so
  -- one NGO's confirmed delivery never verifies another NGO's share.
  if not exists (
    select 1 from public.offers
    where need_id = v_need_id and confirmed = false
  ) then
    update public.needs set verified = true where id = v_need_id;
  end if;
end;
$$;

grant execute on function public.confirm_offer(uuid) to authenticated;

-- V05-3: dispute one delivered offer. Caller must be the need's poster.
create or replace function public.dispute_offer(p_offer_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_need_id uuid;
  v_posted_by uuid;
  v_status text;
  v_confirmed boolean;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_caller is null then
    raise exception 'Not signed in';
  end if;

  if v_reason is null then
    raise exception 'Please say what was not received';
  end if;

  select need_id, status, confirmed
    into v_need_id, v_status, v_confirmed
    from public.offers where id = p_offer_id
    for update;

  if not found then
    raise exception 'Offer not found';
  end if;

  select posted_by into v_posted_by from public.needs where id = v_need_id;

  if not found then
    raise exception 'Need not found';
  end if;

  if v_posted_by <> v_caller then
    raise exception 'Only the community member who posted this need can report a missing delivery';
  end if;

  if v_status <> 'delivered' then
    raise exception 'Only a delivered offer can be disputed';
  end if;

  if v_confirmed then
    raise exception 'This offer is already confirmed and cannot be disputed';
  end if;

  update public.offers set dispute_reason = v_reason where id = p_offer_id;
end;
$$;

grant execute on function public.dispute_offer(uuid, text) to authenticated;

-- V05-4: the old need-level confirm is gone — per-offer is the only path.
drop function if exists public.confirm_delivery(uuid);

-- V05-5: admins can clear a dispute (set dispute_reason back to null).
-- Non-admins still have no UPDATE on offers.
create policy "admin offers update" on public.offers for update
  using (public.is_admin())
  with check (public.is_admin());
