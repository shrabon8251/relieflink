import { supabase, isSupabaseConfigured } from './supabase';
import { DEMO_AREAS, DEMO_NEEDS, DEMO_OFFERS } from './demoData';
import type { Area, Need, Offer, NeedStatus, OfferStatus, Profile } from './types';

// All data access lives here. Live Supabase when configured,
// otherwise the local demo store (seed data in localStorage).

const LS_AREAS = 'rl_demo_areas';
const LS_NEEDS = 'rl_demo_needs';
const LS_OFFERS = 'rl_demo_offers';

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
}

export async function postNeed(input: NewNeedInput, profile: Profile): Promise<Need> {
  // Posting a need is a Community-only job (Docs §2, full doc §3). The live
  // database enforces the same rule (RLS "post own need"); checking here
  // gives a clear message instead of a raw 403, and covers demo mode, where
  // there is no RLS — without this, any role could post a need offline.
  if (profile.role !== 'community') {
    throw new Error('Only community accounts can post a need.');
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
  const orgName = profile.org_name ?? profile.name;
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
  const committed = loadDemoOffers()
    .filter((o) => o.need_id === input.need_id)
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
export function recomputeNeedStatus(need: Need, offers: Offer[]): NeedStatus {
  if (need.status === 'closed') return 'closed';
  const deliveredQty = offers
    .filter((o) => o.status === 'delivered')
    .reduce((sum, o) => sum + o.quantity, 0);
  const totalQty = offers.reduce((sum, o) => sum + o.quantity, 0);
  if (deliveredQty >= need.quantity) return 'delivered';
  if (totalQty >= need.quantity && offers.some((o) => o.status === 'in_transit')) {
    return 'in_transit';
  }
  if (totalQty >= need.quantity) return 'committed';
  return 'open';
}

export async function confirmDelivery(needId: string): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    // The RPC checks the caller posted the need, that the need itself is
    // fully delivered, and that at least one offer for it is delivered
    // before marking it verified.
    const { error } = await supabase.rpc('confirm_delivery', { p_need_id: needId });
    if (error) throw new Error(error.message);
    return;
  }
  // Demo parity with the live RPC: the need itself must be fully
  // delivered (status 'delivered'), not just have a delivered offer.
  const demoNeeds = loadDemoNeeds();
  const demoNeed = demoNeeds.find((n) => n.id === needId);
  if (!demoNeed) {
    throw new Error('Need not found');
  }
  if (demoNeed.status !== 'delivered') {
    throw new Error('Need is not fully delivered yet');
  }
  const hasDelivered = loadDemoOffers().some(
    (o) => o.need_id === needId && o.status === 'delivered',
  );
  if (!hasDelivered) {
    throw new Error('Nothing delivered yet — the NGO has not marked any offer as delivered.');
  }
  const needs = demoNeeds.map((n) => (n.id === needId ? { ...n, verified: true } : n));
  saveDemoNeeds(needs);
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
  const needsMatched = needs.filter(
    (n) =>
      n.status === 'committed' ||
      n.status === 'in_transit' ||
      n.status === 'delivered',
  ).length;
  const needsDelivered = needs.filter((n) => n.status === 'delivered').length;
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
