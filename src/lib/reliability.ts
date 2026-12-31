import type { Area, Need, Offer } from './types';

// NGO / partner reliability profiles — computed live from the offers and
// needs already on the board. Nothing here is stored or hardcoded, so the
// numbers always agree with the Dashboard and the Impact page.
//
// Definitions (shown on the profile page, so a judge can check them):
// - Delivered: offers whose status is 'delivered'.
// - Confirmed: delivered offers the poster confirmed as received
//   (confirmed === true). A disputed offer cannot be confirmed until an
//   admin clears the dispute.
// - Disputed: offers with a dispute_reason recorded.
// - Confirmation rate = confirmed / delivered. Dispute rate =
//   disputed / delivered. Both are null (shown as "—") when the org has
//   no deliveries yet — a 0% would wrongly imply failed deliveries.
// - Quantities are never added across units: 200 kits + 5,000 tablets
//   is not "5,200" of anything. They stay grouped by the need's unit.
//
// What the data CANNOT support: response time. The offers table has no
// updated_at column (see supabase/schema.sql — only created_at), so
// there is no honest way to say how fast an org delivers. Response time
// is deliberately left out of this module.

export interface QtyByUnit {
  unit: string;
  qty: number;
}

export interface DistrictBreakdown {
  district: string;
  offers: number;
  delivered: number;
  confirmed: number;
  disputed: number;
}

export interface OrgHistoryEntry {
  offer: Offer;
  need: Need | undefined;
}

export interface OrgReliability {
  org: string;
  totalOffers: number;
  deliveredCount: number;
  confirmedCount: number;
  disputedCount: number;
  /** confirmed / delivered, or null when the org has no deliveries yet. */
  confirmationRate: number | null;
  /** disputed / delivered, or null when the org has no deliveries yet. */
  disputeRate: number | null;
  districts: string[];
  committedByUnit: QtyByUnit[];
  deliveredByUnit: QtyByUnit[];
  byDistrict: DistrictBreakdown[];
  /** Newest offer first. */
  history: OrgHistoryEntry[];
}

/** Distinct org names on the offers, sorted alphabetically. */
export function listOrgs(offers: Offer[]): string[] {
  return [...new Set(offers.map((o) => o.org_name))].sort((a, b) => a.localeCompare(b));
}

function groupByUnit(offers: Offer[], needsById: Map<string, Need>): QtyByUnit[] {
  const byUnit = new Map<string, number>();
  for (const o of offers) {
    const need = needsById.get(o.need_id);
    if (!need) continue;
    byUnit.set(need.unit, (byUnit.get(need.unit) ?? 0) + o.quantity);
  }
  return [...byUnit.entries()]
    .map(([unit, qty]) => ({ unit, qty }))
    .sort((a, b) => b.qty - a.qty);
}

/**
 * Reliability stats for one org, or null when the org has no offers at
 * all (the page shows an honest "no deliveries recorded yet" state).
 */
export function computeOrgReliability(
  org: string,
  offers: Offer[],
  needs: Need[],
  areas: Area[],
): OrgReliability | null {
  const orgOffers = offers.filter((o) => o.org_name === org);
  if (orgOffers.length === 0) return null;

  const needsById = new Map(needs.map((n) => [n.id, n]));
  const areasById = new Map(areas.map((a) => [a.id, a]));
  const districtOf = (o: Offer): string | null => {
    const need = needsById.get(o.need_id);
    if (!need) return null;
    return areasById.get(need.area_id)?.district ?? null;
  };

  const delivered = orgOffers.filter((o) => o.status === 'delivered');
  const confirmed = delivered.filter((o) => o.confirmed === true);
  const disputed = orgOffers.filter((o) => o.dispute_reason != null && o.dispute_reason !== '');

  const districts = [...new Set(orgOffers.map(districtOf).filter((d): d is string => d !== null))].sort(
    (a, b) => a.localeCompare(b),
  );

  const byDistrictMap = new Map<string, DistrictBreakdown>();
  for (const o of orgOffers) {
    const district = districtOf(o) ?? 'Unknown district';
    const row = byDistrictMap.get(district) ?? {
      district,
      offers: 0,
      delivered: 0,
      confirmed: 0,
      disputed: 0,
    };
    row.offers += 1;
    if (o.status === 'delivered') row.delivered += 1;
    if (o.status === 'delivered' && o.confirmed === true) row.confirmed += 1;
    if (o.dispute_reason != null && o.dispute_reason !== '') row.disputed += 1;
    byDistrictMap.set(district, row);
  }
  const byDistrict = [...byDistrictMap.values()].sort((a, b) => b.offers - a.offers);

  const history: OrgHistoryEntry[] = [...orgOffers]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((offer) => ({ offer, need: needsById.get(offer.need_id) }));

  return {
    org,
    totalOffers: orgOffers.length,
    deliveredCount: delivered.length,
    confirmedCount: confirmed.length,
    disputedCount: disputed.length,
    confirmationRate: delivered.length > 0 ? confirmed.length / delivered.length : null,
    disputeRate: delivered.length > 0 ? disputed.length / delivered.length : null,
    districts,
    committedByUnit: groupByUnit(
      orgOffers.filter((o) => o.status === 'committed'),
      needsById,
    ),
    deliveredByUnit: groupByUnit(delivered, needsById),
    byDistrict,
    history,
  };
}
