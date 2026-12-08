"use client"; // loads one article and switches between outline, article and export

import { ArticleDetailSchema, type ArticleDetail, type DraftDoc, type OutlineDoc, type RuleReportDto } from "@seo/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { button, Problem } from "../../../_components/ui";
import { DraftEditor } from "./draft-editor";
import { ExportTab } from "./export-tab";
import { OutlineEditor } from "./outline-editor";
import { VersionsDrawer } from "./versions-drawer";

type Tab = "outline" | "draft" | "export";

const hasDraftTab = (d: ArticleDetail) => ["writing", "draft", "approved"].includes(d.status);

export function Editor({ articleId }: { articleId: number }) {
  const [detail, setDetail] = useState<ArticleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("outline");
  const [generation, setGeneration] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [autoStart, setAutoStart] = useState(false);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState(false);

  useEffect(() => {
    let active = true;
    callBe(ArticleDetailSchema, `writing/articles/${articleId}`)
      .then((got) => {
        if (!active) return;
        setDetail(got);
        setError(null);
        if (got.draft) setTab("draft");
      })
      .catch((cause) => active && setError(errorMessage(cause)));
    return () => {
      active = false;
    };
  }, [articleId, attempt]);

  // The article changed as a whole: the editors start again from it.
  const replace = useCallback((next: ArticleDetail, message = "") => {
    setDetail(next);
    setAutoStart(false);
    setNotice(message);
    setGeneration((g) => g + 1);
  }, []);

  const patch = useCallback((part: Partial<ArticleDetail>) => setDetail((d) => d && { ...d, ...part }), []);

  const draftSaved = useCallback((draft: DraftDoc, draftReport: RuleReportDto, draftVersionId: number) => {
    setDetail((d) => d && { ...d, draft, draftReport, draftVersionId, approvedVersionId: null, status: "draft" });
  }, []);

  const saved = useCallback((outline: OutlineDoc, outlineReport: RuleReportDto, outlineVersionId: number) => {
    setDetail((d) => d && { ...d, outline, outlineReport, outlineVersionId, approvedVersionId: null, status: d.draft ? "draft" : "outline_review" });
  }, []);

  const approved = useCallback(
    (next: ArticleDetail) => {
      replace(next);
      setAutoStart(true);
      setTab("draft");
    },
    [replace],
  );

  if (!detail)
    return error ? (
      <Problem message={error} retry={() => setAttempt((a) => a + 1)} />
    ) : (
      <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
        <div className="skeleton h-4 w-48" />
        <div className="skeleton h-4 w-72" />
        <div className="skeleton h-4 w-60" />
      </div>
    );

  const tabs: { id: Tab; label: string; enabled: boolean }[] = [
    { id: "outline", label: "Dàn ý", enabled: true },
    { id: "draft", label: "Bài viết", enabled: hasDraftTab(detail) },
    { id: "export", label: "Duyệt và xuất", enabled: detail.draft !== null },
  ];

  return (
    <>
      <p className="text-sm text-muted">
        <Link href="/writing" className="link">
          Danh sách bài
        </Link>
        {" · "}Từ khóa chính: <strong>{detail.focusKeyword}</strong>
        <button type="button" className={`${button} ml-3`} onClick={() => setHistory(true)}>
          Lịch sử bản
        </button>
      </p>
      {notice && <p role="status" className="hint">{notice}</p>}
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} disabled={!t.enabled} className="disabled:opacity-40" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {/* Kept mounted so unsaved typing survives switching tabs. */}
      <div hidden={tab !== "outline"}>
        <OutlineEditor key={generation} detail={detail} replace={replace} patch={patch} saved={saved} approved={approved} />
      </div>
      {hasDraftTab(detail) && (
        <div hidden={tab !== "draft"}>
          <DraftEditor key={generation} detail={detail} autoStart={autoStart} replace={replace} saved={draftSaved} patch={patch} />
        </div>
      )}
      {tab === "export" && <ExportTab detail={detail} patch={patch} openDraft={() => setTab("draft")} />}
      {history && <VersionsDrawer articleId={detail.id} close={() => setHistory(false)} restored={replace} />}
    </>
  );
}
