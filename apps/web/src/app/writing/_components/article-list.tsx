"use client";

import { ArticleStatusSchema } from "@seo/shared";
import Link from "next/link";
import { z } from "zod";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything } from "@/lib/use-load";
import { button, Card, field, Pagination, Problem } from "../../_components/ui";
import { StatusBadge } from "../../_components/status";
import { statusInfo } from "../../_utils/status.util";
import { ARTICLE_TYPES, ArticleDetailSchema, WritingSummarySchema } from "../_utils/article-contract";
import { usePresence } from "../_utils/use-presence";
import { ArticleWait } from "./article-wait";

const ArticleListSchema = z.object({
  items: WritingSummarySchema.array(),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
type Articles = z.infer<typeof ArticleListSchema>;

export function ArticleList() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const [status, setStatus] = useState("");
  const [pageSize, setPageSize] = useState(20);
  const [offset, setOffset] = useState(0);
  const params = new URLSearchParams();
  if (debouncedQuery) params.set("q", debouncedQuery);
  if (status) params.set("status", status);
  const filters = params.toString();
  params.set("limit", String(pageSize));
  params.set("offset", String(offset));
  const path = "writing/articles?" + params.toString();
  const [revision, setRevision] = useState(0);
  const request = JSON.stringify([path, revision]);
  const [result, setResult] = useState<{ request: string; data: Articles | null; error: string | null } | null>(null);

  useEffect(() => {
    let active = true;
    void callBe(ArticleListSchema, path).then((data) => {
      if (active) {
        setResult({ request, data, error: null });
        if (offset > 0 && data.items.length === 0 && data.total <= offset) {
          setOffset(Math.max(0, Math.floor((data.total - 1) / pageSize) * pageSize));
        }
      }
    }).catch((cause) => {
      if (active) setResult((current) => ({ request, data: current?.data ?? null, error: errorMessage(cause) }));
    });
    return () => { active = false; };
  }, [path, request, offset, pageSize]);

  const articles = result?.data;
  const loading = query.trim() !== debouncedQuery || result?.request !== request;
  const loadError = loading ? null : result?.error;
  const reload = () => setRevision((current) => current + 1);
  const [actionError, setActionError] = useState<{ id: number; message: string } | null>(null);
  const [busy, setBusy] = useState<{ id: number; step: string } | null>(null);
  const actionLock = useRef(false);
  const presence = usePresence(null);

  async function mutateArticle(id: number, action: "duplicate" | "delete") {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy({ id, step: action === "duplicate" ? "Đang nhân bản bài viết" : "Đang xóa bài viết" });
    setActionError(null);
    try {
      const articlePath = "writing/articles/" + id;
      if (action === "duplicate") {
        await callBe(ArticleDetailSchema, articlePath + "/duplicate", { method: "POST" });
      } else {
        await callBe(anything, articlePath, { method: "DELETE" });
      }
      reload();
    } catch (cause) {
      setActionError({ id, message: errorMessage(cause) });
    } finally {
      actionLock.current = false;
      setBusy(null);
    }
  }

  return (
    <Card title="Danh sách bài viết">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOffset(0);
          }}
          placeholder="Tìm theo từ khóa hoặc tiêu đề…"
          aria-label="Tìm bài viết"
          className={field}
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setOffset(0);
          }}
          aria-label="Lọc theo trạng thái"
          className={field}
        >
          <option value="">Tất cả trạng thái</option>
          {ArticleStatusSchema.options.map((key) => (
            <option key={key} value={key}>{statusInfo("article", key).label}</option>
          ))}
        </select>
      </div>

      {loading && <ArticleWait step={articles ? "Đang cập nhật danh sách" : "Đang tải danh sách bài viết"} />}
      {loadError && <Problem message={articles?.items.length ? loadError + " Đang hiển thị kết quả trước đó." : loadError} retry={reload} />}
      {actionError && !articles?.items.some((item) => item.id === actionError.id) && <Problem message={actionError.message} />}

      {!articles && loading && (
        <div aria-hidden="true" className="grid gap-2">
          {[1, 2, 3].map((row) => <div key={row} className="skeleton h-16 w-full motion-reduce:animate-none" />)}
        </div>
      )}
      {!loading && !loadError && articles?.total === 0 && (
        <div className="hint flex flex-wrap items-center gap-2">
          {filters ? "Không tìm thấy bài viết phù hợp." : "Chưa có bài viết nào."}
          {filters && (
            <button type="button" className={button} onClick={() => {
              setQuery("");
              setDebouncedQuery("");
              setStatus("");
              setOffset(0);
            }}>Xóa bộ lọc</button>
          )}
        </div>
      )}
      {articles && articles.items.length > 0 && (
        <ul className="divide-y divide-line">
          {articles.items.map((item) => {
            const pageType = ARTICLE_TYPES.find(({ value }) => value === item.pageType)?.label;
            const run = presence.runs.find((r) => r.articleId === item.id);
            const here = presence.people.filter((p) => p.articleId === item.id);
            const writer = here.find((p) => p.writing)?.name;
            const names = [...new Set(here.map((p) => p.name))].join(", ");
            return (
              <li key={item.id} className="grid min-w-0 gap-2 py-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                <div className="min-w-0 space-y-1">
                  <Link href={"/writing/" + item.id} className="block font-semibold transition-colors [overflow-wrap:anywhere] hover:text-accent">
                    {item.title ?? item.focusKeyword}
                  </Link>
                  {item.title && item.title !== item.focusKeyword && (
                    <p className="text-sm text-muted [overflow-wrap:anywhere]">{item.focusKeyword}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                    {!(run && item.status === "writing") && <StatusBadge {...statusInfo("article", item.status)} />}
                    {!run && presence.cutOff.includes(item.id) && <StatusBadge tone="error" label="AI bị ngắt, cần chạy lại" />}
                    {!run && item.missingParts > 0 && <StatusBadge tone="error" label={`Viết dở, thiếu ${item.missingParts} phần`} />}
                    {run && <StatusBadge tone="wait" running label={writer ? `AI đang chạy, ${writer} bấm` : "AI đang chạy"} />}
                    {!run && names && <StatusBadge tone="idle" label={`${names} đang mở`} />}
                    {pageType && <span>{pageType}</span>}
                    <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString("vi-VN")}</time>
                  </div>
                  {!run && item.runError && (item.missingParts > 0 || ["new", "outline_review", "writing"].includes(item.status)) && (
                    <p className="text-sm text-danger [overflow-wrap:anywhere]">AI dừng vì: {item.runError}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy !== null} className={button} onClick={() => void mutateArticle(item.id, "duplicate")}>
                    Nhân bản
                  </button>
                  <button type="button" disabled={busy !== null} className={button + " text-muted hover:text-danger"} onClick={() => {
                    if (!actionLock.current && window.confirm('Xóa bài viết "' + item.focusKeyword + '"? Thao tác này không thể hoàn tác.')) {
                      void mutateArticle(item.id, "delete");
                    }
                  }}>
                    Xóa
                  </button>
                </div>
                {busy?.id === item.id && <div className="lg:col-span-2"><ArticleWait step={busy.step} /></div>}
                {actionError?.id === item.id && <div className="lg:col-span-2"><Problem message={actionError.message} /></div>}
              </li>
            );
          })}
        </ul>
      )}
      {articles && <Pagination
        total={articles.total}
        page={Math.floor(offset / pageSize)}
        pageSize={pageSize}
        onPageChange={(page) => setOffset(page * pageSize)}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setOffset(0);
        }}
      />}
    </Card>
  );
}
