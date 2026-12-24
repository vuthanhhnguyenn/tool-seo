"use client";

import type { AiModelRef } from "@seo/shared";
import { useEffect, useState } from "react";
import { AI_MODEL_EVENT, readAiModels, writeAiModels, type ModelFlow } from "@/lib/ai-model";

/** The models picked for a flow, kept the same in every picker on the page. */
export function useAiModels(flow: ModelFlow): [AiModelRef[], (next: AiModelRef[]) => void] {
  const [picked, setPicked] = useState<AiModelRef[]>([]);

  useEffect(() => {
    const sync = () => setPicked(readAiModels(flow));
    // Read after the first paint: the server does not know the choice.
    const timer = window.setTimeout(sync, 0);
    window.addEventListener(AI_MODEL_EVENT, sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(AI_MODEL_EVENT, sync);
    };
  }, [flow]);

  return [picked, (next) => {
    setPicked(next);
    writeAiModels(flow, next);
  }];
}
