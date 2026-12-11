// The intent ticks of the new-article form: the order of ticking is the order of the intents, the first is the main one.
import { MAX_INTENTS, type Intent } from "@seo/shared";

/** Tick or untick one intent; at least one stays ticked and at most MAX_INTENTS. */
export function toggleIntent(current: Intent[], intent: Intent): Intent[] {
  if (current.includes(intent)) return current.length === 1 ? current : current.filter((i) => i !== intent);
  return current.length >= MAX_INTENTS ? current : [...current, intent];
}
