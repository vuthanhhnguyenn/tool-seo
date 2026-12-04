/** Picks up to `cap` items, taking one per group in turn, each group in rank order. */
export function allocate<T extends { groupId: number | null; rank: number }>(
  items: T[],
  cap: number,
): T[] {
  const groups = new Map<number | null, T[]>();
  for (const item of [...items].sort((a, b) => a.rank - b.rank))
    groups.set(item.groupId, [...(groups.get(item.groupId) ?? []), item]);
  const queues = [...groups.values()];
  const out: T[] = [];
  for (let round = 0; out.length < cap; round++) {
    const row = queues.flatMap((q) => (q[round] ? [q[round]] : []));
    if (row.length === 0) break;
    out.push(...row.slice(0, cap - out.length));
  }
  return out;
}
