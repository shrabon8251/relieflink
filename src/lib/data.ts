import { supabase, isSupabaseConfigured } from './supabase';
import { DEMO_AREAS, DEMO_NEEDS, DEMO_OFFERS, DEMO_PROFILES } from './demoData';
import type { Area, Need, Offer, NeedStatus, OfferStatus, Profile } from './types';

// All data access lives here. Live Supabase when configured,
// otherwise the local demo store (seed data in localStorage).

const LS_AREAS = 'rl_demo_areas';
const LS_NEEDS = 'rl_demo_needs';
const LS_OFFERS = 'rl_demo_offers';
// Same key the auth provider stores the demo session under — the
// profile page updates this copy in demo mode.
const LS_SESSION = 'rl_demo_session';
// Demo-mode profile edits persist across logouts in their own store:
// the session key is wiped on logout, so edits kept only there would
// vanish on the next login and the phone gate would fire again for a
// user who already added a number. Live mode does not have this gap —
// sign-in re-reads the profile row from the database.
const LS_DEMO_PROFILES = 'rl_demo_profiles';

// Read a demo-mode edited profile by id (null when never edited).
export function getDemoProfile(id: string): Profile | null {
  try {
    const raw = localStorage.getItem(LS_DEMO_PROFILES);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, Profile>;
    return map[id] ?? null;
  } catch {
    return null;
  }
}

function saveDemoProfile(profile: Profile): void {
  try {
    const raw = localStorage.getItem(LS_DEMO_PROFILES);
    const map = raw ? (JSON.parse(raw) as Record<string, Profile>) : {};
    map[profile.id] = profile;
    localStorage.setItem(LS_DEMO_PROFILES, JSON.stringify(map));
  } catch {
    // Storage unavailable — the session copy still works until logout.
  }
}

function loadDemoAreas(): Area[] {
  try {
    const raw = localStorage.getItem(LS_AREAS);
    if (raw) return [...DEMO_AREAS, ...(JSON.parse(raw) as Area[])];
  } catch {
    // fall through to seed data
  }
  return [...DEMO_AREAS];
}

export interface NewAreaInput {
  district: string;
  upazila: string;
  village: string | null;
  disaster_type: Area['disaster_type'];
  severity: Area['severity'];
  families_affected: number;
  lat: number;
  lng: number;
}

// A community member can report an affected area anywhere in Bangladesh —
// not just the seeded areas. The new area immediately shows on the
// dashboard and the map, and needs can be posted against it.
export async function createArea(input: NewAreaInput): Promise<Area> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('affected_areas')
      .insert({ ...input, water_level: null })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Area;
  }
  const area: Area = {
    id: `area-${Date.now()}`,
    ...input,
    water_level: null,
  };
  saveDemoArea(area);
  return area;
}

function saveDemoArea(area: Area) {
  const raw = localStorage.getItem(LS_AREAS);
  const extra: Area[] = raw ? (JSON.parse(raw) as Area[]) : [];
  extra.push(area);
  localStorage.setItem(LS_AREAS, JSON.stringify(extra));
}

function loadDemoNeeds(): Need[] {
  try {
    const raw = localStorage.getItem(LS_NEEDS);
    if (raw) return JSON.parse(raw) as Need[];
  } catch {
    // fall through to seed data
  }
  return [...DEMO_NEEDS];
}

function saveDemoNeeds(needs: Need[]) {
  localStorage.setItem(LS_NEEDS, JSON.stringify(needs));
}

function loadDemoOffers(): Offer[] {
  try {
    const raw = localStorage.getItem(LS_OFFERS);
    if (raw) return JSON.parse(raw) as Offer[];
  } catch {
    // fall through to seed data
  }
  return [...DEMO_OFFERS];
}

function saveDemoOffers(offers: Offer[]) {
  localStorage.setItem(LS_OFFERS, JSON.stringify(offers));
}

function withArea(needs: Need[], areas: Area[]): Need[] {
  return needs.map((n) => ({
    ...n,
    area: areas.find((a) => a.id === n.area_id),
  }));
}

function withOffers(needs: Need[], offers: Offer[]): Need[] {
  return needs.map((n) => ({
    ...n,
    offers: offers.filter((o) => o.need_id === n.id),
  }));
}

export async function fetchAreas(): Promise<Area[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('affected_areas')
      .select('*')
      .order('families_affected', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as Area[];
  }
  return loadDemoAreas();
}

export async function fetchNeeds(): Promise<Need[]> {
  const areas = await fetchAreas();
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('needs')
      .select('*, offers(*)')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const needs = ((data ?? []) as Need[]).map((n) => ({
      ...n,
      area: areas.find((a) => a.id === n.area_id),
    }));
    return needs;
  }
  const needs = loadDemoNeeds();
  const offers = loadDemoOffers();
  return withOffers(withArea(needs, areas), offers).sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
}

export async function fetchNeedById(id: string): Promise<Need | null> {
  const needs = await fetchNeeds();
  return needs.find((n) => n.id === id) ?? null;
}

export interface NewNeedInput {
  area_id: string;
  category: Need['category'];
  item: string;
  quantity: number;
  unit: string;
  urgency: Need['urgency'];
  // FairShare Anticipatory Mode (migrate-v10): admin-only, set only when
  // creating a forecast need. Default false/null = a real, confirmed need.
  is_predicted?: boolean;
  predicted_basis?: string | null;
}

export async function postNeed(input: NewNeedInput, profile: Profile): Promise<Need> {
  // FairShare Anticipatory Mode (migrate-v10): an admin creates a need
  // BEFORE a disaster arrives, so NGOs can pre-commit. That is the one
  // exception to the Community-only rule below — and it needs a stated
  // basis, because there is no live forecast feed: the basis is what
  // makes the forecast honest. The phone gate is skipped for forecasts
  // (the admin is not the affected party asking for relief).
  if (input.is_predicted) {
    if (profile.role !== 'admin') {
      throw new Error('Only an admin can create a forecast need.');
    }
    if (!input.predicted_basis || !input.predicted_basis.trim()) {
      throw new Error(
        'A forecast need needs a stated basis — say how this was predicted (for example, an FFWC outlook or a past flood in this district).',
      );
    }
  } else {
    // Posting a need is a Community-only job (Docs §2, full doc §3). The live
    // database enforces the same rule (RLS "post own need"); checking here
    // gives a clear message instead of a raw 403, and covers demo mode, where
    // there is no RLS — without this, any role could post a need offline.
    if (profile.role !== 'community') {
      throw new Error('Only community accounts can post a need.');
    }
    // Contact-number gate: nobody can ask for relief without a way to be
    // reached. The UI redirects to /profile first; this throw is the
    // backstop (and the only enforcement in demo mode, where there is no
    // RLS). Note honestly: the live RPCs do not check phone, so this is
    // app-level enforcement — a direct API caller could bypass it.
    if (!profile.phone || !profile.phone.trim()) {
      throw new Error('Add your contact number to your profile before posting a need.');
    }
  }
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('needs')
      .insert({ ...input, posted_by: profile.id, status: 'open' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Need;
  }
  const need: Need = {
    id: `need-${Date.now()}`,
    ...input,
    posted_by: profile.id,
    poster_name: profile.name,
    status: 'open',
    created_at: new Date().toISOString(),
  };
  const needs = loadDemoNeeds();
  needs.unshift(need);
  saveDemoNeeds(needs);
  return need;
}

export interface NewOfferInput {
  need_id: string;
  quantity: number;
  note: string;
}

export async function commitOffer(input: NewOfferInput, profile: Profile): Promise<Offer> {
  // BUG 28: re-fetch the caller's profile fresh at submit time. The
  // profile passed in was loaded at login, so a phone removed in
  // another tab (or on another device) after login was invisible here
  // and the already-open form still submitted. fetchProfileById reads
  // the live row (or the demo store) now, so a removed phone blocks
  // the commit. A failed re-fetch falls back to the passed-in profile
  // — the gate still applies, just on the last known values.
  const fresh = await fetchProfileById(profile.id);
  const current = fresh ?? profile;
  const orgName = current.org_name ?? current.name;
  // Contact-number gate, same as postNeed: an NGO / donor must be
  // reachable before committing relief. Applies to the live path too
  // (checked here, before the RPC call) and to demo mode below.
  if (!current.phone || !current.phone.trim()) {
    throw new Error('Add your contact number to your profile before committing relief.');
  }
  if (isSupabaseConfigured && supabase) {
    // One atomic call: the RPC locks the need row, checks the caller, the
    // role and the remaining quantity, and inserts the offer in a single
    // transaction, so two NGOs committing at the same moment cannot
    // over-commit the need.
    const { data: offerId, error } = await supabase.rpc('commit_offer', {
      p_need_id: input.need_id,
      p_org_name: orgName,
      p_quantity: input.quantity,
      p_note: input.note || '',
    });
    if (error) throw new Error(error.message);
    const { data, error: fetchError } = await supabase
      .from('offers')
      .select('*')
      .eq('id', offerId)
      .single();
    if (fetchError) throw new Error(fetchError.message);
    return data as Offer;
  }
  // Demo mode: same rules, enforced locally.
  if (profile.role !== 'ngo' && profile.role !== 'donor') {
    throw new Error('Only NGOs and donors can commit relief.');
  }
  if (input.quantity <= 0) {
    throw new Error('Quantity must be more than zero.');
  }
  if (!Number.isInteger(input.quantity)) {
    throw new Error('Quantity must be a whole number.');
  }
  const need = loadDemoNeeds().find((n) => n.id === input.need_id);
  // Same gate as the live RPC: a need that is already delivered or closed
  // no longer accepts relief, even if some quantity is still uncommitted.
  if (need && (need.status === 'delivered' || need.status === 'closed')) {
    throw new Error('This need is no longer open');
  }
  // A disputed offer is relief that never arrived — it does not count
  // toward the need, so a top-up commit after a dispute is not blocked
  // by the disputed quantity ("Only 0 still needed").
  const committed = loadDemoOffers()
    .filter((o) => o.need_id === input.need_id && !o.dispute_reason)
    .reduce((sum, o) => sum + o.quantity, 0);
  const remaining = need ? need.quantity - committed : 0;
  if (input.quantity > remaining) {
    throw new Error(`Only ${remaining.toLocaleString()} still needed for this need.`);
  }
  const offer: Offer = {
    id: `offer-${Date.now()}`,
    need_id: input.need_id,
    offered_by: profile.id,
    org_name: orgName,
    quantity: input.quantity,
    note: input.note || null,
    status: 'committed',
    created_at: new Date().toISOString(),
  };
  const offers = loadDemoOffers();
  offers.unshift(offer);
  saveDemoOffers(offers);
  // A need stays open until it is fully covered.
  const needs = loadDemoNeeds().map((n) =>
    n.id === input.need_id
      ? { ...n, status: (committed + input.quantity >= n.quantity ? 'committed' : 'open') as NeedStatus }
      : n,
  );
  saveDemoNeeds(needs);
  return offer;
}

export async function updateOfferStatus(offerId: string, status: OfferStatus): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    // The RPC checks the caller owns the offer and recomputes the need
    // status from all its offers in the same transaction.
    const { error } = await supabase.rpc('update_offer_status', {
      p_offer_id: offerId,
      p_status: status,
    });
    if (error) throw new Error(error.message);
    return;
  }
  const offers = loadDemoOffers();
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) return;
  // Same forward-only rule as the live RPC: an offer moves
  // committed -> in transit -> delivered and never goes back.
  if (status !== 'in_transit' && status !== 'delivered') {
    throw new Error('Invalid offer status');
  }
  if (offer.status === 'delivered') {
    throw new Error('This offer is already delivered and cannot be moved back');
  }
  // Same one-step-at-a-time rule as the live RPC: committed ->
  // in transit -> delivered, no skipping.
  if (offer.status === 'committed' && status !== 'in_transit') {
    throw new Error('Offer must go through in transit first');
  }
  if (offer.status === 'in_transit' && status !== 'delivered') {
    throw new Error('Offer is already in transit');
  }
  // Same closed-need rule as the live RPC: the need is checked
  // BEFORE the offer changes, so a closed need's offer cannot move.
  const need = loadDemoNeeds().find((n) => n.id === offer.need_id);
  if (need && need.status === 'closed') {
    throw new Error('This need is closed');
  }
  offer.status = status;
  saveDemoOffers(offers);
  if (!need) return;
  const needOffers = offers.filter((o) => o.need_id === offer.need_id);
  const needs = loadDemoNeeds().map((n) =>
    n.id === offer.need_id ? { ...n, status: recomputeNeedStatus(n, needOffers) } : n,
  );
  saveDemoNeeds(needs);
}

// Same rule as the update_offer_status RPC: the need is delivered only
// when the delivered quantity covers it, and it stays open while any
// quantity is still uncommitted.
// Exported so Admin Reopen can use the same rule instead of blindly
// writing 'open' (BUG-V33): a fully delivered + verified need reopened
// must come back as 'delivered', not 'open'.
// A disputed offer is relief that never arrived: it counts neither as
// delivered nor as committed. Before this, a need whose only delivery
// was disputed stayed 'delivered' — stranded, with no reopen or
// top-up path — because the disputed offer still counted in both sums.
export function recomputeNeedStatus(need: Need, offers: Offer[]): NeedStatus {
  if (need.status === 'closed') return 'closed';
  const effective = offers.filter((o) => !o.dispute_reason);
  const deliveredQty = effective
    .filter((o) => o.status === 'delivered')
    .reduce((sum, o) => sum + o.quantity, 0);
  const totalQty = effective.reduce((sum, o) => sum + o.quantity, 0);
  if (deliveredQty >= need.quantity) return 'delivered';
  if (totalQty >= need.quantity && effective.some((o) => o.status === 'in_transit')) {
    return 'in_transit';
  }
  if (totalQty >= need.quantity) return 'committed';
  return 'open';
}

// The poster confirms ONE delivered offer (migrate-v05). The need gets
// verified=true only when EVERY offer on it is confirmed — one NGO's
// confirmed delivery never verifies another NGO's share.
export async function confirmOffer(offerId: string, profile: Profile): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('confirm_offer', { p_offer_id: offerId });
    if (error) throw new Error(error.message);
    return;
  }
  // Demo parity with the live RPC: poster-only, delivered-only, and a
  // disputed offer cannot be confirmed until the dispute is cleared.
  const offers = loadDemoOffers();
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) throw new Error('Offer not found');
  const need = loadDemoNeeds().find((n) => n.id === offer.need_id);
  if (!need) throw new Error('Need not found');
  if (need.posted_by !== profile.id) {
    throw new Error('Only the community member who posted this need can confirm delivery');
  }
  if (offer.status !== 'delivered') {
    throw new Error('This offer has not been delivered yet');
  }
  if (offer.confirmed) {
    throw new Error('This offer is already confirmed');
  }
  if (offer.dispute_reason) {
    throw new Error('This offer is disputed — ask the admin to clear the dispute first');
  }
  offer.confirmed = true;
  saveDemoOffers(offers);
  const needOffers = offers.filter((o) => o.need_id === offer.need_id);
  if (needOffers.length > 0 && needOffers.every((o) => o.confirmed)) {
    const needs = loadDemoNeeds().map((n) => (n.id === need.id ? { ...n, verified: true } : n));
    saveDemoNeeds(needs);
  }
}

// The poster reports a delivered offer that never arrived
// (migrate-v05). Only a delivered, not-yet-confirmed offer can be
// disputed, and the reason must say what was missing.
export async function disputeOffer(offerId: string, reason: string, profile: Profile): Promise<void> {
  const trimmed = reason.trim();
  if (!trimmed) {
    throw new Error('Please say what was not received');
  }
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('dispute_offer', {
      p_offer_id: offerId,
      p_reason: trimmed,
    });
    if (error) throw new Error(error.message);
    return;
  }
  // Demo parity with the live RPC.
  const offers = loadDemoOffers();
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) throw new Error('Offer not found');
  const need = loadDemoNeeds().find((n) => n.id === offer.need_id);
  if (!need) throw new Error('Need not found');
  if (need.posted_by !== profile.id) {
    throw new Error('Only the community member who posted this need can report a missing delivery');
  }
  if (offer.status !== 'delivered') {
    throw new Error('Only a delivered offer can be disputed');
  }
  if (offer.confirmed) {
    throw new Error('This offer is already confirmed and cannot be disputed');
  }
  offer.dispute_reason = trimmed;
  saveDemoOffers(offers);
  // A dispute reopens the need: the disputed quantity is still needed,
  // so the status recomputes with the disputed offer excluded — a need
  // whose only delivery was disputed goes back to Open with its full
  // quantity still needed, and the top-up commit button comes back.
  // Same recompute the live dispute_offer RPC does (migrate-v12).
  const needOffers = offers.filter((o) => o.need_id === offer.need_id);
  const needs = loadDemoNeeds().map((n) =>
    n.id === need.id ? { ...n, status: recomputeNeedStatus(n, needOffers) } : n,
  );
  saveDemoNeeds(needs);
}

// An admin clears a dispute so the poster can confirm or re-dispute
// the offer. Live, the clear_dispute RPC (migrate-v12) clears it and
// recomputes the need status — clearing the dispute on a need that a
// dispute had reopened restores 'delivered', because the delivery
// stands again. A plain update cannot do that: confirm_offer never
// touches the need status, so without the recompute the need would sit
// at 'open' even after the poster confirms. Demo mode checks the role
// here instead and recomputes with the same helper.
export async function clearDispute(offerId: string, profile: Profile): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('clear_dispute', { p_offer_id: offerId });
    if (error) throw new Error(error.message);
    return;
  }
  if (profile.role !== 'admin') {
    throw new Error('Only an admin can clear a dispute.');
  }
  const offers = loadDemoOffers();
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) throw new Error('Offer not found');
  offer.dispute_reason = null;
  saveDemoOffers(offers);
  const needOffers = offers.filter((o) => o.need_id === offer.need_id);
  const needs = loadDemoNeeds().map((n) =>
    n.id === offer.need_id ? { ...n, status: recomputeNeedStatus(n, needOffers) } : n,
  );
  saveDemoNeeds(needs);
}

// Admin delete (migrate-v11, bug 44): an admin deletes a wrong need
// (with all its offers) or a single wrong offer. Live, the RPCs check
// is_admin() server-side; demo mode checks the role here instead.
export async function deleteNeed(needId: string, profile: Profile): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('delete_need', { p_need_id: needId });
    if (error) throw new Error(error.message);
    return;
  }
  if (profile.role !== 'admin') {
    throw new Error('Only an admin can delete a need.');
  }
  saveDemoOffers(loadDemoOffers().filter((o) => o.need_id !== needId));
  saveDemoNeeds(loadDemoNeeds().filter((n) => n.id !== needId));
  // Volunteer joins pointing at the deleted need would dangle (demo
  // joins live in their own store) — drop them with the need.
  try {
    const raw = localStorage.getItem('rl_demo_need_volunteers');
    if (raw) {
      const joins = (JSON.parse(raw) as { need_id: string }[]).filter(
        (j) => j.need_id !== needId,
      );
      localStorage.setItem('rl_demo_need_volunteers', JSON.stringify(joins));
    }
  } catch {
    // A dangling join is harmless — the page joins volunteers by need id.
  }
}

export async function deleteOffer(offerId: string, profile: Profile): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('delete_offer', { p_offer_id: offerId });
    if (error) throw new Error(error.message);
    return;
  }
  if (profile.role !== 'admin') {
    throw new Error('Only an admin can delete an offer.');
  }
  const offers = loadDemoOffers();
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) throw new Error('Offer not found');
  const remaining = offers.filter((o) => o.id !== offerId);
  saveDemoOffers(remaining);
  // Recompute the need's status from the offers that remain — the same
  // rule Admin Reopen uses. Deleting the only offer on a committed need
  // puts it back to Open, never a stale status.
  const needs = loadDemoNeeds().map((n) =>
    n.id === offer.need_id
      ? { ...n, status: recomputeNeedStatus(n, remaining.filter((o) => o.need_id === n.id)) }
      : n,
  );
  saveDemoNeeds(needs);
}

// Read one profile for the public profile view (/profile/:id). Live,
// the "read profiles" policy lets any logged-in user read any row.
// Demo mode reads the seed demo accounts (plus the current session
// profile, which is where a demo-mode edit is stored).
export async function fetchProfileById(id: string): Promise<Profile | null> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return null;
    return data as Profile;
  }
  try {
    const raw = localStorage.getItem(LS_SESSION);
    if (raw) {
      const session = JSON.parse(raw) as Profile;
      if (session.id === id) return session;
    }
  } catch {
    // no demo session stored
  }
  // An edited profile survives logout in the demo-profiles store.
  return getDemoProfile(id) ?? DEMO_PROFILES.find((p) => p.id === id) ?? null;
}

// Profile privacy (friend's report, bug 41): a profile's phone and email
// are shown in full only to the owner, an admin, or someone who committed
// relief to one of that person's needs. Everyone else sees masked contact.
// Note the "read profiles" policy (migrate-v06) still returns the full row
// to any logged-in user, so this is presentation-layer masking — a
// determined caller could still read the row through the API; the UI never
// shows it unmasked. No migration was invented for this fix.
export function maskPhone(phone: string): string {
  if (phone.length <= 4) return '•'.repeat(phone.length);
  return phone.slice(0, 4) + '•'.repeat(phone.length - 4);
}

export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return `${email.slice(0, 1) || ''}•••`;
  const domain = email.slice(at + 1);
  const lastDot = domain.lastIndexOf('.');
  const tld = lastDot >= 0 ? domain.slice(lastDot + 1) : domain;
  return `${email[0]}•••@•••.${tld}`;
}

// Has the viewer committed relief to a need posted by the owner?
// Live: the "read offers" policy lets any logged-in user read offers, so
// a targeted needs+offers query answers this. Demo: the seed store.
// Every OfferStatus (committed / in_transit / delivered) is post-commit,
// so any offer by the viewer on the owner's need counts.
export async function hasCommittedToOwner(viewerId: string, ownerId: string): Promise<boolean> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('needs')
      .select('id, offers(offered_by)')
      .eq('posted_by', ownerId);
    if (error) throw new Error(error.message);
    return ((data ?? []) as { offers?: { offered_by: string }[] }[]).some((n) =>
      (n.offers ?? []).some((o) => o.offered_by === viewerId),
    );
  }
  const ownerNeedIds = new Set(
    loadDemoNeeds()
      .filter((n) => n.posted_by === ownerId)
      .map((n) => n.id),
  );
  return loadDemoOffers().some((o) => o.offered_by === viewerId && ownerNeedIds.has(o.need_id));
}

export interface ProfilePatch {
  name?: string;
  org_name?: string | null;
  phone?: string | null;
  district?: string | null;
  about?: string | null;
  avatar_url?: string | null;
}

// Save the /profile form. Only the five editable fields travel — the
// role never changes here (the live "update own profile" policy
// enforces the same rule on the server).
// Contact numbers: Bangladesh mobile, 11 digits, "01" + [3-9] + 8 digits.
// People type dashes and spaces ("01712-345678", "01712 345678"), so
// those are stripped before the check, and a leading country prefix
// ("+880" or "880") is replaced with "0" — the stored value is always
// the plain 11 digits. An empty phone stays allowed here — the post /
// commit gate enforces it before any action. Returns the value to store
// (null when empty), and throws before anything is saved when the number
// is invalid.
const BD_MOBILE_RE = /^01[3-9]\d{8}$/;

function validatePhone(phone: string | null | undefined): string | null {
  if (phone == null) return null;
  let digits = phone.replace(/[\s-]/g, '');
  if (digits === '') return null;
  if (digits.startsWith('+880')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('880')) digits = '0' + digits.slice(3);
  if (!BD_MOBILE_RE.test(digits)) {
    throw new Error('Enter a valid Bangladeshi mobile number, e.g. 01712-345678.');
  }
  return digits;
}

export async function updateProfile(profileId: string, patch: ProfilePatch): Promise<Profile> {
  // Validate the phone before touching either store, so a bad number is
  // rejected identically in live and demo mode and nothing is saved.
  const normalizedPatch = { ...patch };
  if ('phone' in patch) {
    normalizedPatch.phone = validatePhone(patch.phone);
  }
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('profiles')
      .update(normalizedPatch)
      .eq('id', profileId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Profile;
  }
  // Demo mode: the session profile is the stored copy, and the edit is
  // also written to the demo-profiles store so it survives logout.
  const raw = localStorage.getItem(LS_SESSION);
  if (!raw) throw new Error('Not signed in');
  const current = JSON.parse(raw) as Profile;
  if (current.id !== profileId) {
    throw new Error('You can only edit your own profile.');
  }
  const updated = { ...current, ...normalizedPatch };
  localStorage.setItem(LS_SESSION, JSON.stringify(updated));
  saveDemoProfile(updated);
  return updated;
}

// Profile photo upload (migrate-v07: profiles.avatar_url + the public
// "profile-photos" storage bucket). Live and demo paths share the same
// validation; only the storage differs.
const AVATAR_BUCKET = 'profile-photos';
// Live limit: 2 MB. Demo mode stores a data URL in localStorage, so
// its cap is lower (500 KB) — localStorage is only ~5 MB.
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const DEMO_MAX_AVATAR_BYTES = 500 * 1024;

function validateAvatarFile(file: File, maxBytes: number): void {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (JPG, PNG, or similar).');
  }
  if (file.size > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(maxBytes < 1024 * 1024 ? 1 : 0);
    throw new Error(`Photo must be ${mb} MB or smaller.`);
  }
}

function avatarExtension(file: File): string {
  const fromType = file.type.split('/')[1]?.toLowerCase().replace('jpeg', 'jpg');
  if (fromType && /^[a-z0-9]+$/.test(fromType)) return fromType;
  const fromName = file.name.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]+$/.test(fromName)) return fromName;
  return 'jpg';
}

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Could not read the photo.'));
    reader.readAsDataURL(file);
  });
}

// Upload a profile photo for the signed-in user and save its public
// URL on the profile. Live: one object per user, upserted at
// <userId>/avatar.<ext> (the storage policy only allows the owner to
// write there). Demo: the image is stored as a data URL in the
// demo-profiles store, so it survives logout like other edits.
export async function uploadProfilePhoto(profileId: string, file: File): Promise<Profile> {
  if (isSupabaseConfigured && supabase) {
    validateAvatarFile(file, MAX_AVATAR_BYTES);
    const path = `${profileId}/avatar.${avatarExtension(file)}`;
    const { error } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(path, file, { upsert: true, contentType: file.type });
    if (error) throw new Error(error.message);
    const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
    // Cache-bust so a replaced photo shows immediately.
    return updateProfile(profileId, { avatar_url: `${data.publicUrl}?v=${Date.now()}` });
  }
  validateAvatarFile(file, DEMO_MAX_AVATAR_BYTES);
  const dataUrl = await readFileAsDataURL(file);
  return updateProfile(profileId, { avatar_url: dataUrl });
}

// Remove the profile photo: delete the stored object (best effort —
// the extension may have changed between uploads, so list first) and
// clear the URL. Demo mode just clears the stored data URL.
export async function removeProfilePhoto(profileId: string): Promise<Profile> {
  if (isSupabaseConfigured && supabase) {
    const { data } = await supabase.storage.from(AVATAR_BUCKET).list(profileId);
    if (data && data.length > 0) {
      await supabase.storage
        .from(AVATAR_BUCKET)
        .remove(data.map((f) => `${profileId}/${f.name}`));
    }
    return updateProfile(profileId, { avatar_url: null });
  }
  return updateProfile(profileId, { avatar_url: null });
}

export async function updateNeedStatus(needId: string, status: NeedStatus): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.from('needs').update({ status }).eq('id', needId);
    if (error) throw new Error(error.message);
    return;
  }
  const needs = loadDemoNeeds().map((n) => (n.id === needId ? { ...n, status } : n));
  saveDemoNeeds(needs);
}

export interface ImpactStats {
  areasAffected: number;
  familiesAffected: number;
  needsOpen: number;
  needsMatched: number;
  needsDelivered: number;
  activeNgos: number;
}

// Stats are computed from the loaded data, not stored.
export function computeStats(areas: Area[], needs: Need[], offers: Offer[]): ImpactStats {
  const familiesAffected = areas.reduce((sum, a) => sum + a.families_affected, 0);
  const needsOpen = needs.filter((n) => n.status === 'open').length;
  // Non-overlapping headline buckets (friend report 14:47): "Matched"
  // used to count committed + in_transit + DELIVERED, so the headline
  // read "9 open + 7 matched + 3 delivered = 19 vs 16 needs" — the
  // Delivered bucket was counted twice. Now Matched counts only
  // committed + in_transit, so Open + Matched + Delivered sums exactly
  // to the needs on the board (closed needs sit outside all three).
  // The public_stats RPC in supabase/rpc.sql uses the same rule — keep
  // the two in sync; the live RPC still needs re-running after this.
  const needsMatched = needs.filter(
    (n) => n.status === 'committed' || n.status === 'in_transit',
  ).length;
  // Delivered: fully delivered, or delivered and then closed by an admin
  // after the community verified it (BUG-V24). Same rule as the
  // public_stats RPC in supabase/rpc.sql — keep the two in sync, so the
  // Landing page (RPC), the Dashboard and the Impact page can never
  // disagree on this number.
  const needsDelivered = needs.filter(
    (n) => n.status === 'delivered' || (n.status === 'closed' && n.verified === true),
  ).length;
  const activeNgos = new Set(offers.map((o) => o.org_name)).size;
  return {
    areasAffected: areas.length,
    familiesAffected,
    needsOpen,
    needsMatched,
    needsDelivered,
    activeNgos,
  };
}

// Landing-page numbers. Live mode asks the public_stats RPC, which needs
// no login and exposes no profile rows; demo mode computes the same
// numbers from the local seed data.
export async function fetchImpactStats(): Promise<ImpactStats> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('public_stats');
    if (error) throw new Error(error.message);
    return data as ImpactStats;
  }
  return computeStats(loadDemoAreas(), loadDemoNeeds(), loadDemoOffers());
}

export async function fetchAllOffers(): Promise<Offer[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('offers')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as Offer[];
  }
  return loadDemoOffers();
}
