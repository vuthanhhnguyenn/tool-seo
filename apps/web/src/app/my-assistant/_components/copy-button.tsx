"use client";

import { useState } from "react";
import { Icon } from "./icon";

/** `html` also puts formatted text on the clipboard, for the visual editor of WordPress. */
export function CopyButton({ label, text, html, compact }: { label: string; text: string; html?: string; compact?: boolean }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");

  async function copy() {
    try {
      if (html && typeof ClipboardItem !== "undefined")
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([text], { type: "text/plain" }),
          }),
        ]);
      else await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1600);
  }

  const shown = state === "done" ? "Đã chép" : state === "failed" ? "Không chép được" : label;
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={compact ? shown : undefined}
      title={compact ? shown : undefined}
      className={`inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1.5 rounded-full text-[13px] font-medium transition-colors hover:bg-raised hover:text-accent ${compact ? "min-w-8 pointer-coarse:min-w-11 justify-center text-muted" : "border border-line px-3"} ${state === "failed" ? "text-danger" : ""}`}
    >
      <Icon name={state === "done" ? "check" : "copy"} size={15} />
      {!compact && <span aria-live="polite">{shown}</span>}
    </button>
  );
}
