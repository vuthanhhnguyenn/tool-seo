"use client";

import { useLoad } from "@/lib/use-load";
import { field, Problem } from "../../_components/ui";
import { WritingSummarySchema } from "../_utils/article-contract";
import { hasApprovedBatchOutline } from "../_utils/batch-api";

const Articles = WritingSummarySchema.array();

export function BatchOutlinePicker({ full, loading, onSelect }: {
  full: boolean;
  loading: boolean;
  onSelect: (articleId: number) => void;
}) {
  const articles = useLoad(Articles, "writing/articles");
  const eligible = articles.data?.filter(({ status }) => hasApprovedBatchOutline(status));
  return (
    <div className="grid gap-1">
      <p className="hint">Chế độ Live dùng lại dàn ý đã duyệt của bài đã có và chốt phiên bản dàn ý cho lượt viết.</p>
      <label className="grid gap-1">
        <span className="font-medium">Bài viết có dàn ý đã lưu</span>
        <select className={field} value="" disabled={full || !eligible?.length || !!articles.error}
          onChange={(event) => { if (event.target.value) onSelect(Number(event.target.value)); }}>
          <option value="">Chọn bài viết</option>
          {eligible?.map(({ id, title, focusKeyword }) => (
            <option key={id} value={id}>{title ?? focusKeyword} (#{id})</option>
          ))}
        </select>
      </label>
      {loading && <p role="status" className="hint">Đang kiểm tra dàn ý đã lưu…</p>}
      {!articles.data && !articles.error && <p role="status" className="hint">Đang tải bài viết…</p>}
      {eligible?.length === 0 && <p className="hint">Chưa có bài viết có dàn ý đã duyệt để chọn.</p>}
      {articles.error && <Problem message={articles.error} retry={articles.reload} />}
    </div>
  );
}
