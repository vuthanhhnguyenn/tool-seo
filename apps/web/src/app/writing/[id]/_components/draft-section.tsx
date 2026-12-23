"use client"; // one part of the article: the sapo or a section, editable as soon as it finishes

import type { FindingDto } from "@seo/shared";
import { useRef, useState, type MouseEvent, type SyntheticEvent } from "react";
import { button, field, primary } from "../../../_components/ui";
import { MarkdownView } from "../../../my-assistant/_components/markdown-view";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import type { LivePart } from "../_utils/draft-stream";
import { markSegments, type InlineMark, type MarkKind } from "../_utils/inline-marks";
import type { FixProposal } from "../_utils/proposals";
import { hasFormatting, isComposing, readSelection, sourceSpan, type SelectionSpan } from "../_utils/selection";
import { DiffView } from "./diff-view";
import { SelectionMenu, type EditAction, type Preview } from "./selection-menu";

export type { LivePart };

/** A passage to highlight: a WR-62 spec sentence (yellow) or a [CẦN BỔ SUNG] placeholder (red, click to fill). */
export type Highlight = { quote: string; kind: "spec" | "missing"; offset?: number };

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
  fixing?: boolean;
  acceptFix?: () => void;
  discardFix?: () => void;
  change: (text: string) => void;
  rewrite: () => void;
  edit: (selection: string, action: EditAction, instruction: string | null, span?: SelectionSpan) => void | Promise<void>;
  undo?: () => void;
  editError?: string | null;
  selectionConflict?: boolean;
  accept: () => void;
  discard: () => void;
  highlights?: Highlight[];
  /** Findings that quote this text: underlined in the text and listed under it with their buttons. */
  findings?: FindingDto[];
  findingActions?: (finding: FindingDto) => React.ReactNode;
  /** The user clicked a [CẦN BỔ SUNG] placeholder: ask for the missing fact and replace it. */
  fill?: (quote: string, info: string, offset?: number) => Promise<boolean>;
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
export function Marks({ marks, fill, drop, busy }: { marks: Highlight[]; fill: Props["fill"]; drop?: Props["drop"]; busy: boolean }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [info, setInfo] = useState("");
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {marks.map((mark, i) => (
        <li key={i}>
          {mark.kind === "missing" ? (
            <button type="button" className="rounded bg-danger/10 px-1 text-left font-medium text-danger underline decoration-dotted" title="Bấm để điền thông tin còn thiếu" disabled={!fill || busy} onClick={() => { setSelected(i); setInfo(""); }}>
              {mark.quote}
            </button>
          ) : null}
          {selected === i && mark.kind === "missing" && (
            <div className="mt-2 flex flex-col gap-2">
              <textarea className={field} aria-label="Thông tin cần bổ sung" maxLength={500}
                value={info} onChange={e => setInfo(e.target.value)} disabled={busy} />
              <div className="flex gap-2">
                <button type="button" className={primary} disabled={busy || !info.trim()} onClick={async () => {
                  if (await fill?.(mark.quote, info.trim(), mark.offset)) setSelected(null);
                }}>Điền</button>
                <button type="button" className={button} onClick={() => setSelected(null)}>Hủy</button>
              </div>
            </div>
          )}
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

type EditTarget = { before: string; selection: string; span?: SelectionSpan };
type EditRequest = { target: EditTarget; action: EditAction; instruction: string | null };

export function DraftSection(props: Props) {
  const { title, badge, text, incomplete, live, busy, preview, fix, highlights } = props;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const wholeButton = useRef<HTMLButtonElement>(null);
  const instructionInput = useRef<HTMLInputElement>(null);
  const ignoredSelection = useRef<SelectionSpan | null>(null);
  const selecting = useRef(false);
  const inFlight = useRef<symbol | null>(null);
  const [target, setTarget] = useState<EditTarget | null>(null);
  const [request, setRequest] = useState<EditRequest | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  /** Tables, lists and bold text read as they will on the website until the user clicks in to edit. */
  const [editing, setEditing] = useState(false);
  const streaming = live?.state === "writing";
  const unfinished = live ? live.state === "incomplete" : incomplete;
  const active = !live && target?.before === text ? target : null;
  const activeRequest = request?.target === active ? request : null;
  const activePreview = activeRequest && (preview?.before === undefined || preview.before === active?.before) ? preview : null;
  const needsSelection = Boolean(activeRequest && props.selectionConflict && active?.span);
  const editError = failure ?? (activeRequest || !props.selectionConflict ? props.editError : null);

  function resetMenu() {
    inFlight.current = null;
    setPending(false);
    setRequest(null);
    setTarget(null);
    setFailure(null);
  }

  function close(restoreFocus: boolean) {
    const hasEdit = Boolean(inFlight.current || (request && preview));
    resetMenu();
    if (hasEdit) props.discard();
    if (!restoreFocus) return;
    if (active?.span) focusTextarea(true);
    else wholeButton.current?.focus({ preventScroll: true });
  }

  function focusTextarea(restoreSelection: boolean) {
    const input = textarea.current;
    if (!input) return;
    const scrollTop = input.scrollTop;
    const scrollLeft = input.scrollLeft;
    const span = restoreSelection && active?.span;
    ignoredSelection.current = span || { start: input.selectionStart, end: input.selectionEnd };
    input.focus({ preventScroll: true });
    if (span) input.setSelectionRange(span.start, span.end);
    input.scrollTop = scrollTop;
    input.scrollLeft = scrollLeft;
  }

  function capture(event: SyntheticEvent<HTMLTextAreaElement>) {
    if (!selecting.current || busy || inFlight.current || activePreview) return;
    const { value, selectionStart, selectionEnd } = event.currentTarget;
    const ignored = ignoredSelection.current;
    if (ignored?.start === selectionStart && ignored.end === selectionEnd) return;
    ignoredSelection.current = null;
    const selected = readSelection(value, selectionStart, selectionEnd);
    if (!selected) {
      if (target?.span && !needsSelection) close(false);
      return;
    }
    if (active?.span?.start === selected.span.start && active.span.end === selected.span.end && !needsSelection) return;
    setFailure(null);
    setTarget({ before: value, selection: selected.text, span: selected.span });
  }

  const formatted = !editing && !active && hasFormatting(text);

  /** A click opens the text for editing; a selection carries over to it and offers the AI. */
  function openText(event: MouseEvent<HTMLElement>) {
    if ((event.target as Element).closest("a") || !textarea.current) return;
    const chosen = window.getSelection()?.toString() ?? "";
    const span = chosen.trim() ? sourceSpan(text, chosen) : null;
    if (chosen.trim() && !span) return; // Not one clear place in the text: leave the browser's selection alone.
    setEditing(true);
    ignoredSelection.current = span;
    requestAnimationFrame(() => {
      const input = textarea.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      if (!span) return;
      input.setSelectionRange(span.start, span.end);
      if (!busy) setTarget({ before: text, selection: text.slice(span.start, span.end), span });
    });
  }

  async function ask(action: EditAction, instruction: string | null) {
    if (!active || busy || inFlight.current || needsSelection || textarea.current?.value !== active.before) return;
    const token = Symbol();
    inFlight.current = token;
    setPending(true);
    setFailure(null);
    setRequest({ target: active, action, instruction });
    try {
      await props.edit(active.selection, action, instruction, active.span);
    } catch (error) {
      if (inFlight.current === token) setFailure(error instanceof Error ? error.message : "AI lỗi, hãy thử lại.");
    } finally {
      if (inFlight.current === token) {
        inFlight.current = null;
        setPending(false);
      }
    }
  }

  const marks: InlineMark[] = [
    ...(highlights ?? []).map((h) => ({ quote: h.quote, kind: h.kind })),
    ...(props.findings ?? []).filter((f) => f.quote).map((f) => ({ quote: f.quote as string, kind: (f.level === "W" ? "advice" : "block") as MarkKind })),
  ];

  const words = text.split(/\s+/).filter(Boolean).length;
  const level = badge === "H3" ? "h3" : badge === "H2" ? "h2" : null;
  const Heading = level;
  return (
    <section
      className="group relative flex flex-col gap-2"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !active || isComposing(e.nativeEvent)) return;
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }}
    >
      {Heading ? (
        <header className="flex flex-wrap items-center gap-2 pr-0">
          <Heading data-jump="heading" tabIndex={-1} className={`min-w-0 flex-1 font-semibold break-words ${level === "h2" ? "text-2xl" : "text-xl"}`}>{title}</Heading>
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
      <div className={`absolute right-0 -top-8 z-10 flex items-center gap-1.5 rounded-lg border border-line bg-surface px-1.5 py-1 text-xs shadow-sm transition-opacity pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100 ${active || props.undo ? "opacity-100" : "opacity-0"}`}>
        <button type="button" className="link whitespace-nowrap disabled:opacity-50" disabled={busy} onClick={props.rewrite}>
          Viết lại mục
        </button>
        <button
          ref={wholeButton}
          type="button"
          className="link whitespace-nowrap disabled:opacity-50"
          aria-haspopup="dialog"
          aria-pressed={Boolean(active && !active.span)}
          disabled={Boolean(live || busy || pending)}
          onClick={() => {
            if (active && !active.span) close(true);
            else {
              if (request) close(false);
              setTarget({ before: text, selection: "" });
            }
          }}
        >
          Sửa cả mục
        </button>
        {props.undo && (
          <button type="button" className="link whitespace-nowrap disabled:opacity-50" disabled={busy || pending} onClick={props.undo}>
            Hoàn tác
          </button>
        )}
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
          {formatted && (
            // The text box behind it takes the keyboard; the mouse opens it here.
            <div className="cursor-text rounded-lg border border-transparent px-3 py-2 transition-colors hover:border-line" title="Bấm để sửa, bôi đen để nhờ AI" onMouseUp={openText}>
              <MarkdownView text={text} />
            </div>
          )}
          {!formatted && <MarkedText text={text} marks={marks} />}
          <textarea
            ref={textarea}
            data-jump={Heading ? "section" : "intro"}
            aria-label={`Nội dung: ${title}`}
            className={formatted ? "sr-only" : `${field} ${TEXT_BOX} relative block w-full border-transparent bg-transparent hover:border-line focus:border-accent [field-sizing:content]`}
            onFocus={() => setEditing(true)}
            rows={Math.max(3, Math.ceil(text.length / 90) + 1)}
            value={text}
            onChange={(e) => {
              if (target) close(false);
              props.change(e.target.value);
            }}
            onPointerDown={() => {
              selecting.current = true;
              ignoredSelection.current = null;
            }}
            onBlur={() => {
              selecting.current = false;
              setEditing(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Tab" && !e.shiftKey && active && instructionInput.current) {
                e.preventDefault();
                instructionInput.current.focus({ preventScroll: true });
              } else if (e.shiftKey || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a")) {
                selecting.current = true;
                ignoredSelection.current = null;
              }
            }}
            onSelect={capture}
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
      {!streaming && highlights && highlights.length > 0 && <Marks marks={highlights} fill={props.fill} drop={props.drop} busy={busy || !!preview} />}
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
            <button type="button" className={primary} disabled={props.fixing} onClick={props.acceptFix}>
              Nhận
            </button>
            <button type="button" className={button} onClick={props.discardFix}>
              Bỏ
            </button>
          </div>
        </div>
      )}
      {!active && props.editError && <p role="alert" className="text-sm text-danger">{props.editError}</p>}
      {active && (
        <SelectionMenu
          selection={active.selection}
          span={active.span}
          textarea={textarea}
          wholeButton={wholeButton}
          instructionInput={instructionInput}
          preview={activePreview}
          before={active.before}
          busy={busy}
          pending={pending}
          editError={editError}
          needsSelection={needsSelection}
          custom={custom}
          changeCustom={setCustom}
          ask={ask}
          accept={() => {
            if (busy || pending || !activePreview?.done || textarea.current?.value !== active.before) return;
            resetMenu();
            setCustom("");
            props.accept();
            focusTextarea(false);
          }}
          discard={() => close(true)}
          dismissIdle={() => close(false)}
          retry={activeRequest ? () => void ask(activeRequest.action, activeRequest.instruction) : undefined}
        />
      )}
    </section>
  );
}
