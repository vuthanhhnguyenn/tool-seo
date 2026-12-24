"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { callBe } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { isFollowing } from "@/lib/use-stream";
import { visitorId, visitorName } from "@/lib/visitor";

const PresenceSchema = z.object({
  people: z.array(z.object({ name: z.string(), articleId: z.number(), writing: z.boolean() })),
  runs: z.array(z.object({ articleId: z.number(), message: z.string(), seconds: z.number() })),
  /** Articles whose AI job died with its server. */
  cutOff: z.array(z.number()).default([]),
});
export type Presence = z.infer<typeof PresenceSchema>;
const NOBODY: Presence = { people: [], runs: [], cutOff: [] };

const EVERY_MS = 10_000;
const DURING_RUN_MS = 4_000;

/** Reports where this page is and returns who else is around. `articleId` null: looking at the list. */
export function usePresence(articleId: number | null): Presence {
  const [presence, setPresence] = useState(NOBODY);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const article = articleId === null ? null : `writing/articles/${articleId}`;
    async function report() {
      clearTimeout(timer);
      if (!active || document.hidden) return;
      const mine = article !== null && isFollowing(article);
      let next = NOBODY;
      try {
        next = await callBe(PresenceSchema, "writing/articles/presence", jsonBody("POST", {
          visitor: visitorId(), name: visitorName(), articleId, writing: mine,
        }));
        if (!active) return;
        // This page shows its own job; an answer from before that job ended would bring it back.
        const own = mine || (article !== null && isFollowing(article));
        setPresence(own ? { ...next, runs: next.runs.filter((run) => run.articleId !== articleId), cutOff: next.cutOff.filter((id) => id !== articleId) } : next);
      } catch {
        // Seeing the others is an extra: keep what was known and try again.
      }
      if (active) timer = setTimeout(report, next.runs.length > 0 ? DURING_RUN_MS : EVERY_MS);
    }
    const visible = () => void report();
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [articleId]);
  return presence;
}
