import type { ClaudeLiveStep, ClaudeStreamEvent } from "@seo/shared";

/** `ms`: how long it had been going when the server last said so. */
export type LiveAnswer = { text: string; activity: string | null; steps: ClaudeLiveStep[]; ms: number };

export const EMPTY_ANSWER: LiveAnswer = { text: "", activity: "Đang gửi", steps: [], ms: 0 };

export function applyEvent(answer: LiveAnswer, event: ClaudeStreamEvent): LiveAnswer {
  switch (event.name) {
    case "snapshot":
      return event.data;
    case "delta":
      return { ...answer, text: answer.text + event.data.text, activity: null };
    case "activity":
      return { ...answer, text: event.data.clear ? "" : answer.text, activity: event.data.label };
    case "step": {
      const known = answer.steps.some((s) => s.id === event.data.id);
      return { ...answer, steps: known ? answer.steps.map((s) => (s.id === event.data.id ? event.data : s)) : [...answer.steps, event.data] };
    }
    case "done":
      return answer;
  }
}
