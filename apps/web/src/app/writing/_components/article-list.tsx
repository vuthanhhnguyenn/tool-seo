"use client";

import { ArticleStatusSchema } from "@seo/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, useLoad } from "@/lib/use-load";
import { button, Card, field, Problem } from "../../_components/ui";

import { StatusBadge } from "../../_components/status";
import { statusInfo } from "../../_utils/status.util";
import { ARTICLE_TYPES, ArticleDetailSchema, WritingSummarySchema } from "../_utils/article-contract";

const ArticleListSchema = { parse(raw: unknown) {
  if (!Array.isArray(raw)) throw new Error("Danh sách bài không hợp lệ");
  return raw.map((item) => WritingSummarySchema.parse(item));
} };

export function ArticleList() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const [status, setStatus] = useState<string>("");
  const params = new URLSearchParams();
  if (debouncedQuery) params.set("q", debouncedQuery);
  if (status) params.set("status", status);
  const qs = params.toString();
  const path = qs ? `writing/articles?${qs}` : "writing/articles";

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
          {ArticleStatusSchema.options.map((key) => (
            <option key={key} value={key}>
              {statusInfo("article", key).label}
            </option>
          ))}
        </select>
      </div>

      {query.trim() !== debouncedQuery ? (
        <p role="status" className="hint">Đang cập nhật kết quả…</p>
      ) : (
        <ArticleResults key={path} path={path} filtered={Boolean(qs)} clearFilters={() => {
          setQuery("");
          setDebouncedQuery("");
          setStatus("");
        }} />
      )}
    </Card>
  );
}

function ArticleResults({ path, filtered, clearFilters }: {
  path: string;
  filtered: boolean;
  clearFilters: () => void;
}) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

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
    <>
      {articles.error && <Problem message={articles.error} retry={articles.reload} />}
      {actionError && <Problem message={actionError} />}

      {!articles.data && !articles.error ? (
        <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
          <div className="skeleton h-4 w-48" />
          <div className="skeleton h-4 w-72" />
          <div className="skeleton h-4 w-60" />
        </div>
      ) : !articles.data ? null : articles.data.length === 0 ? (
        <div className="hint flex flex-wrap items-center gap-2">
          {filtered ? "Không tìm thấy bài viết phù hợp." : "Chưa có bài viết nào."}
          {filtered && <button type="button" className={button} onClick={clearFilters}>Xóa bộ lọc</button>}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Từ khóa chính</th>
                <th>Tiêu đề</th>
                <th>Kiểu bài</th>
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
                  <td>{ARTICLE_TYPES.find(({ value }) => value === item.pageType)?.label ?? "Chưa rõ" }</td>
                  <td>
                    <StatusBadge {...statusInfo("article", item.status)} />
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
    </>
  );
}
