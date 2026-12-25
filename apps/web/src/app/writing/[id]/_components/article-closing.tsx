"use client"; // the blocks that stand under the FAQ

import type { ArticleClosing } from "@seo/shared";

/** The sources, added under the article when it is copied; nothing to edit here. */
export function ArticleClosingBlocks({ data }: { data: ArticleClosing | null }) {
  if (!data?.sources.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-2xl font-semibold">Nguồn tham khảo</h2>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {data.sources.map((link) => (
          <li key={link.url}>
            <a href={link.url} target="_blank" rel="noopener noreferrer" className="break-words text-accent hover:underline">{link.title}</a>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Tool tự thêm phần này vào cuối bài khi copy hoặc tải file.</p>
    </section>
  );
}
