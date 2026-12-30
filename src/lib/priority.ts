import type { Area, Need } from './types';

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
  return needs
    .filter((n) => n.status === 'open')
    .map((n) => {
      const area = areas.find((a) => a.id === n.area_id);
      return { need: n, score: priorityScore(n, area), reason: priorityReason(n, area) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}

// How much of a need is already covered by committed offers.
export function remainingQty(need: Need): number {
  const committed = (need.offers ?? []).reduce((sum, o) => sum + o.quantity, 0);
  return Math.max(0, need.quantity - committed);
}

// Coverage for one area: share of needs with committed relief.
// A closed need never counts as matched — closed is not fulfilled.
export function areaCoverage(
  areaId: string,
  needs: Need[],
): { total: number; matched: number; pct: number } {
  const list = needs.filter((n) => n.area_id === areaId);
  const matched = list.filter((n) =>
    n.status === 'committed' || n.status === 'in_transit' || n.status === 'delivered',
  ).length;
  return {
    total: list.length,
    matched,
    pct: list.length ? Math.round((matched / list.length) * 100) : 0,
  };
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
