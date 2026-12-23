type Turn = { role: "user" | "assistant"; content: string };
const KEEP = 30;

/** The words of a conversation, so a reload does not lose them. Proposals are not kept: the text may have changed. */
export function loadChat(key: string): Turn[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(`chat:${key}`) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((t): t is Turn => (t?.role === "user" || t?.role === "assistant") && typeof t.content === "string");
  } catch {
    return [];
  }
}

export function saveChat(key: string, turns: Turn[]) {
  // A question still waiting for its answer would come back as an answered one.
  const done = turns.at(-1)?.role === "user" ? turns.slice(0, -1) : turns;
  try {
    if (done.length) sessionStorage.setItem(`chat:${key}`, JSON.stringify(done.slice(-KEEP)));
    else sessionStorage.removeItem(`chat:${key}`);
  } catch {
    // Storage can be disabled or full; the conversation then lasts until the reload.
  }
}
