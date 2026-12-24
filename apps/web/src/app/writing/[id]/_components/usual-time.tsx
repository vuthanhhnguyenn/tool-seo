"use client";

import { MY_CLAUDE, useMyClaude } from "../../_components/model-picker";

/** How long the AI usually takes, next to the running clock. */
export function UsualTime() {
  const model = useMyClaude();
  const name = MY_CLAUDE.find((m) => m.id === model)?.name;
  return model === "opus" ? `${name} viết kỹ nên thường mất 1 đến 3 phút.` : "Thường mất dưới 2 phút.";
}
