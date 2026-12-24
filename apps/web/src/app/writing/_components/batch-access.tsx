"use client";

import { WritingBatchCapabilitiesSchema } from "@seo/shared";
import Link from "next/link";
import { useLoad } from "@/lib/use-load";
import { button } from "../../_components/ui";
import { BatchCreate } from "./batch-create";

const path = "writing-batches/capabilities";

export function BatchEntry() {
  return <Link href="/writing/batches/new" className={button}>Viết nhiều từ khóa</Link>;
}

export function BatchAccess() {
  const capability = useLoad(WritingBatchCapabilitiesSchema, path);
  // The old batches run on the shared API key; a server without it simply does not show them.
  if (!capability.data?.canRun && !capability.data?.live?.canRun) return null;
  return (
    <details>
      <summary className="link w-fit cursor-pointer text-sm">Viết theo lô bằng khóa API chung</summary>
      <div className="mt-4">
        <BatchCreate maxTopics={capability.data.maxTopics} mock={capability.data.canRun} live={capability.data.live?.canRun === true} />
      </div>
    </details>
  );
}
