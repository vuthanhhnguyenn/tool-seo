import type { ClaudeStreamEvent } from "@seo/shared";

export type LiveAnswer = { text: string; activity: string | null };

export const EMPTY_ANSWER: LiveAnswer = { text: "", activity: "Đang gửi" };

export function applyEvent(answer: LiveAnswer, event: ClaudeStreamEvent): LiveAnswer {
  switch (event.name) {
    case "snapshot":
      return event.data;
    case "delta":
      return { text: answer.text + event.data.text, activity: null };
    case "activity":
      return { text: event.data.clear ? "" : answer.text, activity: event.data.label };
    case "done":
      return answer;
  }
}
