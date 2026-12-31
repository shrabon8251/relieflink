import { supabase, isSupabaseConfigured } from './supabase';
import { DEMO_VOLUNTEERS, DEMO_NEED_VOLUNTEERS } from './demoData';
import type { Profile } from './types';

// Volunteer system (migrate-v09). All volunteer data access lives here.
// Live Supabase when configured, otherwise the local demo store — the
// same split as src/lib/data.ts. One volunteer profile per user
// (volunteers.user_id is unique); a volunteer joins a need through a
// need_volunteers row, and the unique (need_id, volunteer_id) pair
// blocks joining the same need twice.

export interface Volunteer {
  id: string;
  user_id: string;
  name: string;
  phone: string;
  district: string;
  upazila: string;
  skills: string;
  available: boolean;
  created_at: string;
}

export interface NeedVolunteer {
  id: string;
  need_id: string;
  volunteer_id: string;
  status: 'joined' | 'left';
  created_at: string;
}

export interface VolunteerInput {
  name: string;
  phone: string;
  district: string;
  upazila: string;
  skills: string;
  available: boolean;
}

// Same phone rule as the profile form (data.ts validatePhone): a
// Bangladeshi mobile, 11 digits, "01" + [3-9] + 8 digits. Dashes and
// spaces are stripped, a leading "+880" / "880" is replaced with "0",
// and the stored value is always the plain 11 digits. Unlike the
// profile form, the phone is REQUIRED here — a volunteer must be
// reachable, or nobody can call them to a need.
const BD_MOBILE_RE = /^01[3-9]\d{8}$/;

export function normalizeVolunteerPhone(phone: string): string {
  let digits = phone.replace(/[\s-]/g, '');
  if (digits === '') {
    throw new Error('Add a contact number so NGOs can reach you, e.g. 01712-345678.');
  }
  if (digits.startsWith('+880')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('880')) digits = '0' + digits.slice(3);
  if (!BD_MOBILE_RE.test(digits)) {
    throw new Error('Enter a valid Bangladeshi mobile number, e.g. 01712-345678.');
  }
  return digits;
}

// Demo-mode stores mirror the rl_demo_profiles pattern in data.ts:
// the seed rows come from demoData, and anything the user creates or
// edits is overlaid in localStorage so it survives logout and refresh.
const LS_DEMO_VOLUNTEERS = 'rl_demo_volunteers';
const LS_DEMO_NEED_VOLUNTEERS = 'rl_demo_need_volunteers';

function loadDemoVolunteerOverlay(): Record<string, Volunteer> {
  try {
    const raw = localStorage.getItem(LS_DEMO_VOLUNTEERS);
    return raw ? (JSON.parse(raw) as Record<string, Volunteer>) : {};
  } catch {
    return {};
  }
}

function saveDemoVolunteerOverlay(map: Record<string, Volunteer>): void {
  try {
    localStorage.setItem(LS_DEMO_VOLUNTEERS, JSON.stringify(map));
  } catch {
    // Storage unavailable — the in-memory copy still works this session.
  }
}

function loadDemoVolunteers(): Volunteer[] {
  const overlay = loadDemoVolunteerOverlay();
  const byUser = new Map<string, Volunteer>();
  for (const v of DEMO_VOLUNTEERS) byUser.set(v.user_id, v);
  for (const v of Object.values(overlay)) byUser.set(v.user_id, v);
  return [...byUser.values()];
}

function loadDemoJoins(): NeedVolunteer[] {
  try {
    const raw = localStorage.getItem(LS_DEMO_NEED_VOLUNTEERS);
    const extra: NeedVolunteer[] = raw ? (JSON.parse(raw) as NeedVolunteer[]) : [];
    return [...DEMO_NEED_VOLUNTEERS, ...extra];
  } catch {
    return [...DEMO_NEED_VOLUNTEERS];
  }
}

function saveDemoJoin(join: NeedVolunteer): void {
  try {
    const raw = localStorage.getItem(LS_DEMO_NEED_VOLUNTEERS);
    const extra: NeedVolunteer[] = raw ? (JSON.parse(raw) as NeedVolunteer[]) : [];
    extra.push(join);
    localStorage.setItem(LS_DEMO_NEED_VOLUNTEERS, JSON.stringify(extra));
  } catch {
    // Storage unavailable — the join still shows this session.
  }
}

export async function fetchVolunteers(): Promise<Volunteer[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('volunteers')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as Volunteer[];
  }
  return loadDemoVolunteers().sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function fetchMyVolunteer(userId: string): Promise<Volunteer | null> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('volunteers')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as Volunteer | null) ?? null;
  }
  return loadDemoVolunteers().find((v) => v.user_id === userId) ?? null;
}

// Save (or update — a second save overwrites the same row, never a
// duplicate: live upserts on the unique user_id, demo overwrites the
// overlay entry keyed by user_id).
export async function saveVolunteer(profile: Profile, input: VolunteerInput): Promise<Volunteer> {
  const phone = normalizeVolunteerPhone(input.phone);
  const name = input.name.trim();
  if (!name) throw new Error('Add your name.');
  if (!input.district) throw new Error('Choose your district.');
  const row = {
    name,
    phone,
    district: input.district,
    upazila: input.upazila.trim(),
    skills: input.skills.trim(),
    available: input.available,
  };
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('volunteers')
      .upsert({ user_id: profile.id, ...row }, { onConflict: 'user_id' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Volunteer;
  }
  const existing = loadDemoVolunteers().find((v) => v.user_id === profile.id);
  const volunteer: Volunteer = {
    id: existing?.id ?? `vol-${Date.now()}`,
    user_id: profile.id,
    ...row,
    created_at: existing?.created_at ?? new Date().toISOString(),
  };
  const overlay = loadDemoVolunteerOverlay();
  overlay[profile.id] = volunteer;
  saveDemoVolunteerOverlay(overlay);
  return volunteer;
}

export async function fetchJoinsByVolunteer(volunteerId: string): Promise<NeedVolunteer[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('need_volunteers')
      .select('*')
      .eq('volunteer_id', volunteerId)
      .eq('status', 'joined')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as NeedVolunteer[];
  }
  return loadDemoJoins().filter((j) => j.volunteer_id === volunteerId && j.status === 'joined');
}

export async function fetchAllJoins(): Promise<NeedVolunteer[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('need_volunteers')
      .select('*')
      .eq('status', 'joined');
    if (error) throw new Error(error.message);
    return (data ?? []) as NeedVolunteer[];
  }
  return loadDemoJoins().filter((j) => j.status === 'joined');
}

// Join a need as a volunteer. Live, the unique (need_id, volunteer_id)
// pair rejects the second join with 23505 — that becomes the
// "Already joined" message instead of a raw database error. Demo mode
// checks the same rule locally first.
export async function joinNeed(needId: string, volunteerId: string): Promise<NeedVolunteer> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('need_volunteers')
      .insert({ need_id: needId, volunteer_id: volunteerId })
      .select()
      .single();
    if (error) {
      if (error.code === '23505') throw new Error('Already joined this need.');
      throw new Error(error.message);
    }
    return data as NeedVolunteer;
  }
  const joins = loadDemoJoins();
  if (joins.some((j) => j.need_id === needId && j.volunteer_id === volunteerId && j.status === 'joined')) {
    throw new Error('Already joined this need.');
  }
  const join: NeedVolunteer = {
    id: `nv-${Date.now()}`,
    need_id: needId,
    volunteer_id: volunteerId,
    status: 'joined',
    created_at: new Date().toISOString(),
  };
  saveDemoJoin(join);
  return join;
}
