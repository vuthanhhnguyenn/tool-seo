"use client"; // one part of the article: the sapo or a section

import type { ArticleSource } from "@seo/shared";
import { useState } from "react";
import { button, field } from "../../../_components/ui";
import { SelectionMenu, type EditAction, type Preview } from "./selection-menu";

export type LivePart = { text: string; state: "writing" | "done" | "incomplete" };

type Props = {
  title: string;
  badge: string;
  text: string;
  sourceIds: string[];
  incomplete: boolean;
  /** Text arriving from the AI right now; replaces the editor while it is there. */
  live?: LivePart;
  busy: boolean;
  preview: Preview | null;
  change: (text: string) => void;
  rewrite: () => void;
  edit: (selection: string, action: EditAction, instruction: string | null) => void;
  accept: () => void;
  discard: () => void;
  loadSources: () => Promise<ArticleSource[]>;
  /** Extra controls under the heading, e.g. sapo ideas. */
  extra?: React.ReactNode;
};

export function DraftSection(props: Props) {
  const { title, badge, text, sourceIds, incomplete, live, busy, preview } = props;
  const [selection, setSelection] = useState("");
  const [asked, setAsked] = useState("");
  const [menu, setMenu] = useState(false);
  const [sources, setSources] = useState<ArticleSource[] | null>(null);
  const [problem, setProblem] = useState("");
  const unfinished = live ? live.state === "incomplete" : incomplete;
  // A selection that was edited away no longer counts.
  const selected = selection && text.includes(selection) ? selection : "";

  async function toggleSources() {
    if (sources) return setSources(null);
    try {
      setSources((await props.loadSources()).filter((s) => sourceIds.includes(s.id)));
      setProblem("");
    } catch {
      setProblem("Không đọc được nguồn, kiểm tra BE đang chạy");
    }
  }

  return (
    <section className="card flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <span className="badge badge-blue">{badge}</span>
        <h2 className="flex-1 font-semibold">{title}</h2>
        {live?.state === "writing" && <span className="badge badge-orange progress-busy"><span className="spinner" aria-hidden="true" />Đang viết…</span>}
        {unfinished && <span className="badge badge-danger">Chưa xong, hãy viết lại</span>}
      </header>
      {props.extra}
      {live ? (
        <p aria-live="polite" className="min-h-12 text-sm leading-6 whitespace-pre-wrap">
          {live.text}
          {live.state === "writing" && <span className="progress-busy">▍</span>}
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
      <footer className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={props.rewrite}>
          Viết lại mục
        </button>
        <button type="button" className={button} aria-pressed={menu} disabled={busy && !preview} onClick={() => setMenu((m) => !m)}>
          Nhờ AI sửa
        </button>
        <button type="button" className={button} onClick={toggleSources}>
          {sources ? "Ẩn nguồn" : "Xem nguồn"}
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
      {problem && <p className="text-sm text-danger">{problem}</p>}
      {sources && (
        <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto text-sm">
          {sources.length === 0 && <li className="text-muted">Mục này không dùng nguồn nào.</li>}
          {sources.map((s) => (
            <li key={s.id} className="rounded-lg border border-line bg-raised p-2 whitespace-pre-wrap">
              <span className="text-muted">{s.id}</span> {s.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
