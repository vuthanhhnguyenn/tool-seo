"use client";

import { WritingBatchCapabilitiesSchema } from "@seo/shared";
import Link from "next/link";
import { useLoad } from "@/lib/use-load";
import { button, Problem, Spinner } from "../../_components/ui";
import { BatchCreate } from "./batch-create";

const path = "writing-batches/capabilities";

export function BatchEntry() {
  const capability = useLoad(WritingBatchCapabilitiesSchema, path);
  if (capability.error || (!capability.data?.canRun && !capability.data?.live?.canRun)) return null;
  return <Link href="/writing/batches/new" className={button}>
    {capability.data.live?.canRun ? "Viết theo lô" : "Viết theo lô (mock)"}
  </Link>;
}

export function BatchAccess() {
  const capability = useLoad(WritingBatchCapabilitiesSchema, path);
  if (!capability.data && !capability.error) return <Spinner />;
  if (capability.error || (!capability.data?.canRun && !capability.data?.live?.canRun)) {
    return <Problem message={capability.error || capability.data?.live?.reason || capability.data?.reason || "Chưa thể viết theo lô."} retry={capability.reload} />;
  }
  return <BatchCreate maxTopics={capability.data.maxTopics} mock={capability.data.canRun} live={capability.data.live?.canRun === true} />;
}
