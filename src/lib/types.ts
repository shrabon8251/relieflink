export type Role = 'community' | 'ngo' | 'donor' | 'admin';
export type Severity = 'critical' | 'high' | 'moderate';
export type DisasterType = 'flood' | 'cyclone' | 'earthquake' | 'landslide' | 'drought' | 'cold_wave';
export type NeedCategory = 'food' | 'water' | 'medicine' | 'shelter' | 'boat' | 'clothes';
export type Urgency = 'urgent' | 'high' | 'normal';
export type NeedStatus = 'open' | 'committed' | 'in_transit' | 'delivered' | 'closed';
export type OfferStatus = 'committed' | 'in_transit' | 'delivered';

export interface Profile {
  id: string;
  email: string;
  name: string;
  role: Role;
  org_name: string | null;
  phone: string | null;
  district: string | null;
  // Short description of the NGO / community, edited on /profile.
  about: string | null;
  // Public URL of the profile photo (migrate-v07), or null when no
  // photo. The Avatar component falls back to a colored initial.
  avatar_url?: string | null;
}

export interface Area {
  id: string;
  district: string;
  upazila: string;
  village: string | null;
  disaster_type: DisasterType;
  severity: Severity;
  families_affected: number;
  water_level: string | null;
  lat: number;
  lng: number;
}

export function areaLabel(a: { district: string; upazila: string; village: string | null }): string {
  return `${a.district} — ${a.upazila}${a.village ? `, ${a.village}` : ''}`;
}

export interface Offer {
  id: string;
  need_id: string;
  offered_by: string;
  org_name: string;
  quantity: number;
  note: string | null;
  status: OfferStatus;
  // Per-offer delivery confirmation (migrate-v05): the poster confirms
  // each delivered offer separately; a dispute records why it never
  // arrived. Undefined on old rows = not confirmed, not disputed.
  confirmed?: boolean;
  dispute_reason?: string | null;
  created_at: string;
}

export interface Need {
  id: string;
  area_id: string;
  posted_by: string;
  category: NeedCategory;
  item: string;
  quantity: number;
  unit: string;
  urgency: Urgency;
  status: NeedStatus;
  verified?: boolean;
  // FairShare Anticipatory Mode (migrate-v10): true when an admin created
  // this need before a disaster arrived, from a stated basis — never from
  // a live forecast feed. Undefined on old rows = a real, confirmed need.
  is_predicted?: boolean;
  // Required when is_predicted is true: the stated basis (e.g. an FFWC
  // outlook or an admin estimate from a past flood in this district).
  predicted_basis?: string | null;
  created_at: string;
  area?: Area;
  offers?: Offer[];
  poster_name?: string;
}

export const CATEGORY_LABELS: Record<NeedCategory, string> = {
  food: 'Food',
  water: 'Water',
  medicine: 'Medicine',
  shelter: 'Shelter',
  boat: 'Boat / Rescue',
  clothes: 'Clothes',
};

export const STATUS_LABELS: Record<NeedStatus, string> = {
  open: 'Open',
  committed: 'Committed',
  in_transit: 'In transit',
  delivered: 'Delivered',
  closed: 'Closed',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  moderate: 'Moderate',
};

export const DISASTER_LABELS: Record<DisasterType, string> = {
  flood: 'Flood',
  cyclone: 'Cyclone',
  earthquake: 'Earthquake',
  landslide: 'Landslide',
  drought: 'Drought',
  cold_wave: 'Cold wave',
};
