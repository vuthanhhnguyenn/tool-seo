"use client";

import { useMemo, useState } from "react";
import { effective, type RunDetailDto } from "@seo/shared";
import { statusInfo } from "../../_utils/status.util";
import { toTrail } from "../../_utils/trail";
import { TaskLoading } from "../../_components/ui";

/** What a run holds so far: "128 từ khóa, giữ 64, loại 20, 5 cụm". */
export function runCounts({ keywords, clusters }: Pick<RunDetailDto, "keywords" | "clusters">): string {
  const having = (status: string) => keywords.filter((k) => effective(k.status) === status).length;
  const parts: [number, string][] = [
    [keywords.length, `${keywords.length} từ khóa`],
    [having("keep"), `giữ ${having("keep")}`],
    [having("drop"), `loại ${having("drop")}`],
    [having("review"), `${having("review")} từ cần xem`],
    [clusters.length, `${clusters.length} cụm`],
  ];
  return parts.filter(([n]) => n > 0).map(([, text]) => text).join(", ");
}

/** A keyword run while it is going on, wherever it is shown. */
export function ResearchProgress({ detail }: { detail: RunDetailDto }) {
  const { run } = detail;
  const trail = useMemo(() => toTrail(run.log), [run.log]);
  const [elapsed] = useState(() => (trail.length ? Math.max(0, (Date.now() - trail[0].at) / 1000) : 0));
  const counts = runCounts(detail);
  return (
    <TaskLoading
      label={run.progressLabel ?? statusInfo("run", run.status).label}
      progress={run.progress}
      trail={trail}
      elapsed={elapsed}
      detail={counts && `Đến lúc này: ${counts}.`}
    />
  );
}
