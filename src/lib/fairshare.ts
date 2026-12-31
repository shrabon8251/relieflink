// FairShare Priority Score — explainable, rule-based, no AI API.
//
// Every open need scores out of 110 across six visible components.
// The breakdown always sums exactly to the score: each component is
// rounded to 1 decimal first, then the score is the sum of those
// rounded components. Nothing is hidden — the Dashboard shows the
// full breakdown under "Why this rank?".
//
// Formula (max 110):
//   severity:      critical 40, high 30, moderate 20, low 10
//   urgency:       urgent 20, high 12, normal 5
//   families:      min(15, area.families_affected / 1000)
//   still-needed:  15 x (remainingQty / quantity)
//   days unmet:    min(10, full days since need.created_at)
//   area coverage: 10 x (1 - area coverage fraction)
//                  a 0%-covered area scores 10, a 100%-covered area 0
import type { Area, Need, Urgency } from './types';
import { remainingQty } from './priority';

export const FAIRSHARE_MAX = 110;

export interface FairShareBreakdownItem {
  label: string;
  points: number;
}

export interface FairShareResult {
  score: number;
  breakdown: FairShareBreakdownItem[];
}

export interface RankedFairShareNeed {
  need: Need;
  score: number;
  breakdown: FairShareBreakdownItem[];
}

const SEVERITY_POINTS: Record<string, number> = {
  critical: 40,
  high: 30,
  moderate: 20,
  low: 10,
};

const URGENCY_POINTS: Record<Urgency, number> = {
  urgent: 20,
  high: 12,
  normal: 5,
};

const round1 = (x: number) => Math.round(x * 10) / 10;

export function scoreNeed(
  need: Need,
  area: Area | undefined,
  coverageFraction: number,
): FairShareResult {
  const sev = area?.severity ?? 'moderate';
  const severityPoints = round1(SEVERITY_POINTS[sev] ?? 20);
  const urgencyPoints = round1(URGENCY_POINTS[need.urgency] ?? 5);
  const familiesPoints = round1(Math.min(15, (area?.families_affected ?? 0) / 1000));
  const remaining = remainingQty(need);
  const stillPoints = round1(need.quantity > 0 ? 15 * (remaining / need.quantity) : 0);
  const days = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(need.created_at)) / 86400000),
  );
  const daysPoints = round1(Math.min(10, days));
  const cov = Math.min(1, Math.max(0, coverageFraction));
  const coveragePoints = round1(10 * (1 - cov));

  const breakdown: FairShareBreakdownItem[] = [
    { label: `Severity — ${sev}`, points: severityPoints },
    { label: `Urgency — ${need.urgency}`, points: urgencyPoints },
    {
      label: `Families affected — ${(area?.families_affected ?? 0).toLocaleString()}`,
      points: familiesPoints,
    },
    {
      label: `Still needed — ${remaining.toLocaleString()} of ${need.quantity.toLocaleString()} ${need.unit}`,
      points: stillPoints,
    },
    { label: `Days unmet — ${days} day${days === 1 ? '' : 's'}`, points: daysPoints },
    { label: `Area coverage — ${Math.round(cov * 100)}% covered`, points: coveragePoints },
  ];
  // Score is the sum of the rounded components, so the displayed
  // breakdown always adds up exactly to the displayed score.
  const score = round1(breakdown.reduce((sum, b) => sum + b.points, 0));
  return { score, breakdown };
}

export function topNeeds(
  needs: Need[],
  areas: Area[],
  coverageByAreaId: Record<string, number>,
  n = 3,
): RankedFairShareNeed[] {
  // A need only ranks while something is still needed: a fully
  // covered need can sit in the database with status 'open' (e.g.
  // after an admin reopen), and must never top the urgent list.
  return needs
    .filter((nd) => nd.status === 'open' && remainingQty(nd) > 0)
    .map((nd) => {
      const area = areas.find((a) => a.id === nd.area_id);
      const { score, breakdown } = scoreNeed(nd, area, coverageByAreaId[nd.area_id] ?? 0);
      return { need: nd, score, breakdown };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        // Tie-break: the need waiting longest ranks first, then id —
        // so the order is deterministic, never fetch-order luck.
        a.need.created_at.localeCompare(b.need.created_at) ||
        a.need.id.localeCompare(b.need.id),
    )
    .slice(0, n);
}
