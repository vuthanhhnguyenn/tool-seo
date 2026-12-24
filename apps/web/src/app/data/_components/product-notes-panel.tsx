"use client";

import { useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import { ProductNoteSchema, saveProductNote, type ProductNote } from "@/lib/confirm-product";
import { anything, useLoad } from "@/lib/use-load";
import { SELLS, SellsChoice } from "../../_components/sells-choice";
import { button, Card, field, primary, Problem, Spinner } from "../../_components/ui";

const NotesSchema = z.object({ items: z.array(ProductNoteSchema) });
const EMPTY = { name: "", meaning: "", sells: "unknown", details: "" } as const;

/** What people at Hupuna confirmed about a product: the AI puts it above every other source. */
export function ProductNotesPanel() {
  const { data, error, reload } = useLoad(NotesSchema, "writing/knowledge/products");
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove(note: ProductNote) {
    if (!window.confirm(`Xóa phần đã xác nhận về "${note.name}"? AI sẽ hỏi lại khi viết bài.`)) return;
    setProblem(null);
    try {
      await callBe(anything, `writing/knowledge/products/${note.id}`, { method: "DELETE" });
      reload();
    } catch (cause) {
      setProblem(errorMessage(cause));
    }
  }
  const done = () => {
    setEditing(null);
    reload();
  };

  return (
    <Card title="Sản phẩm đã xác nhận">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">AI tin phần này hơn mọi nguồn khác, kể cả bài trên website.</p>
        <button type="button" className={button} onClick={() => setEditing("")}>Thêm sản phẩm</button>
      </div>
      {error && <Problem message={error} retry={reload} />}
      {problem && <Problem message={problem} />}
      {!data && !error && <Spinner />}
      {editing === "" && <NoteForm note={EMPTY} onDone={done} onCancel={() => setEditing(null)} />}
      {data?.items.length === 0 && editing === null && <p className="text-sm text-muted">Chưa có sản phẩm nào được xác nhận.</p>}
      <ul className="flex flex-col gap-3">
        {data?.items.map((note) => (
          <li key={note.id} className="flex flex-col gap-2 border-t border-line pt-3">
            {editing === note.id ? (
              <NoteForm note={note} renamable={false} onDone={done} onCancel={() => setEditing(null)} />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{note.name} <span className="text-sm font-normal text-muted">{SELLS[note.sells]}</span></p>
                  <div className="flex gap-2">
                    <button type="button" className={button} aria-label={`Sửa ${note.name}`} onClick={() => setEditing(note.id)}>Sửa</button>
                    <button type="button" className={button} aria-label={`Xóa ${note.name}`} onClick={() => remove(note)}>Xóa</button>
                  </div>
                </div>
                <p className="whitespace-pre-line text-sm">{[note.meaning, note.details].filter(Boolean).join("\n")}</p>
              </>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function NoteForm({ note, renamable = true, onDone, onCancel }: {
  note: Omit<ProductNote, "id">;
  renamable?: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { name, meaning, sells, details } = draft;
      await saveProductNote({ name, meaning, sells, details });
      onDone();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Tên sản phẩm
        <input className={field} value={draft.name} maxLength={120} required readOnly={!renamable} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Sản phẩm này là gì
        <textarea className={field} rows={3} value={draft.meaning} maxLength={2000} required onChange={(event) => setDraft({ ...draft, meaning: event.target.value })} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Quy cách, giá, điều cần nhớ
        <textarea className={field} rows={4} value={draft.details} maxLength={4000} onChange={(event) => setDraft({ ...draft, details: event.target.value })} />
      </label>
      <SellsChoice value={draft.sells} onChange={(sells) => setDraft({ ...draft, sells })} />
      {error && <Problem message={error} />}
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={busy}>{busy ? "Đang lưu…" : "Lưu"}</button>
        <button type="button" className={button} disabled={busy} onClick={onCancel}>Hủy</button>
      </div>
    </form>
  );
}
