"use client"; // link suggestions the user accepts or drops one by one, and the links already chosen

import { LinkSuggestionsSchema, type DraftDoc, type DraftLink, type LinkSuggestion } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, primary, Problem, TaskLoading } from "../../../_components/ui";
import { acceptSuggestion, freshSuggestions, isStale, removeLink, textsOf } from "../_utils/links";

type Props = {
  base: string;
  doc: DraftDoc;
  /** Current draft version: suggestions stored by the writer count only when they were made for it. */
  draftVersionId: number | null;
  /** Saves the text first so the server reads the same article the user sees. */
  flush: () => Promise<boolean>;
  busy: boolean;
  saveLinks: (links: DraftLink[]) => Promise<void>;
};

const KIND = { internal: "Nội bộ", external: "Link ngoài" } as const;

export function LinkPanel({ base, doc, draftVersionId, flush, busy, saveLinks }: Props) {
  const [suggestions, setSuggestions] = useState<LinkSuggestion[]>(() => freshSuggestions(doc, draftVersionId));
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const texts = textsOf(doc);
  const where = (index: number) => (index === -1 ? "Mở bài" : (doc.draft.sections[index]?.heading ?? `Mục ${index + 1}`));

  async function suggest() {
    setError(null);
    setNote("");
    setLoading(true);
    try {
      if (!(await flush())) throw new Error("Chưa lưu được bài, hãy thử lại");
      const got = await callBe(LinkSuggestionsSchema, `${base}/draft/links/suggest`, jsonBody("POST", {}));
      setSuggestions(got.suggestions);
      setNote(got.note);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  async function change(next: DraftLink[], done?: () => void) {
    setError(null);
    try {
      await saveLinks(next);
      done?.();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <section id="part-links" className="card flex scroll-mt-4 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Link trong bài</h2>
        <button type="button" className={suggestions.length ? button : primary} disabled={busy || loading} onClick={suggest}>
          {loading && <span className="spinner" aria-hidden="true" />}
          Gợi ý link
        </button>
      </div>
      {error && <Problem message={error} />}
      {note && <p className="text-sm text-muted">{note}</p>}
      {loading && <TaskLoading label="Đang tìm gợi ý liên kết…" detail="Bạn có thể xem từng gợi ý rồi chọn nhận hoặc bỏ." />}
      {suggestions.length > 0 && (
        <ul className="flex flex-col gap-2">
          {suggestions.map((s) => (
            <li key={s.url} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2 text-sm">
              <span className="badge">{KIND[s.kind]}</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">“{s.anchor}”</span> trong {where(s.sectionIndex)} → {s.title}
                <span className="block text-muted">{s.reason}</span>
              </span>
              <button type="button" className={primary} disabled={busy} onClick={() => change(acceptSuggestion(doc.links, s), () => setSuggestions((all) => all.filter((x) => x !== s)))}>
                Nhận
              </button>
              <button type="button" className={button} onClick={() => setSuggestions((all) => all.filter((x) => x !== s))}>
                Bỏ
              </button>
            </li>
          ))}
        </ul>
      )}
      {doc.links.length === 0 ? (
        <p className="text-sm text-muted">Chưa chọn link nào. Link được ghép vào HTML khi xuất, văn bản trong ô soạn không đổi.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm">
          {doc.links.map((l, i) => (
            <li key={`${l.url}-${i}`} className="flex flex-wrap items-center gap-2 rounded-md border border-line px-2 py-1">
              <span className="badge">{KIND[l.kind]}</span>
              <span className="min-w-0 flex-1 break-words">
                <span className="font-medium">“{l.anchor}”</span> trong {where(l.sectionIndex)} → <span className="text-muted">{l.url}</span>
                {isStale(l, texts) && <span className="block text-danger">Chữ này đã bị sửa, link sẽ không được xuất.</span>}
              </span>
              <button type="button" className={button} disabled={busy} onClick={() => change(removeLink(doc.links, i))}>
                Xóa
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
