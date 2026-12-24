import type { ClaudeAsk } from "@seo/shared";
import { Icon } from "./icon";

const nameOf = (ask: ClaudeAsk) => (ask.detail ? `${ask.title}, ${ask.detail}` : ask.title);

export type AskAnswers = {
  onAgree: (asks: ClaudeAsk[]) => void;
  onDecline: () => void;
  onAllow: (asks: ClaudeAsk[]) => void;
};

/** What Claude waits for, answered with one press. Permissions come first: without them there is nothing to agree to. */
export function AskCard({ asks, busy, onAgree, onDecline, onAllow }: { asks: ClaudeAsk[]; busy: boolean } & AskAnswers) {
  const off = asks.filter((a) => a.kind === "permission");
  const permission = off.length > 0;
  const shown = permission ? off : asks;
  return (
    <section aria-label={permission ? "Cần bật quyền" : "Cần bạn đồng ý"} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      <div className="flex gap-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-[10px] ${permission ? "bg-accent/10 text-accent" : "bg-warn/10 text-warn"}`}><Icon name={permission ? "lock" : "shield"} /></span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold">{permission ? "Claude cần thêm quyền" : "Việc này không hoàn tác được"}</h3>
          <ul className="text-[15px] text-muted">
            {shown.map((ask) => <li key={`${ask.id}${ask.detail}`}>{nameOf(ask)}</li>)}
          </ul>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="btn btn-primary rounded-full max-sm:flex-1" onClick={() => (permission ? onAllow : onAgree)(shown)}>
          {permission ? "Bật quyền và làm tiếp" : "Đồng ý và làm"}
        </button>
        <button type="button" disabled={busy} className="btn rounded-full max-sm:flex-1" onClick={onDecline}>{permission ? "Không bật" : "Không làm"}</button>
      </div>
    </section>
  );
}

export const agreeText = (asks: ClaudeAsk[]) => `Tôi đồng ý, làm đi: ${asks.map(nameOf).join("; ")}.`;
export const allowText = (asks: ClaudeAsk[]) => `Tôi đã bật quyền: ${asks.map((a) => a.title).join("; ")}. Làm tiếp việc vừa rồi.`;
export const DECLINE_TEXT = "Không, đừng làm việc đó.";
