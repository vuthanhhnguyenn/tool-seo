"use client"; // earlier versions of the outline and the article, with restore

import { VersionContentSchema, VersionSummarySchema, type ArticleDetail } from "@seo/shared";
import { ArticleDetailSchema } from "../../_utils/article-contract";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { useLoad } from "@/lib/use-load";
import { SidePanel } from "../../../research/[id]/_components/side-panel";
import { button, primary, Problem } from "../../../_components/ui";
import { outlineText } from "../_utils/outline-ops";

const Versions = VersionSummarySchema.array();
const KIND = { outline: "Dàn ý", draft: "Bài viết" };

type Props = { articleId: number; close: () => void; restored: (next: ArticleDetail) => void };

export function VersionsDrawer({ articleId, close, restored }: Props) {
  const base = `writing/articles/${articleId}`;
  const list = useLoad(Versions, `${base}/versions`);
  const [open, setOpen] = useState<{ id: number; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function show(id: number) {
    setError(null);
    try {
      const v = await callBe(VersionContentSchema, `${base}/versions/${id}`);
      const text =
        "draft" in v.content
          ? [v.content.draft.title, v.content.draft.intro, ...v.content.draft.sections.map((s) => `${s.heading}\n${s.text}`)].join("\n\n")
          : outlineText(v.content);
      setOpen({ id, text });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function restore(id: number) {
    if (!window.confirm("Khôi phục bản này? Bản hiện tại vẫn còn trong lịch sử.")) return;
    try {
      restored(await callBe(ArticleDetailSchema, `${base}/versions/${id}/restore`, { method: "POST" }));
      close();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <SidePanel title="Lịch sử phiên bản" close={close}>
      {list.error && <Problem message={list.error} retry={list.reload} />}
      {error && <Problem message={error} />}
      {!list.data && !list.error && (
        <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
          <div className="skeleton h-4 w-48" />
          <div className="skeleton h-4 w-72" />
          <div className="skeleton h-4 w-60" />
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {list.data?.map((v) => (
          <li key={v.id} className="flex flex-col gap-2 rounded-lg border border-line p-2">
            <button type="button" className="text-left" onClick={() => (open?.id === v.id ? setOpen(null) : show(v.id))}>
              <span className="font-medium">
                {KIND[v.kind]} · {v.note}
              </span>
              <span className="block text-muted">
                {v.author === "ai" ? "AI" : v.createdBy} · {new Date(v.createdAt).toLocaleString("vi-VN")}
              </span>
            </button>
            {open?.id === v.id && (
              <>
                <p className="max-h-72 overflow-y-auto rounded bg-raised p-2 whitespace-pre-wrap">{open.text}</p>
                <div className="flex gap-2">
                  <button type="button" className={primary} onClick={() => restore(v.id)}>
                    Khôi phục
                  </button>
                  <button type="button" className={button} onClick={() => setOpen(null)}>
                    Đóng bản xem
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </SidePanel>
  );
}
