"use client";

import type { ArticleSeriesResult } from "@seo/shared";
import Link from "next/link";
import { button, Card, primary } from "../../_components/ui";

/** Shown once the articles exist: the writing goes on without this page. */
export function SeriesStarted({ keyword, series }: { keyword: string; series: ArticleSeriesResult }) {
  return (
    <Card title={`Đang viết ${series.articles.length} bài cho “${keyword}”`}>
      <p className="text-sm text-muted">
        AI viết lần lượt từng bài, từ dàn ý tới bản nháp. Bạn có thể đóng trang này, bài viết xong nằm trong danh sách Bài viết.
      </p>
      <ol className="divide-y divide-line">
        {series.articles.map(({ id, angle }) => (
          <li key={id} className="py-2">
            <Link href={`/writing/${id}`} className="link font-medium">{angle}</Link>
          </li>
        ))}
      </ol>
      <p className="hint">
        Các bài cùng một từ khóa chính sẽ tranh thứ hạng với nhau. Bạn nên chọn một bài tốt nhất để đăng, bài khác muốn đăng thì đổi sang từ khóa chính riêng.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link href="/writing" className={primary}>Xem danh sách bài</Link>
        <Link href="/writing/new" className={button} onClick={() => window.setTimeout(() => window.location.reload(), 0)}>Tạo bài khác</Link>
      </div>
    </Card>
  );
}
