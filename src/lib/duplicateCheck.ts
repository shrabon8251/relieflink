// Duplicate-need warning — pure detection, no UI, no network.
//
// Rule (deliberately simple so a poster can understand why they were
// warned). A need is "similar" to the one being posted when ALL of:
//   1. it is still OPEN (delivered / closed / committed / in-transit
//      needs are not duplicates — the relief already arrived or is on
//      its way, so a new post is a new situation, not a double count),
//   2. it is in the SAME DISTRICT,
//   3. it has the SAME CATEGORY, and
//   4. the item text matches: the normalised item is identical, or one
//      contains the other, or the two share at least two meaningful
//      keywords (a single shared word is not enough — "Baby food" is
//      not a duplicate of "Dry food packets" just because both say
//      "food"). A "contains" match also needs at least one shared
//      keyword and the shorter side to be at least 4 characters long,
//      so typing a single letter ("D") or a typo fragment ("ater")
//      never warns.
// Normalising means: lowercase, strip punctuation, collapse spaces,
// drop filler words (for / the / and / of / a / an / with / to / per),
// and strip a trailing "s" from words longer than 3 letters, so
// "packet" and "packets" count as the same word.
//
// Matches come back ranked: exact item first, then contains, then
// keyword overlap; ties break newest first. The warning never blocks
// posting — it only shows the matches and lets the poster decide.

import type { Need, NeedCategory } from './types';

export interface NewNeedDraft {
  district: string;
  category: NeedCategory;
  item: string;
}

export type MatchKind = 'exact' | 'contains' | 'keywords';

export interface SimilarNeed {
  need: Need;
  matchKind: MatchKind;
  sharedKeywords: string[];
}

// Filler words that carry no meaning on their own in an item name.
const STOPWORDS = new Set([
  'for',
  'the',
  'and',
  'of',
  'a',
  'an',
  'with',
  'to',
  'per',
  'in',
  'on',
  'or',
]);

export function normalizeItem(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Meaningful keywords of an item: normalised, split, filler words
// dropped, light singular/plural fold ("packets" -> "packet").
export function itemKeywords(raw: string): string[] {
  const words = normalizeItem(raw)
    .split(' ')
    .filter((w) => w.length > 0 && !STOPWORDS.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  return [...new Set(words)];
}

export function findSimilarNeeds(
  draft: NewNeedDraft,
  existingNeeds: Need[],
): SimilarNeed[] {
  const district = draft.district.trim().toLowerCase();
  const item = draft.item.trim();
  if (!district || !item) return [];

  const draftNorm = normalizeItem(item);
  const draftKeys = itemKeywords(item);
  if (draftKeys.length === 0) return [];

  const matches: (SimilarNeed & { score: number })[] = [];
  for (const need of existingNeeds) {
    if (need.status !== 'open') continue;
    if (need.category !== draft.category) continue;
    const needDistrict = (need.area?.district ?? '').trim().toLowerCase();
    if (!needDistrict || needDistrict !== district) continue;

    const needNorm = normalizeItem(need.item);
    const needKeys = itemKeywords(need.item);
    const shared = draftKeys.filter((k) => needKeys.includes(k));

    let matchKind: MatchKind | null = null;
    let score = 0;
    if (draftNorm === needNorm) {
      matchKind = 'exact';
      score = 3;
    } else if (
      shared.length >= 1 &&
      Math.min(draftNorm.length, needNorm.length) >= 4 &&
      (draftNorm.includes(needNorm) || needNorm.includes(draftNorm))
    ) {
      matchKind = 'contains';
      score = 2;
    } else if (shared.length >= 2) {
      matchKind = 'keywords';
      score = 1;
    }
    if (!matchKind) continue;
    matches.push({ need, matchKind, sharedKeywords: shared, score });
  }

  return matches
    .sort(
      (a, b) =>
        b.score - a.score ||
        new Date(b.need.created_at).getTime() - new Date(a.need.created_at).getTime(),
    )
    .map(({ need, matchKind, sharedKeywords }) => ({ need, matchKind, sharedKeywords }));
}
