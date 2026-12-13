"use client"; // "Cho qua" on a rule finding of the outline or the article: any level, with a reason

import { type ArticleDetail, type FindingDto } from "@seo/shared";
import { ArticleDetailSchema } from "../../_utils/article-contract";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody } from "@/lib/use-load";
import { button } from "../../../_components/ui";

type Props = {
  detail: ArticleDetail;
  finding: FindingDto;
  patch: (part: Partial<ArticleDetail>) => void;
  fail: (message: string) => void;
  disabled?: boolean;
};

export function SkipActions({ detail, finding, patch, fail, disabled }: Props) {
  const base = `writing/articles/${detail.id}`;
  const skipped = detail.skips.find((s) => s.ruleId === finding.ruleId && (s.quote ?? "") === (finding.quote ?? ""));

  async function skip() {
    const reason = window.prompt("Vì sao cho qua lỗi này? (ít nhất 5 ký tự)")?.trim();
    if (!reason) return;
    if (reason.length < 5) return fail("Lý do cần ít nhất 5 ký tự");
    try {
      const next = await callBe(ArticleDetailSchema, `${base}/skips`, jsonBody("POST", { ruleId: finding.ruleId, quote: finding.quote ?? null, reason }));
      patch({ skips: next.skips });
    } catch (cause) {
      fail(errorMessage(cause));
    }
  }

  async function unskip() {
    const query = new URLSearchParams({ ruleId: finding.ruleId });
    if (finding.quote) query.set("quote", finding.quote);
    try {
      await callBe(anything, `${base}/skips?${query}`, { method: "DELETE" });
      const next = await callBe(ArticleDetailSchema, base);
      patch({ skips: next.skips, status: next.status, approvedVersionId: next.approvedVersionId });
    } catch (cause) {
      fail(errorMessage(cause));
    }
  }

  if (skipped)
    return (
      <>
        <span className="badge">Đã cho qua: {skipped.reason}</span>
        <button type="button" className="link" onClick={unskip}>
          Hủy cho qua
        </button>
      </>
    );
  return (
    <button type="button" className={button} disabled={disabled} onClick={skip}>
      Cho qua
    </button>
  );
}
