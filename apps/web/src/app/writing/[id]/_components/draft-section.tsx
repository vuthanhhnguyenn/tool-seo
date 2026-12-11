"use client"; // one part of the article: the sapo or a section, editable as soon as it finishes

import type { FindingDto } from "@seo/shared";
import { useState } from "react";
import { button, field, primary } from "../../../_components/ui";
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

/** The text with its marked passages, drawn under a see-through textarea so the user edits in place. */
function MarkedText({ text, marks }: { text: string; marks: InlineMark[] }) {
  return (
    <div aria-hidden="true" className={`${field} pointer-events-none absolute inset-0 overflow-hidden border-transparent bg-transparent leading-6 break-words whitespace-pre-wrap text-transparent`}>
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

  return (
    <section className="card flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <span className="badge badge-blue">{badge}</span>
        <h2 className="flex-1 font-semibold">{title}</h2>
        {streaming && <span className="badge badge-orange progress-busy"><span className="spinner" aria-hidden="true" />Đang viết…</span>}
        {unfinished && <span className="badge badge-danger">Chưa xong, hãy viết lại</span>}
      </header>
      {props.extra}
      {live?.state === "writing" ? (
        <p aria-live="polite" className="min-h-12 text-sm leading-6 whitespace-pre-wrap">
          {live.text}
          <span className="progress-busy">▍</span>
        </p>
      ) : (
        <div className="relative">
          <MarkedText text={text} marks={marks} />
          <textarea
            aria-label={`Nội dung: ${title}`}
            className={`${field} relative block w-full bg-transparent leading-6 [field-sizing:content]`}
            rows={Math.max(4, Math.ceil(text.length / 80) + 1)}
            value={text}
            onChange={(e) => props.change(e.target.value)}
            onSelect={(e) => setSelection(e.currentTarget.value.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd).trim())}
          />
        </div>
      )}
      {!streaming && props.findings && props.findings.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-sm">
          {props.findings.map((f, i) => (
            <li key={`${f.ruleId}-${i}`} className="flex flex-wrap items-center gap-2 rounded-md border border-line px-2 py-1">
              <span className={`badge ${f.level === "W" ? "" : "badge-danger"}`}>{f.level === "W" ? "Gợi ý" : "Lỗi chặn"}</span>
              <span className="min-w-0 flex-1">
                <span className="text-muted">{f.ruleId}</span> {f.message}
              </span>
              {props.findingActions?.(f)}
            </li>
          ))}
        </ul>
      )}
      {!streaming && highlights && highlights.length > 0 && <Marks marks={highlights} fill={(quote) => props.fill?.(quote)} drop={props.drop} />}
      {fix && !live && (
        <div className="flex flex-col gap-2 text-sm">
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
      <footer className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={props.rewrite}>
          Viết lại mục này
        </button>
        <button type="button" className={button} aria-pressed={menu} disabled={busy && !preview} onClick={() => setMenu((m) => !m)}>
          Nhờ AI sửa
        </button>
        <span className="ml-auto self-center text-xs text-muted">{text.split(/\s+/).filter(Boolean).length} từ</span>
      </footer>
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