"use client"; // one part of the article: the sapo or a section, editable as soon as it finishes

import type { FindingDto } from "@seo/shared";
import { useState } from "react";
import { button, field, primary } from "../../../_components/ui";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import type { LivePart } from "../_utils/draft-stream";
import { markSegments, type InlineMark, type MarkKind } from "../_utils/inline-marks";
import type { FixProposal } from "../_utils/proposals";
import { DiffView } from "./diff-view";
import { SelectionMenu, type EditAction, type Preview } from "./selection-menu";

export type { LivePart };

/** A passage to highlight: a WR-62 spec sentence (yellow) or a [CẦN BỔ SUNG] placeholder (red, click to fill). */
export type Highlight = { quote: string; kind: "spec" | "missing" };

type Props = {
  title: string;
  badge: string;
  text: string;
  incomplete: boolean;
  /** Text arriving from the AI right now; a finished part becomes editable in place. */
  live?: LivePart;
  busy: boolean;
  preview: Preview | null;
  /** A rewrite that fixes rule findings, waiting for the user to accept or discard. */
  fix?: FixProposal | null;
  acceptFix?: () => void;
  discardFix?: () => void;
  change: (text: string) => void;
  rewrite: () => void;
  edit: (selection: string, action: EditAction, instruction: string | null) => void;
  accept: () => void;
  discard: () => void;
  highlights?: Highlight[];
  /** Findings that quote this text: underlined in the text and listed under it with their buttons. */
  findings?: FindingDto[];
  findingActions?: (finding: FindingDto) => React.ReactNode;
  /** The user clicked a [CẦN BỔ SUNG] placeholder: ask for the missing fact and replace it. */
  fill?: (quote: string) => void;
  /** Ask the AI to rewrite the sentence without this missing fact. */
  drop?: (quote: string) => void;
  /** Extra controls under the heading, e.g. sapo ideas. */
  extra?: React.ReactNode;
};

const MARK_STYLE: Record<MarkKind, string> = {
  block: "underline decoration-wavy decoration-danger decoration-2 underline-offset-4",
  advice: "underline decoration-dotted decoration-orange decoration-2 underline-offset-4",
  spec: "bg-yellow/40",
  missing: "bg-danger/10",
};

/** One box size for the textarea and the marks drawn under it, so the underline never drifts off the words. */
const TEXT_BOX = "text-base leading-7";

/** A small tag for one finding; the full message and its buttons show on hover or keyboard focus. */
function FindingTag({ finding, actions }: { finding: FindingDto; actions?: React.ReactNode }) {
  const blocking = finding.level !== "W";
  return (
    <span className="group/tag relative">
      <button type="button" className="cursor-help" aria-label={`${finding.ruleId}: ${finding.message}`}>
        <StatusBadge {...statusInfo("rule", finding.level)} label={finding.ruleId} />
      </button>
      <span role="tooltip" className="absolute top-full left-0 z-30 hidden w-72 max-w-[80vw] flex-col gap-2 rounded-lg border border-line bg-raised p-3 text-sm shadow-md group-focus-within/tag:flex group-hover/tag:flex">
        <span className="text-xs font-semibold text-muted">{blocking ? "Lỗi chặn" : "Gợi ý"}</span>
        <span>{finding.message}</span>
        {actions && <span className="flex flex-wrap gap-2">{actions}</span>}
      </span>
    </span>
  );
}

/** The text with its marked passages, drawn under a see-through textarea so the user edits in place. */
function MarkedText({ text, marks }: { text: string; marks: InlineMark[] }) {
  return (
    <div aria-hidden="true" className={`${field} ${TEXT_BOX} pointer-events-none absolute inset-0 overflow-hidden border-transparent bg-transparent break-words whitespace-pre-wrap text-transparent`}>
      {markSegments(text, marks).map((s, i) => (s.kind ? <span key={i} className={MARK_STYLE[s.kind]}>{s.text}</span> : s.text))}
    </div>
  );
}

/** The sentences to check, one line each; a missing fact is a button that fills it in. */
function Marks({ marks, fill, drop }: { marks: Highlight[]; fill: (quote: string) => void; drop?: (quote: string) => void }) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {marks.map((mark, i) => (
        <li key={i}>
          {mark.kind === "missing" ? (
            <button type="button" className="rounded bg-danger/10 px-1 text-left font-medium text-danger underline decoration-dotted" title="Bấm để điền thông tin còn thiếu" onClick={() => fill(mark.quote)}>
              {mark.quote}
            </button>
          ) : null}
          {mark.kind === "missing" && drop && (
            <button type="button" className="link ml-2" onClick={() => drop(mark.quote)}>
              Bỏ chỗ này
            </button>
          )}
          {mark.kind === "missing" ? null : (
            <>
              <span className="text-muted">Kiểm lại thông số: </span>
              <mark className="rounded bg-yellow/40 px-1">{mark.quote}</mark>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function DraftSection(props: Props) {
  const { title, badge, text, incomplete, live, busy, preview, fix, highlights } = props;
  const [selection, setSelection] = useState("");
  const [asked, setAsked] = useState("");
  const [menu, setMenu] = useState(false);
  const streaming = live?.state === "writing";
  const unfinished = live ? live.state === "incomplete" : incomplete;
  // A selection that was edited away no longer counts.
  const selected = selection && text.includes(selection) ? selection : "";
  const marks: InlineMark[] = [
    ...(highlights ?? []).map((h) => ({ quote: h.quote, kind: h.kind })),
    ...(props.findings ?? []).filter((f) => f.quote).map((f) => ({ quote: f.quote as string, kind: (f.level === "W" ? "advice" : "block") as MarkKind })),
  ];

  const words = text.split(/\s+/).filter(Boolean).length;
  const level = badge === "H3" ? "h3" : badge === "H2" ? "h2" : null;
  const Heading = level;
  return (
    <section className="group relative flex flex-col gap-2">
      {Heading ? (
        <header className="flex flex-wrap items-center gap-2 pr-0">
          <Heading className={`min-w-0 flex-1 font-semibold break-words ${level === "h2" ? "text-2xl" : "text-xl"}`}>{title}</Heading>
          {streaming && <span className="badge badge-orange progress-busy"><span className="spinner" aria-hidden="true" />Đang viết…</span>}
          {unfinished && <span className="badge badge-danger">Chưa xong, hãy viết lại</span>}
        </header>
      ) : (
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">
          Mở bài
          {streaming && <span className="badge badge-orange progress-busy ml-2"><span className="spinner" aria-hidden="true" />Đang viết…</span>}
          {unfinished && <span className="badge badge-danger ml-2">Chưa xong, hãy viết lại</span>}
        </p>
      )}
      <div className={`absolute right-0 -top-3 z-10 flex items-center gap-1.5 rounded-lg border border-line bg-surface px-1.5 py-1 text-xs shadow-sm transition-opacity pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100 ${menu ? "opacity-100" : "opacity-0"}`}>
        <button type="button" className="link whitespace-nowrap disabled:opacity-50" disabled={busy} onClick={props.rewrite}>
          Viết lại mục
        </button>
        <button type="button" className="link whitespace-nowrap disabled:opacity-50" aria-pressed={menu} disabled={busy && !preview} onClick={() => setMenu((m) => !m)}>
          Nhờ AI sửa
        </button>
        <span className="tabular-nums whitespace-nowrap text-muted">{words} từ</span>
      </div>
      {props.extra}
      {live?.state === "writing" ? (
        <p aria-live="polite" className={`min-h-12 whitespace-pre-wrap ${TEXT_BOX}`}>
          {live.text}
          <span className="progress-busy">▍</span>
        </p>
      ) : (
        <div className="relative">
          <MarkedText text={text} marks={marks} />
          <textarea
            aria-label={`Nội dung: ${title}`}
            className={`${field} ${TEXT_BOX} relative block w-full border-transparent bg-transparent hover:border-line focus:border-accent [field-sizing:content]`}
            rows={Math.max(3, Math.ceil(text.length / 90) + 1)}
            value={text}
            onChange={(e) => props.change(e.target.value)}
            onSelect={(e) => setSelection(e.currentTarget.value.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd).trim())}
          />
        </div>
      )}
      {!streaming && props.findings && props.findings.length > 0 && (
        <ul className="flex flex-wrap items-center gap-1.5" aria-label="Lỗi và gợi ý của mục này">
          {props.findings.map((f, i) => (
            <li key={`${f.ruleId}-${i}`}>
              <FindingTag finding={f} actions={props.findingActions?.(f)} />
            </li>
          ))}
        </ul>
      )}
      {!streaming && highlights && highlights.length > 0 && <Marks marks={highlights} fill={(quote) => props.fill?.(quote)} drop={props.drop} />}
      {fix && !live && (
        <div className="flex flex-col gap-2 rounded-lg bg-raised p-3 text-sm">
          <p className="font-medium">Đề xuất sửa lỗi (chưa lưu)</p>
          <ul className="flex flex-col gap-1 text-muted">
            {fix.findings.map((finding, i) => (
              <li key={`${finding.ruleId}-${i}`}>
                <span className="text-muted">{finding.ruleId}</span> {finding.message}
              </li>
            ))}
          </ul>
          <DiffView before={fix.before} after={fix.text} />
          <div className="flex gap-2">
            <button type="button" className={primary} onClick={props.acceptFix}>
              Nhận
            </button>
            <button type="button" className={button} onClick={props.discardFix}>
              Bỏ
            </button>
          </div>
        </div>
      )}
      {(menu || selected || preview) && !live && (
        <SelectionMenu
          selection={selected}
          preview={preview}
          before={asked || text}
          busy={busy}
          ask={(action, instruction) => {
            setAsked(text);
            props.edit(selected, action, instruction);
          }}
          accept={props.accept}
          discard={props.discard}
        />
      )}
    </section>
  );
}
