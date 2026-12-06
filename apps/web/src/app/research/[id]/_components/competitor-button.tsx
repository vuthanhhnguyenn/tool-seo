"use client"; // opens the competitor run of a cluster, or starts one

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { competitorLink, startFromCluster } from "@/lib/competitor-handoff";
import { button, primary } from "../../../_components/ui";

export function CompetitorButton({ clusterId, existing }: { clusterId: number; existing?: number }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});

  if (existing)
    return (
      <Link href={competitorLink(existing)} className={button}>
        Mở nghiên cứu đối thủ
      </Link>
    );

  async function start() {
    setState({ busy: true });
    try {
      const { runId, jobId } = await startFromCluster(clusterId);
      router.push(competitorLink(runId, jobId));
    } catch (cause) {
      setState({ error: errorMessage(cause) });
    }
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className={primary} disabled={state.busy} onClick={start}>
        {state.busy ? "Đang tạo..." : "Nghiên cứu đối thủ"}
      </button>
      {state.error && <span role="alert" className="text-sm">{state.error}</span>}
    </span>
  );
}
