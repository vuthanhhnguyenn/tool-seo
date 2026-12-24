/** The things a running job has said it was doing, oldest first. */
export type TrailItem = { label: string; at: number };

/** "Xong 3/7 lô" and "Xong 4/7 lô" are the same thing going on, so only the newest is kept. */
const kind = (label: string) => label.replace(/[\d.,]+/g, "#");

export function pushTrail(trail: TrailItem[], label: string, at: number): TrailItem[] {
  const last = trail.at(-1);
  // Two lines that take turns would fill the list, so the older one of a kind goes.
  if (!last || kind(last.label) !== kind(label)) return [...trail.filter((t) => kind(t.label) !== kind(label)), { label, at }];
  return last.label === label ? trail : [...trail.slice(0, -1), { label, at: last.at }];
}

/** "AI đang lọc 90 từ…" reads "AI lọc 90 từ" once it is over. */
export function pastLabel(label: string): string {
  const text = label.replace(/\s*…$/, "").replace(/(^|\s)đang\s/i, "$1");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const toTrail = (log: { at: string; label: string }[]): TrailItem[] =>
  log.reduce<TrailItem[]>((trail, item) => pushTrail(trail, item.label, Date.parse(item.at)), []);

/** "8 giây", "1 phút 12 giây"; nothing for what took less than a second. */
export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 1) return "";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [minutes && `${minutes} phút`, (rest || !minutes) && `${rest} giây`].filter(Boolean).join(" ");
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, "0")}`;
