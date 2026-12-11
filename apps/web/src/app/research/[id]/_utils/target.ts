import type { ClusterTarget, ClusterDto } from "@seo/shared";

export type TargetTone = "ok" | "new" | "later" | "none";

export function targetLabel(target: ClusterTarget | null): { tag: string; tone: TargetTone } {
  if (!target) return { tag: "Chưa ghép trang", tone: "none" };
  if (target.kind === "existing") return { tag: "Trang hiện có", tone: "ok" };
  if (target.kind === "new") return { tag: "Trang mới", tone: "new" };
  return { tag: "Để sau", tone: "later" };
}

export function countUnmapped(clusters: Pick<ClusterDto, "target">[]): number {
  return clusters.filter((cluster) => cluster.target === null).length;
}
