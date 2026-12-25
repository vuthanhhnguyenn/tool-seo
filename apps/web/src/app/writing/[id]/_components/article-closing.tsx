"use client"; // loads the blocks that stand under the FAQ

import { ArticleClosingSchema } from "@seo/shared";
import { useLoad } from "@/lib/use-load";

/** Same-topic pages and sources, added under the article when it is copied; nothing to edit here. */
export function ArticleClosingBlocks({ base, version }: { base: string; version: number | null }) {
  const { data } = useLoad(ArticleClosingSchema, `${base}/closing?version=${version ?? 0}`);
  if (!data) return null;
  return [
    { title: "Bài viết liên quan", links: data.related },
    { title: "Nguồn tham khảo", links: data.sources },
  ].filter((block) => block.links.length > 0).map((block) => (
    <section key={block.title} className="flex flex-col gap-2">
      <h2 className="text-2xl font-semibold">{block.title}</h2>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {block.links.map((link) => (
          <li key={link.url}>
            <a href={link.url} target="_blank" rel="noopener noreferrer" className="break-words text-accent hover:underline">{link.title}</a>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Tool tự thêm phần này vào cuối bài khi copy hoặc tải file.</p>
    </section>
  ));
}
