"use client"; // one part of the article: the sapo or a section, editable as soon as it finishes

import { useState } from "react";
import { button, field, primary } from "../../../_components/ui";
import type { LivePart } from "../_utils/draft-stream";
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
  /** The user clicked a [CẦN BỔ SUNG] placeholder: ask for the missing fact and replace it. */
  fill?: (quote: string) => void;
  /** Extra controls under the heading, e.g. sapo ideas. */
  extra?: React.ReactNode;
};

/** Splits the text into plain stretches and highlighted marks, in order, without overlaps. */
function markedNodes(text: string, marks: Highlight[], fill: (quote: string) => void): React.ReactNode[] {
  const hits: { start: number; end: number; mark: Highlight }[] = [];
  for (const mark of marks) {
    if (!mark.quote) continue;
    for (let at = text.indexOf(mark.quote); at >= 0; at = text.indexOf(mark.quote, at + mark.quote.length)) {
      hits.push({ start: at, end: at + mark.quote.length, mark });
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  hits.forEach((h, i) => {
    if (h.start < cursor) return;
    if (h.start > cursor) nodes.push(text.slice(cursor, h.start));
    nodes.push(
      h.mark.kind === "missing" ? (
        <button
          key={i}
          type="button"
          className="rounded bg-danger/10 px-0.5 font-medium text-danger underline decoration-dotted"
          title="Bấm để điền thông tin còn thiếu"
          onClick={() => fill(h.mark.quote)}
        >
          {h.mark.quote}
        </button>
      ) : (
        <mark key={i} className="rounded bg-yellow/40 px-0.5" title="Thông số cần kiểm tra (WR-62)">
          {h.mark.quote}
        </mark>
      ),
    );
    cursor = h.end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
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
        <textarea
          aria-label={`Nội dung: ${title}`}
          className={`${field} leading-6 [field-sizing:content]`}
          rows={Math.max(4, Math.ceil(text.length / 80) + 1)}
          value={text}
          onChange={(e) => props.change(e.target.value)}
          onSelect={(e) => setSelection(e.currentTarget.value.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd).trim())}
        />
      )}
      {!streaming && highlights && highlights.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted">Chỗ tô vàng cần kiểm thông số; chỗ đỏ bấm để điền.</p>
          <p className="rounded-lg border border-line bg-raised p-2 text-sm leading-6 whitespace-pre-wrap">
            {markedNodes(text, highlights, (quote) => props.fill?.(quote))}
          </p>
        </div>
      )}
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