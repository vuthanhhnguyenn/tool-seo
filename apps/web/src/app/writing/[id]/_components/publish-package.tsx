"use client"; // everything to paste into WordPress and Rank Math, in the order the editor asks for it

import type { ExportPackage } from "@seo/shared";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { errorMessage } from "@/lib/be-client";
import { button, field } from "../../../_components/ui";
import { fetchImageDataUrls, insertLocalImagesIntoHtml } from "../_utils/embed-images";
import { closingHtml, focusKeywords, fullHtml, RANK_MATH_OUTSIDE, rankMathChecks } from "../_utils/pack-contents";

/** The article body with its pictures inside, ready for the visual editor of WordPress. */
export async function richHtml(articleId: number, pack: ExportPackage, sections: { heading: string }[]) {
  const { dataUrls, missing } = await fetchImageDataUrls(articleId, pack.images);
  const closing = closingHtml(pack);
  return { html: `${insertLocalImagesIntoHtml(pack.html, pack.images, dataUrls, sections)}${closing && `\n${closing}`}`, missing };
}

const STATE = { ok: "Đạt", part: "Được một phần điểm", no: "Chưa đạt" } as const;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Props = { articleId: number; pack: ExportPackage; sections: { heading: string }[]; copy: () => void; busy: boolean };

export function PublishPackage({ articleId, pack, sections, copy, busy }: Props) {
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState("");
  const h1 = (pack.h1 ?? "").trim() || pack.title;
  const checks = rankMathChecks(pack);
  const passed = checks.filter((check) => check.state === "ok").length;
  const parts = ([
    ["Thân bài", pack.html], ["Câu hỏi thường gặp", pack.faqHtml], ["Bài viết liên quan", pack.relatedHtml], ["Nguồn tham khảo", pack.sourcesHtml],
  ] as const).filter(([, html]) => html.trim());

  async function download() {
    setPreparing(true);
    setProblem("");
    try {
      const { html: body, missing } = await richHtml(articleId, pack, sections);
      const meta = pack.meta.trim() ? `\n<meta name="description" content="${escapeHtml(pack.meta.trim())}">` : "";
      const schema = pack.faqSchema.trim() ? `\n${pack.faqSchema.trim()}` : "";
      const html = `<!doctype html>\n<html lang="vi">\n<head>\n<meta charset="utf-8">\n<title>${escapeHtml(pack.title)}</title>${meta}${schema}\n</head>\n<body>\n<h1>${escapeHtml(h1)}</h1>\n${body}\n</body>\n</html>\n`;
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      Object.assign(document.createElement("a"), { href: url, download: `${pack.slug || "bai-viet"}.html` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (missing) setProblem(`File đã tải thiếu ${missing} ảnh không đọc được. Hãy thử tải lại.`);
    } catch (cause) {
      setProblem(`Không tạo được file: ${errorMessage(cause)}`);
    } finally {
      setPreparing(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="flex flex-col gap-2" aria-label="Kiểm tra theo Rank Math">
        <p className="text-sm font-medium">Kiểm tra theo Rank Math: đạt {passed}/{checks.length}</p>
        <ul className="grid gap-x-5 gap-y-1 text-sm sm:grid-cols-2 xl:grid-cols-3">
          {checks.map((check) => (
            <li key={check.label} className={check.state === "ok" ? "text-ok" : "text-warn"}>{STATE[check.state]}: {check.label}</li>
          ))}
        </ul>
        <details className="review-more">
          <summary>Mục Rank Math chấm mà tool không quyết định được</summary>
          <ul className="flex max-w-[70ch] list-disc flex-col gap-1 pl-5 pt-3 text-sm text-muted">
            {RANK_MATH_OUTSIDE.map((text) => <li key={text}>{text}</li>)}
          </ul>
        </details>
      </section>

      <Step number={1} title="Tiêu đề và đường dẫn">
        <Row label="Tiêu đề bài viết" text={h1} />
        <Row label="Đường dẫn (slug)" text={pack.slug} />
      </Step>

      <Step number={2} title="Nội dung">
        <p className="max-w-[70ch] text-sm text-muted">
          Cách nhanh nhất là copy bài có ảnh rồi dán bằng Ctrl+V vào tab Trực quan. HTML đầy đủ dán vào tab Văn bản, đã gồm câu hỏi thường gặp, bài liên quan, nguồn và schema, nhưng không kèm ảnh.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={button} disabled={busy || preparing} onClick={copy}>Copy bài có ảnh</button>
          <Copy text={fullHtml(pack)} label="Copy HTML đầy đủ" />
          <button type="button" className={button} disabled={preparing} onClick={() => void download()}>{preparing ? "Đang chuẩn bị…" : "Tải file .html"}</button>
        </div>
        {problem && <p role="status" className="text-sm text-warn">{problem}</p>}
        <details className="review-more">
          <summary>Copy từng phần HTML</summary>
          <div className="flex flex-col gap-3 pt-3">
            {parts.map(([label, html]) => <Row key={label} label={label} text={html} rows={6} />)}
          </div>
        </details>
      </Step>

      <Step number={3} title="Ô Rank Math dưới bài">
        <Row label="Focus Keyword" text={focusKeywords(pack).join(", ")} />
        <Row label="Title SEO" text={pack.title} />
        <Row label="Description" text={pack.meta} rows={2} />
      </Step>

      {pack.faqSchema.trim() && (
        <Step number={4} title="Schema câu hỏi thường gặp">
          <p className="max-w-[70ch] text-sm text-muted">
            Chỉ cần khi bạn dán bằng tab Trực quan. Mở tab Văn bản, dán vào cuối bài rồi đăng luôn. Tài khoản WordPress phải là quản trị hoặc biên tập, nếu không WordPress sẽ tự xóa đoạn này.
          </p>
          <div><Copy text={pack.faqSchema} label="Copy schema" /></div>
        </Step>
      )}

      {(pack.inbound.length > 0 || pack.cluster.length > 0) && (
        <Step number={pack.faqSchema.trim() ? 5 : 4} title="Sau khi đăng, gắn link trong cụm bài">
          {pack.inbound.length > 0 && (
            <div className="flex flex-col gap-1 text-sm">
              <p className="text-muted">Mở các bài cũ này trên website và gắn link về bài mới, dùng đúng chữ gợi ý:</p>
              <ul className="flex flex-col gap-1">
                {pack.inbound.map((link) => (
                  <li key={link.url} className="min-w-0 break-words">
                    <a className="text-accent hover:underline" href={link.url} target="_blank" rel="noopener noreferrer">{link.title}</a>, chữ gắn link: “{link.anchor}”
                  </li>
                ))}
              </ul>
            </div>
          )}
          {pack.cluster.length > 0 && (
            <div className="flex flex-col gap-1 text-sm">
              <p className="text-muted">Bài cùng chủ đề đã viết trong tool, nên trỏ link qua lại khi cả hai đã đăng:</p>
              <ul className="flex flex-col gap-1">
                {pack.cluster.map((article) => (
                  <li key={article.id}><Link className="text-accent hover:underline" href={`/writing/${article.id}`}>{article.keyword}</Link>, {article.approved ? "đã duyệt" : "chưa duyệt"}</li>
                ))}
              </ul>
            </div>
          )}
        </Step>
      )}
    </div>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 border-t border-line pt-4">
      <h3 className="font-semibold">{number}. {title}</h3>
      {children}
    </section>
  );
}

function Row({ label, text, rows = 1 }: { label: string; text: string; rows?: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{label}</span>
        <Copy text={text} label="Copy" context={label} />
      </div>
      {rows === 1
        ? <input readOnly aria-label={label} className={field} value={text} />
        : <textarea readOnly aria-label={label} rows={rows} className={field} value={text} />}
    </div>
  );
}

function Copy({ text, label, context }: { text: string; label: string; context?: string }) {
  const [done, setDone] = useState("");
  return (
    <button
      type="button"
      className={`${button} shrink-0`}
      aria-label={context ? `${done || label} · ${context}` : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone("Đã copy");
        } catch {
          setDone("Không copy được");
        }
        setTimeout(() => setDone(""), 2000);
      }}
    >
      {done || label}
    </button>
  );
}
