import type { ClaudeLiveStep, ClaudeStep } from '@seo/shared';
import { randomUUID } from 'node:crypto';

export type StepEnd = Pick<ClaudeStep, 'ok' | 'detail' | 'run'>;
/** A longer text before a tool is part of an answer, not a remark. */
const MAX_NOTE = 300;

/** What Claude does for one answer, told to the page as it happens. */
export class Trail {
  readonly steps: ClaudeLiveStep[] = [];
  private readonly started = Date.now();

  constructor(private readonly tell: (step: ClaudeLiveStep) => void) {}

  get ms(): number {
    return Date.now() - this.started;
  }

  begin(title: string, detail?: string, id: string = randomUUID()) {
    const at = Date.now();
    const step: ClaudeLiveStep = {
      id,
      title,
      ok: true,
      running: true,
      ...(detail && { detail }),
    };
    this.put(step);
    return (end: StepEnd) => {
      this.put({
        ...step,
        ok: end.ok,
        ...(end.detail && { detail: end.detail }),
        ...(end.run && { run: end.run }),
        running: false,
        ms: Date.now() - at,
      });
    };
  }

  note(text: string): void {
    const title = text.replace(/\s+/g, ' ').trim();
    if (title && title.length <= MAX_NOTE && !title.startsWith('---'))
      this.put({
        id: randomUUID(),
        title,
        ok: true,
        running: false,
        kind: 'note',
      });
  }

  /** What is kept with the answer. A step cut off by a stop did not succeed. */
  result(): ClaudeStep[] {
    return this.steps.map((live) => {
      const { id, running, ...step } = live;
      void id;
      return running ? { ...step, ok: false } : step;
    });
  }

  private put(step: ClaudeLiveStep): void {
    const at = this.steps.findIndex((s) => s.id === step.id);
    if (at === -1) this.steps.push(step);
    else this.steps[at] = step;
    this.tell(step);
  }
}
