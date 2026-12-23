"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLoad } from "@/lib/use-load";
import { Card, Pagination, primary, Problem, Spinner } from "../../_components/ui";
import { batchStatuses, WritingBatchListSchema, writingBatchListPath } from "../_utils/batch-api";

const poll = ({ hasActive }: ReturnType<typeof WritingBatchListSchema.parse>) => hasActive;

export function BatchList() {
  const [pageSize, setPageSize] = useState(10);
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  const { data, error, reload } = useLoad(WritingBatchListSchema, writingBatchListPath(pageSize, offset, debouncedQuery), poll, 5000);
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Spinner />;
  if (data.total === 0 && !debouncedQuery) return (
    <Card title="Danh sách lô"><p>Chưa có lượt viết nào</p><Link className={`${primary} self-start`} href="/writing/batches/new">Tạo lượt mới</Link></Card>
  );
  return (
    <Card title="Lượt viết gần đây">
      <input
        type="search"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOffset(0);
        }}
        placeholder="Lọc lô theo từ khóa/tên"
        aria-label="Lọc lô viết theo tên"
        className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
      />
      {data.total === 0 && <p className="text-sm text-muted">Không tìm thấy lô viết phù hợp.</p>}
      <ul className="divide-y divide-line">
        {data.batches.map(batch => {
          const keywords = batch.groups.map(group => group.keyword).join(", ");
          const articles = batch.groups.flatMap(group => group.articles);
          const ready = articles.filter(article => article.status === "ready").length;
          const cost = batch.budget?.actualCost;
          return <li key={batch.batchId}>
            <Link className="grid gap-1 rounded px-3 py-2 hover:bg-raised" href={"/writing/batches/" + encodeURIComponent(batch.batchId)}>
              <strong className="break-words">{keywords.length > 80 ? keywords.slice(0, 79) + "…" : keywords}</strong>
              <span className="text-sm text-muted">
                {batch.mode === "mock" ? "Mock" : "Live"} · {batchStatuses[batch.status]} · {ready}/{articles.length} bài cần duyệt hoặc đã duyệt
                {batch.mode === "live" && (cost == null ? " · Chưa có chi phí thực tế" : " · " + cost.toLocaleString("vi-VN", { maximumFractionDigits: 8 }) + " USD")}
              </span>
            </Link>
          </li>;
        })}
      </ul>
      <Pagination
        total={data.total}
        page={Math.floor(offset / pageSize)}
        pageSize={pageSize}
        onPageChange={(page) => setOffset(page * pageSize)}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setOffset(0);
        }}
      />
    </Card>
  );
}
