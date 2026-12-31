import type { Area, Need, NeedCategory, Severity, Urgency } from './types';
import { areaCoverage, remainingQty } from './priority';

// FairShare allocation planner — rule-based, no AI API, no ML.
// An NGO states its stock; the engine greedily fills the highest-scored
// open needs first, so the same stock always covers the fairest set.
//
// NOTE — scorer implemented inline: src/lib/fairshare.ts does not exist
// yet (a parallel agent is writing it). This formula MUST match
// fairshare.ts exactly — same weights, same terms, same order — so the
// planner and the score display never disagree. When fairshare.ts lands,
// import fairShareScore / fairShareReason from there instead and delete
// the local copies below.

export interface StockInput {
  category: NeedCategory;
  quantity: number;
  unit: string;
  fromDistrict: string;
}

export interface PlanRow {
  need: Need;
  area: Area | undefined;
  allocated: number;
  score: number;
  reason: string;
}

export interface AreaBeforeAfter {
  area: Area;
  beforePct: number;
  afterPct: number;
  beforeMatched: number;
  afterMatched: number;
  total: number;
}

export interface EquitySummary {
  leastBeforePct: number;
  leastAfterPct: number;
  leastBeforeArea: string;
  leastAfterArea: string;
  familiesReached: number;
  totalAllocated: number;
  stockLeft: number;
}

export interface FairSharePlan {
  rows: PlanRow[];
  beforeAfter: AreaBeforeAfter[];
  equity: EquitySummary;
}

const SEVERITY_POINTS: Record<Severity | 'low', number> = {
  critical: 40,
  high: 30,
  moderate: 20,
  low: 10,
};
const URGENCY_POINTS: Record<Urgency, number> = { urgent: 20, high: 12, normal: 5 };

// Score = severity + urgency + families + still-needed share + age +
// uncovered-area bonus. Every term is visible in the reason string, so
// the ranking is explainable — never a black box.
export function fairShareScore(
  need: Need,
  area: Area | undefined,
  coverage: number, // 0..1 fraction of the area's needs already covered
  now: Date = new Date(),
): number {
  const sev = SEVERITY_POINTS[area?.severity ?? 'moderate'] ?? 10;
  const urg = URGENCY_POINTS[need.urgency];
  const families = Math.min(15, (area?.families_affected ?? 0) / 1000);
  const remaining = remainingQty(need);
  const remainingShare = need.quantity > 0 ? remaining / need.quantity : 0;
  const days = Math.max(
    0,
    Math.floor((now.getTime() - new Date(need.created_at).getTime()) / 86400000),
  );
  const age = Math.min(10, days);
  const uncovered = 10 * (1 - coverage);
  return sev + urg + families + 15 * remainingShare + age + uncovered;
}

export function fairShareReason(
  need: Need,
  area: Area | undefined,
  coverage: number, // 0..1
  now: Date = new Date(),
): string {
  const parts: string[] = [];
  parts.push(area?.severity === 'critical' ? 'critical area' : `${area?.severity ?? 'moderate'}-severity area`);
  parts.push(need.urgency === 'urgent' ? 'urgent need' : `${need.urgency} urgency`);
  if (area) parts.push(`${area.families_affected.toLocaleString()} families affected`);
  const remaining = remainingQty(need);
  const pct = need.quantity > 0 ? Math.round((remaining / need.quantity) * 100) : 0;
  parts.push(`${pct}% still needed`);
  const days = Math.max(
    0,
    Math.floor((now.getTime() - new Date(need.created_at).getTime()) / 86400000),
  );
  parts.push(days <= 0 ? 'posted today' : `unmet ${days} day${days === 1 ? '' : 's'}`);
  parts.push(`area ${Math.round(coverage * 100)}% covered`);
  return parts.join(' · ');
}

// Greedy plan: highest score first, min(remaining, stock left) per need.
// Never exceeds a need's remaining quantity or the total stock. Needs in
// other categories, non-open needs, and fully covered needs are never
// in the plan. `coverageByAreaId` maps area id -> covered fraction 0..1;
// an area missing from the map counts as 0% covered.
export function buildPlan(
  stock: StockInput,
  needs: Need[],
  areas: Area[],
  coverageByAreaId: Record<string, number>,
  now: Date = new Date(),
): FairSharePlan {
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const candidates = needs
    .filter((n) => n.status === 'open' && n.category === stock.category && remainingQty(n) > 0)
    .map((n) => {
      const area = areaById.get(n.area_id);
      const coverage = coverageByAreaId[n.area_id] ?? 0;
      return { need: n, area, score: fairShareScore(n, area, coverage, now) };
    })
    // Highest score first; ties break by most still needed, then by item
    // name, so the same input always builds the same plan.
    .sort(
      (a, b) =>
        b.score - a.score ||
        remainingQty(b.need) - remainingQty(a.need) ||
        a.need.item.localeCompare(b.need.item),
    );

  const rows: PlanRow[] = [];
  let stockLeft = Math.max(0, Math.floor(stock.quantity));
  for (const c of candidates) {
    if (stockLeft <= 0) break;
    const allocated = Math.min(remainingQty(c.need), stockLeft);
    if (allocated <= 0) continue;
    rows.push({
      need: c.need,
      area: c.area,
      allocated,
      score: c.score,
      reason: fairShareReason(c.need, c.area, coverageByAreaId[c.need.area_id] ?? 0, now),
    });
    stockLeft -= allocated;
  }

  const totalAllocated = rows.reduce((sum, r) => sum + r.allocated, 0);

  // "After" coverage: a need counts as matched once the plan fully covers
  // its remaining quantity (the commit will flip its status to committed);
  // a partially covered need stays open, exactly like the live partial
  // rule. Coverage uses the same definition as areaCoverage in priority.ts.
  const fullyCoveredIds = new Set(
    rows.filter((r) => r.allocated >= remainingQty(r.need)).map((r) => r.need.id),
  );
  const projectedNeeds = needs.map((n) =>
    fullyCoveredIds.has(n.id) ? { ...n, status: 'committed' as const } : n,
  );
  const beforeAfter: AreaBeforeAfter[] = areas
    .map((area) => {
      const before = areaCoverage(area.id, needs);
      const after = areaCoverage(area.id, projectedNeeds);
      return {
        area,
        beforePct: before.pct,
        afterPct: after.pct,
        beforeMatched: before.matched,
        afterMatched: after.matched,
        total: before.total,
      };
    })
    .filter((b) => b.total > 0)
    .sort((a, b) => a.beforePct - b.beforePct || a.area.district.localeCompare(b.area.district));

  const leastBefore = beforeAfter.reduce(
    (m, b) => (b.beforePct < m.beforePct ? b : m),
    beforeAfter[0] ?? { beforePct: 0, afterPct: 0, area: { district: '—' } as Area },
  );
  const leastAfter = beforeAfter.reduce(
    (m, b) => (b.afterPct < m.afterPct ? b : m),
    beforeAfter[0] ?? { beforePct: 0, afterPct: 0, area: { district: '—' } as Area },
  );
  // Each area counts once, even when the plan fully covers two of its
  // needs — families are people, not line items.
  const reachedAreaIds = new Set(
    rows.filter((r) => r.allocated >= remainingQty(r.need) && r.area).map((r) => r.area!.id),
  );
  const familiesReached = [...reachedAreaIds].reduce(
    (sum, id) => sum + (areaById.get(id)?.families_affected ?? 0),
    0,
  );

  return {
    rows,
    beforeAfter,
    equity: {
      leastBeforePct: leastBefore.beforePct,
      leastAfterPct: leastAfter.afterPct,
      leastBeforeArea: leastBefore.area.district,
      leastAfterArea: leastAfter.area.district,
      familiesReached,
      totalAllocated,
      stockLeft,
    },
  };
}
