import type { Area, Need, Offer, Profile } from './types';
import type { Volunteer, NeedVolunteer } from './volunteers';

// Synthetic demo data — the same data as supabase/seed.sql, used when no
// Supabase project is configured yet. Clearly labelled "Demo data" in the UI.

export const DEMO_AREAS: Area[] = [
  { id: 'area-feni', district: 'Feni', upazila: 'Sadar', village: null, disaster_type: 'flood', severity: 'critical', families_affected: 12000, water_level: '4.2 ft above danger level', lat: 23.0159, lng: 91.3976 },
  { id: 'area-noakhali', district: 'Noakhali', upazila: 'Begumganj', village: null, disaster_type: 'flood', severity: 'high', families_affected: 8000, water_level: '2.8 ft above danger level', lat: 22.9556, lng: 91.105 },
  { id: 'area-cumilla', district: 'Cumilla', upazila: 'Burichang', village: null, disaster_type: 'flood', severity: 'high', families_affected: 6500, water_level: '2.1 ft above danger level', lat: 23.5411, lng: 91.1266 },
  { id: 'area-sylhet', district: 'Sylhet', upazila: 'Companiganj', village: null, disaster_type: 'flood', severity: 'moderate', families_affected: 4000, water_level: '1.2 ft above danger level', lat: 25.1058, lng: 91.7333 },
  { id: 'area-kurigram', district: 'Kurigram', upazila: 'Sadar', village: null, disaster_type: 'flood', severity: 'moderate', families_affected: 5500, water_level: '1.5 ft above danger level', lat: 25.8057, lng: 89.6365 },
  { id: 'area-khulna', district: 'Khulna', upazila: 'Koyra', village: null, disaster_type: 'cyclone', severity: 'high', families_affected: 7000, water_level: null, lat: 22.8103, lng: 89.6295 },
  { id: 'area-naogaon', district: 'Naogaon', upazila: 'Sadar', village: null, disaster_type: 'cold_wave', severity: 'high', families_affected: 6500, water_level: null, lat: 24.8136, lng: 88.9318 },
];

export const DEMO_PROFILES: Profile[] = [
  { id: 'demo-admin', email: 'admin@relieflink.demo', name: 'ReliefLink Admin', role: 'admin', org_name: 'ReliefLink', phone: null, district: 'Dhaka', about: null },
  { id: 'demo-ngo', email: 'ngo@relieflink.demo', name: 'Feni Relief Foundation', role: 'ngo', org_name: 'Feni Relief Foundation', phone: null, district: 'Feni', about: null },
  { id: 'demo-ngo2', email: 'ngo2@relieflink.demo', name: 'Khulna Relief Foundation', role: 'ngo', org_name: 'Khulna Relief Foundation', phone: null, district: 'Khulna', about: null },
  { id: 'demo-community', email: 'community@relieflink.demo', name: 'Rahim Uddin', role: 'community', org_name: null, phone: null, district: 'Feni', about: null },
  { id: 'demo-donor', email: 'donor@relieflink.demo', name: 'Tanvir Hasan', role: 'donor', org_name: null, phone: null, district: 'Dhaka', about: null },
];

export const DEMO_ACCOUNTS: { email: string; password: string; profile: Profile }[] = [
  { email: 'admin@relieflink.demo', password: 'Admin@1234', profile: DEMO_PROFILES[0] },
  { email: 'ngo@relieflink.demo', password: 'Ngo@1234', profile: DEMO_PROFILES[1] },
  { email: 'ngo2@relieflink.demo', password: 'Ngo@1234', profile: DEMO_PROFILES[2] },
  { email: 'community@relieflink.demo', password: 'Community@1234', profile: DEMO_PROFILES[3] },
  { email: 'donor@relieflink.demo', password: 'Donor@1234', profile: DEMO_PROFILES[4] },
];

export const DEMO_NEEDS: Need[] = [
  { id: 'need-1', area_id: 'area-feni', posted_by: 'demo-community', category: 'food', item: 'Dry food packets', quantity: 500, unit: 'packets', urgency: 'urgent', status: 'open', created_at: '2026-12-30T08:10:00Z' },
  { id: 'need-2', area_id: 'area-feni', posted_by: 'demo-community', category: 'water', item: 'Clean drinking water', quantity: 1000, unit: 'litres', urgency: 'urgent', status: 'open', created_at: '2026-12-30T08:25:00Z' },
  { id: 'need-3', area_id: 'area-noakhali', posted_by: 'demo-community', category: 'medicine', item: 'Medicine kits (ORS, saline)', quantity: 200, unit: 'kits', urgency: 'high', status: 'committed', created_at: '2026-12-30T07:40:00Z' },
  { id: 'need-4', area_id: 'area-cumilla', posted_by: 'demo-community', category: 'shelter', item: 'Tents / shelter', quantity: 50, unit: 'tents', urgency: 'high', status: 'open', created_at: '2026-12-30T09:05:00Z' },
  { id: 'need-5', area_id: 'area-sylhet', posted_by: 'demo-community', category: 'boat', item: 'Rescue boats', quantity: 5, unit: 'boats', urgency: 'urgent', status: 'in_transit', created_at: '2026-12-30T06:55:00Z' },
  { id: 'need-6', area_id: 'area-kurigram', posted_by: 'demo-community', category: 'food', item: 'Baby food', quantity: 100, unit: 'packets', urgency: 'normal', status: 'open', created_at: '2026-12-30T09:40:00Z' },
  { id: 'need-7', area_id: 'area-khulna', posted_by: 'demo-community', category: 'shelter', item: 'Roofing tin sheets', quantity: 200, unit: 'sheets', urgency: 'high', status: 'open', created_at: '2026-12-30T10:15:00Z' },
  { id: 'need-8', area_id: 'area-khulna', posted_by: 'demo-community', category: 'water', item: 'Drinking water', quantity: 800, unit: 'litres', urgency: 'high', status: 'open', created_at: '2026-12-30T10:20:00Z' },
  { id: 'need-9', area_id: 'area-feni', posted_by: 'demo-community', category: 'food', item: 'Cooking oil + rice', quantity: 300, unit: 'kg', urgency: 'high', status: 'open', created_at: '2026-12-30T11:00:00Z' },
  { id: 'need-10', area_id: 'area-noakhali', posted_by: 'demo-community', category: 'water', item: 'Water purification tablets', quantity: 5000, unit: 'tablets', urgency: 'high', status: 'committed', created_at: '2026-12-30T07:55:00Z' },
  { id: 'need-11', area_id: 'area-cumilla', posted_by: 'demo-community', category: 'clothes', item: 'Clothes', quantity: 300, unit: 'sets', urgency: 'normal', status: 'delivered', verified: true, created_at: '2026-12-29T16:30:00Z' },
  { id: 'need-12', area_id: 'area-naogaon', posted_by: 'demo-community', category: 'clothes', item: 'Blankets', quantity: 2000, unit: 'pieces', urgency: 'urgent', status: 'open', created_at: '2026-12-30T12:00:00Z' },
  { id: 'need-13', area_id: 'area-naogaon', posted_by: 'demo-community', category: 'clothes', item: 'Warm clothes for children', quantity: 500, unit: 'sets', urgency: 'high', status: 'open', created_at: '2026-12-30T12:20:00Z' },
];

export const DEMO_OFFERS: Offer[] = [
  { id: 'offer-1', need_id: 'need-3', offered_by: 'demo-ngo', org_name: 'Feni Relief Foundation', quantity: 200, note: 'Medicine kits ready in Dhaka, departing tomorrow morning.', status: 'committed', created_at: '2026-12-30T09:30:00Z' },
  { id: 'offer-2', need_id: 'need-5', offered_by: 'demo-donor', org_name: 'Tanvir Hasan', quantity: 5, note: 'Boats on the way from Sylhet town.', status: 'in_transit', created_at: '2026-12-30T08:00:00Z' },
  { id: 'offer-3', need_id: 'need-10', offered_by: 'demo-ngo', org_name: 'Feni Relief Foundation', quantity: 5000, note: 'Tablets packed, truck loading now.', status: 'committed', created_at: '2026-12-30T09:45:00Z' },
  { id: 'offer-4', need_id: 'need-11', offered_by: 'demo-donor', org_name: 'Tanvir Hasan', quantity: 300, note: 'Delivered to Burichang shelter centre.', status: 'delivered', created_at: '2026-12-29T18:00:00Z' },
  { id: 'offer-5', need_id: 'need-12', offered_by: 'demo-ngo', org_name: 'Feni Relief Foundation', quantity: 500, note: 'Blankets collected in Dhaka, truck leaving tonight.', status: 'committed', created_at: '2026-12-30T13:00:00Z' },
];

// Demo volunteers (migrate-v09) — same people as the demo accounts
// where one exists (Rahim Uddin, Tanvir Hasan), plus two more in the
// seed districts, so the /volunteers list is never empty in demo mode.
export const DEMO_VOLUNTEERS: Volunteer[] = [
  { id: 'vol-1', user_id: 'demo-community', name: 'Rahim Uddin', phone: '01712345678', district: 'Feni', upazila: 'Sadar', skills: 'driving, first aid', available: true, created_at: '2026-12-30T08:00:00Z' },
  { id: 'vol-2', user_id: 'demo-donor', name: 'Tanvir Hasan', phone: '01812345678', district: 'Dhaka', upazila: 'Savar', skills: 'logistics, cooking', available: true, created_at: '2026-12-30T08:05:00Z' },
  { id: 'vol-3', user_id: 'vol-user-3', name: 'Arif Hossain', phone: '01912345678', district: 'Khulna', upazila: 'Koyra', skills: 'boat handling, swimming', available: true, created_at: '2026-12-30T08:10:00Z' },
  { id: 'vol-4', user_id: 'vol-user-4', name: 'Nasrin Akter', phone: '01612345678', district: 'Naogaon', upazila: 'Sadar', skills: 'first aid, distribution', available: false, created_at: '2026-12-30T08:15:00Z' },
];

// Seed joins: Rahim already joined the Feni dry-food need, Arif the
// Khulna roofing-tin need — so the "Joined" state is visible without
// clicking anything first.
export const DEMO_NEED_VOLUNTEERS: NeedVolunteer[] = [
  { id: 'nv-1', need_id: 'need-1', volunteer_id: 'vol-1', status: 'joined', created_at: '2026-12-30T09:00:00Z' },
  { id: 'nv-2', need_id: 'need-7', volunteer_id: 'vol-3', status: 'joined', created_at: '2026-12-30T09:05:00Z' },
];
