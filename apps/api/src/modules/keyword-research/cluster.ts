// SERP-overlap clustering. Pure logic; the AI is only asked about 4 to 6 shared pages.
import type { SerpResult } from '../../core/search/geekflare.client';
import { normalizeUrl, overlap } from '../../core/search/url';

export type Item = {
  id: number;
  urls: string[];
  volume: number | null;
  rank: number;
};
export type Cluster = {
  headId: number;
  memberIds: number[];
  reasons: string[];
};

const MERGE_AT = 7;
const ASK_AT = 4;

/** With volume: the biggest. Without: the most central member that still shares 4+ with all. */
export function pickHead(members: Item[], first: Item): Item {
  if (members.some((m) => m.volume !== null))
    return members.reduce((a, b) =>
      (b.volume ?? -1) > (a.volume ?? -1) ? b : a,
    );
  let best = first;
  let bestTotal = -1;
  for (const m of [first, ...members.filter((x) => x.id !== first.id)]) {
    const shared = members
      .filter((x) => x.id !== m.id)
      .map((x) => overlap(m.urls, x.urls));
    if (shared.some((n) => n < ASK_AT)) continue;
    const total = shared.reduce((a, b) => a + b, 0);
    if (total > bestTotal) [best, bestTotal] = [m, total];
  }
  return best;
}

/** Every pair the AI could be asked about (4 to 6 shared pages), so the answers can be fetched at once. */
export function candidatePairs(items: Item[]): [Item, Item][] {
  const out: [Item, Item][] = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const shared = overlap(items[i].urls, items[j].urls);
      if (shared >= ASK_AT && shared < MERGE_AT) out.push([items[i], items[j]]);
    }
  return out;
}

export async function clusterKeywords(
  items: Item[],
  decide: (
    item: Item,
    head: Item,
    shared: number,
  ) => Promise<{ merge: boolean; reason: string }>,
): Promise<Cluster[]> {
  const ordered = [...items].sort(
    (a, b) => (b.volume ?? -1) - (a.volume ?? -1) || a.rank - b.rank,
  );
  const groups: { head: Item; members: Item[]; reasons: string[] }[] = [];
  for (const item of ordered) {
    // Only heads are compared, so A~B and B~C cannot chain A and C together.
    const near = groups
      .map((g) => ({ g, shared: overlap(item.urls, g.head.urls) }))
      .filter((x) => x.shared >= ASK_AT)
      .sort((a, b) => b.shared - a.shared);
    let target: (typeof groups)[number] | undefined;
    let reason = '';
    if (near[0] && near[0].shared >= MERGE_AT) {
      target = near[0].g;
      reason = `Trùng ${near[0].shared} trang top 10`;
    } else
      for (const { g, shared } of near) {
        const d = await decide(item, g.head, shared);
        if (d.merge) {
          target = g;
          reason = d.reason;
          break;
        }
      }
    if (target) {
      target.members.push(item);
      target.reasons.push(reason);
    } else groups.push({ head: item, members: [item], reasons: [] });
  }
  return groups.map((g) => ({
    headId: pickHead(g.members, g.head).id,
    memberIds: g.members.map((m) => m.id),
    reasons: g.reasons,
  }));
}

/** Position of the company website in the results, if it is there. */
export function ownPosition(
  results: SerpResult[],
  domain: string,
): number | null {
  const hit = results.find((r) => {
    const u = normalizeUrl(r.url);
    return u === domain || u.startsWith(`${domain}/`);
  });
  return hit ? hit.position : null;
}
