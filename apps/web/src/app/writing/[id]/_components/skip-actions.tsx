"use client"; // "Cho qua" on a rule finding of the outline or the article: any level, with a reason

import { useState } from "react";
import { sameSkip } from "../_utils/draft-stream";
import { type ArticleDetail, type FindingDto } from "@seo/shared";
import { ArticleDetailSchema } from "../../_utils/article-contract";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button } from "../../../_components/ui";

type Props = {
  detail: ArticleDetail;
  finding: FindingDto;
  patch: (part: Partial<ArticleDetail>) => void;
  fail: (message: string) => void;
  disabled?: boolean;
  draftVersionId?: number | null;
};

export function SkipActions({ detail, finding, patch, fail, disabled, draftVersionId }: Props) {
  const base = `writing/articles/${detail.id}`;
  const skipped = detail.skips.find((s) => sameSkip(finding, s, (draftVersionId == null ? detail.outlineReport : detail.draftReport)?.findings));
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const identity = { ruleId: finding.ruleId, quote: finding.quote ?? null, target: finding.target, expectedVersionId: draftVersionId ?? detail.outlineVersionId };
  async function skip() {
    if (!reason || reason.trim().length < 5 || busy) return;
    setBusy(true);
    try {
      const next = await callBe(ArticleDetailSchema, `${base}/skips`, jsonBody("POST", { ...identity, reason: reason.trim() }));
      setReason(null);
      patch({ skips: next.skips });
    } catch (cause) {
      fail(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function unskip() {
    setBusy(true);
    try {
      const next = await callBe(ArticleDetailSchema, `${base}/skips`, jsonBody("DELETE", identity));
      patch({ skips: next.skips, status: next.status, approvedVersionId: next.approvedVersionId });
    } catch (cause) {
      fail(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (skipped)
    return (
      <>
        <span className="badge">Đã cho qua: {skipped.reason}</span>
        <button type="button" className="link" disabled={busy || disabled} onClick={unskip}>
          Hủy cho qua
        </button>
      </>
    );
  if (reason !== null) return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <label className="w-full text-sm">
        Lý do cho qua (ít nhất 5 ký tự)
        <textarea autoFocus className="field" value={reason} rows={2} onChange={e => setReason(e.target.value)} />
      </label>
      <button type="button" className={button} disabled={disabled || busy || reason.trim().length < 5} onClick={skip}>Xác nhận</button>
      <button type="button" className="link" disabled={busy} onClick={() => setReason(null)}>Hủy</button>
    </div>
  );
  return (
    <button type="button" className={button} disabled={disabled || busy} onClick={() => setReason("")}>
      Cho qua
    </button>
  );
}
