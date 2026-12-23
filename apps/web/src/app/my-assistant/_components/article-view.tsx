"use client";

import Link from "next/link";
import { useMemo } from "react";
import { markdownToHtml, type FindingDto, type WrittenArticle } from "@seo/shared";
import { CopyButton } from "./copy-button";
import { MarkdownView } from "./markdown-view";

function Field({ label, value, range }: { label: string; value: string; range?: [number, number] }) {
  const length = [...value].length;
  const fits = !range || (length >= range[0] && length <= range[1]);
  return (
    <div className="flex items-start gap-3 py-2.5">
      <dt className="w-12 shrink-0 pt-1 text-[13px] text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 pt-0.5 text-[15px] [overflow-wrap:anywhere]">
        {value || <span className="text-muted">Chưa có</span>}
        {range && (
          <span className={`ml-2 whitespace-nowrap text-[13px] tabular-nums ${fits ? "text-muted" : "text-orange"}`}>
            {length} ký tự{fits ? "" : `, nên ${range[0]}–${range[1]}`}
          </span>
        )}
      </dd>
      {value && <CopyButton compact label={`Chép ${label}`} text={value} />}
    </div>
  );
}

function Findings({ findings, onFix }: { findings: FindingDto[]; onFix?: () => void }) {
  const blocking = findings.filter((f) => f.level !== "W").length;
  if (findings.length === 0)
    return <p className="border-t border-line px-5 py-3.5 text-[15px] sm:px-7">Bài qua hết các luật kiểm tra.</p>;
  return (
    <details className="group border-t border-line px-5 sm:px-7">
      <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[15px]">
        <span className={blocking ? "font-medium text-danger" : "font-medium"}>
          {blocking ? `${blocking} lỗi cần sửa` : "Không có lỗi chặn"}
        </span>
        {findings.length > blocking && <span className="text-muted">{findings.length - blocking} gợi ý</span>}
        <span className="ml-auto text-accent group-open:hidden">Xem</span>
        <span className="ml-auto hidden text-accent group-open:inline">Thu gọn</span>
      </summary>
      <ul className="flex flex-col gap-3 pb-4">
        {findings.map((finding, i) => (
          <li key={i} className="text-[15px]">
            <span className={`mr-2 text-[13px] font-medium ${finding.level === "W" ? "text-orange" : "text-danger"}`}>
              {finding.level === "W" ? "Gợi ý" : "Lỗi"}
            </span>
            {finding.message}
            {finding.quote && <q className="mt-0.5 block text-sm text-muted">{finding.quote}</q>}
          </li>
        ))}
      </ul>
      {onFix && (
        <button type="button" className="btn btn-primary mb-5 rounded-full" onClick={onFix}>
          Nhờ sửa các mục này
        </button>
      )}
    </details>
  );
}

export function ArticleView({ article, findings, onFix, save, writing }: {
  article: WrittenArticle;
  findings?: FindingDto[];
  onFix?: () => void;
  save?: { articleId?: number; busy: boolean; run: () => void };
  writing?: boolean;
}) {
  const html = useMemo(() => (writing ? "" : markdownToHtml(article.body)), [article.body, writing]);
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-surface">
      {!writing && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3 sm:px-7">
          <CopyButton label="Chép bài" text={html} html={html} />
          <CopyButton label="Chép HTML" text={html} />
          {save &&
            (save.articleId ? (
              <Link href={`/writing/${save.articleId}`} className="btn btn-primary rounded-full">Mở trong Bài viết</Link>
            ) : (
              <button type="button" className="btn btn-primary rounded-full" disabled={save.busy} onClick={save.run}>Lưu vào Bài viết</button>
            ))}
        </div>
      )}
      <dl className="divide-y divide-line px-5 sm:px-7">
        <Field label="Title" value={article.title} range={[50, 60]} />
        <Field label="Meta" value={article.meta} range={[120, 160]} />
        <Field label="Slug" value={article.slug} />
      </dl>
      {findings && <Findings findings={findings} onFix={onFix} />}
      <div className="border-t border-line px-5 py-6 sm:px-7">
        <h2 className="mb-4 text-[26px] leading-tight text-balance">{article.h1 || article.title}</h2>
        <MarkdownView text={article.body} />
      </div>
    </article>
  );
}
