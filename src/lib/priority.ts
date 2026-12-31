import type { Area, Need } from './types';
import { areaLabel } from './types';

// Smart Relief Priority Engine — rule-based, no AI API needed.
// A need scores higher when its area is more severe, the need is more
// urgent, and more families are affected. The dashboard shows the top 3.

const SEVERITY_W = { critical: 3, high: 2, moderate: 1 } as const;
const URGENCY_W = { urgent: 3, high: 2, normal: 1 } as const;

export function priorityScore(need: Need, area?: Area): number {
  const sev = SEVERITY_W[area?.severity ?? 'moderate'];
  const urg = URGENCY_W[need.urgency];
  const families = Math.min((area?.families_affected ?? 0) / 1000, 12);
  return sev * 10 + urg * 5 + families;
}

export function priorityReason(need: Need, area?: Area): string {
  const parts: string[] = [];
  if (area?.severity === 'critical') parts.push('critical area');
  else if (area?.severity === 'high') parts.push('high-severity area');
  if (need.urgency === 'urgent') parts.push('urgent need');
  if (area) parts.push(`${area.families_affected.toLocaleString()} families affected`);
  return parts.join(' · ');
}

export interface RankedNeed {
  need: Need;
  score: number;
  reason: string;
}

export function topPriorities(needs: Need[], areas: Area[], count = 3): RankedNeed[] {
  // A need only counts as urgent while something is still needed: a
  // fully covered need can sit in the database with status 'open'
  // (e.g. after an admin reopen), and must never top the urgent list.
  return needs
    .filter((n) => n.status === 'open' && remainingQty(n) > 0)
    .map((n) => {
      const area = areas.find((a) => a.id === n.area_id);
      return { need: n, score: priorityScore(n, area), reason: priorityReason(n, area) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}

// How much of a need is already covered by committed offers.
// A disputed offer is relief that never arrived — it must NOT count
// as covered. Before this, a need whose only delivery was disputed
// still showed 0 still needed ("fully covered") and could never be
// topped up, even though nothing arrived.
export function remainingQty(need: Need): number {
  const committed = (need.offers ?? [])
    .filter((o) => !o.dispute_reason)
    .reduce((sum, o) => sum + o.quantity, 0);
  return Math.max(0, need.quantity - committed);
}

// Coverage for one area: share of needs with committed relief.
// A need counts as covered when it is matched (committed / in transit /
// delivered) OR when it was delivered and then closed by an admin:
// confirm_delivery only sets verified=true once the need is fully
// delivered, so closed + verified means the relief arrived and the need
// was closed afterwards. A closed need that was never delivered
// (verified=false) is NOT covered — closing it did not fulfil it.
export function areaCoverage(
  areaId: string,
  needs: Need[],
): { total: number; matched: number; pct: number } {
  const list = needs.filter((n) => n.area_id === areaId);
  const matched = list.filter(
    (n) =>
      n.status === 'committed' ||
      n.status === 'in_transit' ||
      n.status === 'delivered' ||
      (n.status === 'closed' && n.verified === true),
  ).length;
  return {
    total: list.length,
    matched,
    pct: list.length ? Math.round((matched / list.length) * 100) : 0,
  };
}

export interface AreaCoverageEntry {
  area: Area;
  total: number;
  matched: number;
  pct: number;
}

// Least-covered areas first. Coverage alone is not enough: several areas
// can share 0%, and a plain sort by % with a top-3 cut then picks
// whichever areas the fetch order (families_affected desc) happens to
// put first — a moderate area with 1 unmet need can push out a critical
// area with the most unmet needs. So ties break by severity (critical
// first), then by most unmatched needs. The final label tie-break keeps
// the order deterministic instead of depending on fetch order.
export function leastCoveredAreas(
  areas: Area[],
  needs: Need[],
  count = 3,
): AreaCoverageEntry[] {
  return areas
    .map((a) => ({ area: a, ...areaCoverage(a.id, needs) }))
    .filter((c) => c.total > 0)
    .sort(
      (a, b) =>
        a.pct - b.pct ||
        SEVERITY_W[b.area.severity] - SEVERITY_W[a.area.severity] ||
        (b.total - b.matched) - (a.total - a.matched) ||
        areaLabel(a.area).localeCompare(areaLabel(b.area)),
    )
    .slice(0, count);
}

// When a need is already fully covered, point the donor at the most
// underserved open need in the same category instead.
export function suggestAlternative(
  needs: Need[],
  category: Need['category'],
  excludeId: string,
): Need | null {
  const open = needs.filter(
    (n) => n.id !== excludeId && n.category === category && n.status === 'open',
  );
  if (open.length === 0) return null;
  return open.sort((a, b) => remainingQty(b) / b.quantity - remainingQty(a) / a.quantity)[0];
}
