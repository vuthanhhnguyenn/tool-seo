"use client";

import { CLAUDE_MODELS } from "@seo/shared";
import { useMyClaude } from "../../_components/model-picker";

/** How long the AI usually takes, next to the running clock. */
export function UsualTime() {
  const model = useMyClaude();
  const name = CLAUDE_MODELS.find((m) => m.id === model)?.name;
  return model?.startsWith("opus") ? `${name} viết kỹ nên thường mất 1 đến 3 phút.` : "Thường mất dưới 2 phút.";
}
