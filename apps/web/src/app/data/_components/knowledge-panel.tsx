"use client";

import { useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody, useLoad } from "@/lib/use-load";
import { StatusBadge } from "../../_components/status";
import { button, Card, field, primary, Problem, Spinner } from "../../_components/ui";

const KnowledgeDocSchema = z.object({
  slug: z.string(),
  keywords: z.array(z.string()),
  body: z.string(),
  chars: z.number(),
  updatedAt: z.string(),
});

const KnowledgeListSchema = z.object({
  items: z.array(KnowledgeDocSchema),
});

type KnowledgeDoc = z.infer<typeof KnowledgeDocSchema>;

const MAX_CHARS = 12000;

function toSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function KnowledgePanel() {
  const { data, error, reload } = useLoad(KnowledgeListSchema, "writing/knowledge");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const items = data?.items ?? [];
  const activeDoc = creating
    ? null
    : items.find((item) => item.slug === selectedSlug) ?? items[0] ?? null;

  return (
    <Card title="Tài liệu sản phẩm cho AI viết bài">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          AI tự động nạp các tài liệu khớp từ khóa để đưa đúng thông số sản xuất, quy cách và chính sách của Hupuna vào bài viết.
        </p>
        <button
          type="button"
          className={button}
          onClick={() => {
            setCreating(true);
            setSelectedSlug(null);
          }}
        >
          + Thêm tài liệu
        </button>
      </div>

      {error && <Problem message={error} retry={reload} />}
      {!data && !error && (
        <div role="status" aria-label="Đang tải" className="grid gap-2">
          <Spinner label="Đang tải" />
          <div className="skeleton h-4 w-2/3" />
          <div className="skeleton h-4 w-1/2" />
        </div>
      )}

      {data && (
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div className="flex max-h-[26rem] flex-col gap-1 overflow-y-auto rounded-lg border border-line bg-raised/40 p-2">
            {items.length === 0 && (
              <p className="p-2 text-sm text-muted">Chưa có tài liệu nào. Bấm “+ Thêm tài liệu” để tạo mới.</p>
            )}
            {items.map((doc) => {
              const isSelected = !creating && activeDoc?.slug === doc.slug;
              return (
                <button
                  key={doc.slug}
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setSelectedSlug(doc.slug);
                  }}
                  className={`flex flex-col gap-0.5 rounded-md px-2.5 py-2 text-left transition ${
                    isSelected ? "bg-accent text-on-accent" : "hover:bg-raised"
                  }`}
                >
                  <span className="truncate text-sm font-medium">{doc.slug}.md</span>
                  <span className={`truncate text-xs ${isSelected ? "text-white/80" : "text-muted"}`}>
                    {doc.keywords.length} từ khóa · {doc.chars.toLocaleString("vi-VN")} ký tự
                  </span>
                </button>
              );
            })}
          </div>

          <div className="min-w-0">
            {creating || activeDoc ? (
              <KnowledgeEditor
                key={creating ? "__new__" : `${activeDoc?.slug}:${activeDoc?.updatedAt}`}
                doc={activeDoc}
                isNew={creating}
                onSaved={(savedSlug) => {
                  setCreating(false);
                  setSelectedSlug(savedSlug);
                  reload();
                }}
                onDeleted={() => {
                  setCreating(false);
                  setSelectedSlug(null);
                  reload();
                }}
                onCancel={() => setCreating(false)}
              />
            ) : (
              <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">
                Chọn một tài liệu bên trái để xem hoặc chỉnh sửa.
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function KnowledgeEditor({
  doc,
  isNew,
  onSaved,
  onDeleted,
  onCancel,
}: {
  doc: KnowledgeDoc | null;
  isNew: boolean;
  onSaved: (slug: string) => void;
  onDeleted: () => void;
  onCancel: () => void;
}) {
  const [slugInput, setSlugInput] = useState(doc?.slug ?? "");
  const [keywordsText, setKeywordsText] = useState(doc ? doc.keywords.join(", ") : "");
  const [body, setBody] = useState(doc?.body ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const normalizedSlug = isNew ? toSlug(slugInput) : (doc?.slug ?? "");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!normalizedSlug) {
      setNotice({ ok: false, text: "Nhập tên file hợp lệ (ví dụ: 10-hop-xe-mo)." });
      return;
    }
    const keywords = keywordsText
      .split(/[,\n]/)
      .map((k) => k.trim())
      .filter(Boolean);
    if (keywords.length === 0) {
      setNotice({ ok: false, text: "Nhập ít nhất 1 từ khóa kích hoạt, cách nhau bằng dấu phẩy." });
      return;
    }
    if (!body.trim()) {
      setNotice({ ok: false, text: "Nội dung tài liệu không được để trống." });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const saved = await callBe(
        KnowledgeDocSchema,
        `writing/knowledge/${encodeURIComponent(normalizedSlug)}`,
        jsonBody("PUT", { keywords, body }),
      );
      setNotice({ ok: true, text: "Đã lưu tài liệu" });
      onSaved(saved.slug);
    } catch (cause) {
      setNotice({ ok: false, text: errorMessage(cause) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!doc) return;
    if (!window.confirm(`Xóa tài liệu "${doc.slug}.md"? AI sẽ không đọc file này khi viết bài nữa.`)) return;
    setBusy(true);
    setNotice(null);
    try {
      await callBe(anything, `writing/knowledge/${encodeURIComponent(doc.slug)}`, { method: "DELETE" });
      onDeleted();
    } catch (cause) {
      setNotice({ ok: false, text: errorMessage(cause) });
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {isNew ? (
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            Tên file (không dấu, dùng gạch ngang)
            <input
              className={field}
              placeholder="Ví dụ: 10-hop-xe-mo-nhanh"
              value={slugInput}
              onChange={(e) => setSlugInput(e.target.value)}
              required
            />
            {slugInput && <span className="text-xs text-muted">Sẽ lưu thành: {normalizedSlug || "—"}.md</span>}
          </label>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-text">{doc?.slug}.md</span>
            <span className="badge">{body.length.toLocaleString("vi-VN")} / {MAX_CHARS.toLocaleString("vi-VN")} ký tự</span>
          </div>
        )}
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Từ khóa kích hoạt (cách nhau bằng dấu phẩy)
        <input
          className={field}
          placeholder="Ví dụ: hộp carton, thùng carton, sóng b, sóng e"
          value={keywordsText}
          onChange={(e) => setKeywordsText(e.target.value)}
          required
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="flex items-center justify-between gap-2">
          <span>Nội dung tài liệu (Markdown)</span>
          <span className="text-xs tabular-nums text-muted">
            {body.length.toLocaleString("vi-VN")} / {MAX_CHARS.toLocaleString("vi-VN")}
          </span>
        </span>
        <textarea
          className={`${field} font-mono text-xs leading-relaxed`}
          rows={11}
          maxLength={MAX_CHARS}
          placeholder="# Tên sản phẩm&#10;- Quy cách, chất liệu, độ dày..."
          value={body}
          onChange={(e) => setBody(e.target.value)}
          required
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={primary} disabled={busy}>
            {busy && <Spinner />}
            {busy ? "Đang lưu..." : isNew ? "Tạo tài liệu" : "Lưu thay đổi"}
          </button>
          {isNew && (
            <button type="button" className={button} disabled={busy} onClick={onCancel}>
              Hủy
            </button>
          )}
          {notice && (
            <span role={notice.ok ? "status" : "alert"} className={`text-sm ${notice.ok ? "" : "text-danger"}`}>
              {notice.ok ? <StatusBadge tone="done" label={notice.text} /> : notice.text}
            </span>
          )}
        </div>
        {!isNew && doc && (
          <button type="button" className={`${button} text-danger`} disabled={busy} onClick={remove}>
            Xóa file
          </button>
        )}
      </div>
    </form>
  );
}
