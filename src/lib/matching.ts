import type { Area, Need, Offer } from './types';
import { CATEGORY_LABELS } from './types';

// Smart Match — "Recommended partners for this area".
// Rule-based only, no AI: a partner (NGO or donor) is recommended from
// what it has already DONE, so the ranking is explainable on screen.
// Only organisations with at least one offer are ranked; the top 3
// are shown. Mixed units are never summed into one number — delivered
// quantities are always shown per (category, unit), e.g.
// "300 sets delivered (Clothes)".
//
// Score = 10 x delivered offers in THIS district
//       +  3 x delivered offers in the categories this area needs
//       +  2 x all delivered offers by the partner
//       +  1 x offers (any status) from the last 30 days
// A delivered offer in this district that also matches a needed
// category counts in both of the first two terms on purpose — that is
// the strongest possible signal. Ties break by most deliveries
// overall, then most recent offer, then name, so the order is
// deterministic instead of depending on fetch order.

const IN_DISTRICT_W = 10;
const CATEGORY_W = 3;
const DELIVERED_W = 2;
const RECENT_W = 1;
const RECENT_DAYS = 30;

export interface DeliveredByCategory {
  category: Need['category'];
  unit: string;
  quantity: number;
}

export interface PartnerMatch {
  orgName: string;
  score: number;
  deliveredInDistrict: number;
  deliveredByCategory: DeliveredByCategory[];
  deliveredOverall: number;
  recentOffers: number;
  reasons: string[];
}

// The one-line rule disclosure shown above the panel.
export const MATCHING_RULES =
  'Ranked by past deliveries: in this district first, then in the categories this area needs, then total deliveries and recent activity.';

function isRecent(offer: Offer, now: number): boolean {
  const created = Date.parse(offer.created_at);
  if (Number.isNaN(created)) return false;
  return now - created <= RECENT_DAYS * 24 * 60 * 60 * 1000;
}

export function rankPartners(
  area: Area,
  allNeeds: Need[],
  areas: Area[],
  count = 3,
): PartnerMatch[] {
  const areaById = new Map(areas.map((a) => [a.id, a]));
  // The categories this area actually needs (its own needs only).
  const areaCategories = new Set(
    allNeeds.filter((n) => n.area_id === area.id).map((n) => n.category),
  );
  const now = Date.now();

  interface Acc {
    deliveredInDistrict: number;
    deliveredInCategories: number;
    byCategory: Map<string, DeliveredByCategory>;
    deliveredOverall: number;
    recentOffers: number;
    latestOfferAt: number;
  }
  const byOrg = new Map<string, Acc>();

  for (const need of allNeeds) {
    const needArea = need.area ?? areaById.get(need.area_id);
    for (const offer of need.offers ?? []) {
      let acc = byOrg.get(offer.org_name);
      if (!acc) {
        acc = {
          deliveredInDistrict: 0,
          deliveredInCategories: 0,
          byCategory: new Map(),
          deliveredOverall: 0,
          recentOffers: 0,
          latestOfferAt: 0,
        };
        byOrg.set(offer.org_name, acc);
      }
      const created = Date.parse(offer.created_at);
      if (!Number.isNaN(created) && created > acc.latestOfferAt) {
        acc.latestOfferAt = created;
      }
      if (isRecent(offer, now)) acc.recentOffers += 1;
      if (offer.status !== 'delivered') continue;
      acc.deliveredOverall += 1;
      if (needArea?.district === area.district) acc.deliveredInDistrict += 1;
      if (areaCategories.has(need.category)) {
        acc.deliveredInCategories += 1;
        const key = `${need.category}|${need.unit}`;
        const entry = acc.byCategory.get(key) ?? {
          category: need.category,
          unit: need.unit,
          quantity: 0,
        };
        entry.quantity += offer.quantity;
        acc.byCategory.set(key, entry);
      }
    }
  }

  return [...byOrg.entries()]
    .map(([orgName, acc]) => {
      const score =
        IN_DISTRICT_W * acc.deliveredInDistrict +
        CATEGORY_W * acc.deliveredInCategories +
        DELIVERED_W * acc.deliveredOverall +
        RECENT_W * acc.recentOffers;
      const reasons: string[] = [];
      reasons.push(
        acc.deliveredInDistrict > 0
          ? `${acc.deliveredInDistrict} ${acc.deliveredInDistrict === 1 ? 'delivery' : 'deliveries'} in ${area.district}`
          : `No deliveries in ${area.district} yet`,
      );
      for (const entry of acc.byCategory.values()) {
        reasons.push(
          `${entry.quantity.toLocaleString()} ${entry.unit} delivered (${CATEGORY_LABELS[entry.category]})`,
        );
      }
      reasons.push(
        `${acc.deliveredOverall} ${acc.deliveredOverall === 1 ? 'delivery' : 'deliveries'} completed overall`,
      );
      if (acc.recentOffers > 0) {
        reasons.push(
          `${acc.recentOffers} recent ${acc.recentOffers === 1 ? 'offer' : 'offers'}`,
        );
      }
      return {
        orgName,
        score,
        deliveredInDistrict: acc.deliveredInDistrict,
        deliveredByCategory: [...acc.byCategory.values()],
        deliveredOverall: acc.deliveredOverall,
        recentOffers: acc.recentOffers,
        reasons,
        latestOfferAt: acc.latestOfferAt,
      };
    })
    // A partner with no deliveries and no recent activity has nothing
    // to be recommended on — it never makes the list.
    .filter((m) => m.deliveredOverall > 0 || m.recentOffers > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.deliveredOverall - a.deliveredOverall ||
        b.latestOfferAt - a.latestOfferAt ||
        a.orgName.localeCompare(b.orgName),
    )
    .slice(0, count)
    .map(({ latestOfferAt: _latest, ...match }) => match);
}
