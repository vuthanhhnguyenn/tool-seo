"use client"; // loads one article and switches between outline, article and export

import { type DraftDoc, type OutlineDoc, type RuleReportDto } from "@seo/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { Problem } from "../../../_components/ui";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import type { Tab, WriteProgress } from "../_utils/steps";
import { ArticleHeader } from "./article-header";
import { DraftEditor } from "./draft-editor";
import { ExportTab } from "./export-tab";
import { OutlineEditor } from "./outline-editor";
import { WritingOverview } from "./writing-overview";
import { VersionsDrawer } from "./versions-drawer";

const hasDraftTab = (d: ArticleDetail) => ["writing", "draft", "approved"].includes(d.status);

export function Editor({ articleId }: { articleId: number }) {
  const [detail, setDetail] = useState<ArticleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("outline");
  const [generation, setGeneration] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [autoStart, setAutoStart] = useState(false);
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<WriteProgress | null>(null);
  const [history, setHistory] = useState(false);
  const [checksRequest, setChecksRequest] = useState(0);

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
    setDetail((current) => ({ ...next, researchMode: next.researchMode ?? current?.researchMode }));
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
    // The way back stays while loading or failed, so the user is never stranded.
    return (
      <section className="card flex flex-col gap-3">
        <Link href="/writing" className="link self-start">← Danh sách bài viết</Link>
        {error ? (
          <>
            <h1 className="text-lg font-semibold">Không tải được bài viết #{articleId}</h1>
            <Problem message={error} retry={() => setAttempt((a) => a + 1)} />
          </>
        ) : (
          <div role="status" aria-label="Đang tải bài viết" className="flex flex-col gap-2">
            <h1 className="text-lg font-semibold">Đang tải bài viết #{articleId}</h1>
            <div className="skeleton h-4 w-72" />
            <div className="skeleton h-4 w-60" />
          </div>
        )}
      </section>
    );

  // Step bar: 0 outline, 1 write, 2 check (the checks sit beside the draft), 3 approve and export.
  const openStep = (index: number) => {
    if (index === 0) setTab("outline");
    else if (index === 3) setTab("export");
    else {
      setTab("draft");
      if (index === 2) setChecksRequest((n) => n + 1);
    }
  };

  return (
    <>
      <ArticleHeader detail={detail} tab={tab} notice={notice} progress={progress} openStep={openStep} openHistory={() => setHistory(true)} patch={patch} />
      {tab === "export" && <WritingOverview detail={detail} openChecks={() => openStep(2)} />}
      {/* Kept mounted so unsaved typing survives switching tabs. */}
      <div hidden={tab !== "outline"}>
        <OutlineEditor key={generation} detail={detail} replace={replace} patch={patch} saved={saved} approved={approved} />
      </div>
      {hasDraftTab(detail) && (
        <div hidden={tab !== "draft"}>
          <DraftEditor key={generation} detail={detail} autoStart={autoStart} replace={replace} saved={draftSaved} patch={patch} checksRequest={checksRequest} onProgress={setProgress} />
        </div>
      )}
      {tab === "export" && <ExportTab detail={detail} patch={patch} openDraft={() => setTab("draft")} />}
      {history && <VersionsDrawer articleId={detail.id} close={() => setHistory(false)} restored={replace} />}
    </>
  );
}
