"use client";

import { ArticleDetailSchema, ArticleSummarySchema, type ArticleStatus } from "@seo/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, useLoad } from "@/lib/use-load";
import { button, Card, field, Problem } from "../../_components/ui";

const ArticleListSchema = ArticleSummarySchema.array();

export const STATUS_LABEL: Record<ArticleStatus, string> = {
  new: "Mới tạo",
  outline_review: "Duyệt dàn ý",
  writing: "Đang viết",
  draft: "Bản nháp",
  approved: "Đã duyệt",
};

export const STATUS_TONE: Record<ArticleStatus, string> = {
  new: "",
  outline_review: "badge-blue",
  writing: "badge-orange",
  draft: "badge-blue",
  approved: "badge-accent",
};

export function ArticleList() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const [status, setStatus] = useState<string>("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const params = new URLSearchParams();
  if (debouncedQuery) params.set("q", debouncedQuery);
  if (status) params.set("status", status);
  const qs = params.toString();
  const path = qs ? `writing/articles?${qs}` : "writing/articles";

  const articles = useLoad(ArticleListSchema, path);

  async function duplicateArticle(id: number) {
    setBusyId(id);
    setActionError(null);
    try {
      await callBe(ArticleDetailSchema, `writing/articles/${id}/duplicate`, { method: "POST" });
      articles.reload();
    } catch (cause) {
      setActionError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteArticle(id: number, keyword: string) {
    if (!window.confirm(`Xóa bài viết "${keyword}"? Thao tác này không thể hoàn tác.`)) return;
    setBusyId(id);
    setActionError(null);
    try {
      await callBe(anything, `writing/articles/${id}`, { method: "DELETE" });
      articles.reload();
    } catch (cause) {
      setActionError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card title="Danh sách bài viết">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm theo từ khóa hoặc tiêu đề…"
          aria-label="Tìm bài viết"
          className={`${field} min-w-60 flex-1`}
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          aria-label="Lọc theo trạng thái"
          className={`${field} field-auto`}
        >
          <option value="">Tất cả trạng thái</option>
          {(Object.keys(STATUS_LABEL) as ArticleStatus[]).map((key) => (
            <option key={key} value={key}>
              {STATUS_LABEL[key]}
            </option>
          ))}
        </select>
      </div>

      {articles.error && <Problem message={articles.error} retry={articles.reload} />}
      {actionError && <Problem message={actionError} />}

      {!articles.data && !articles.error ? (
        <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
          <div className="skeleton h-4 w-48" />
          <div className="skeleton h-4 w-72" />
          <div className="skeleton h-4 w-60" />
        </div>
      ) : articles.data && articles.data.length === 0 ? (
        <p className="hint">Chưa có bài viết nào.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Từ khóa chính</th>
                <th>Tiêu đề</th>
                <th>Trạng thái</th>
                <th>Cập nhật</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {(articles.data ?? []).map((item) => (
                <tr key={item.id}>
                  <td className="font-medium">{item.focusKeyword}</td>
                  <td>{item.title ?? <span className="text-muted">Chưa có tiêu đề</span>}</td>
                  <td>
                    <span className={`badge ${STATUS_TONE[item.status]}`}>{STATUS_LABEL[item.status]}</span>
                  </td>
                  <td className="whitespace-nowrap text-xs text-muted">
                    {new Date(item.updatedAt).toLocaleString("vi-VN")}
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1.5">
                      <Link href={`/writing/${item.id}`} className={button}>
                        Mở
                      </Link>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => duplicateArticle(item.id)}
                        className={button}
                      >
                        Nhân bản
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => deleteArticle(item.id, item.focusKeyword)}
                        className={`${button} text-danger`}
                      >
                        Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
