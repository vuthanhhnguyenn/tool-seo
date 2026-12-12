"use client";
import Link from "next/link";
import { RunSchema } from "@seo/shared";
import { useLoad } from "@/lib/use-load";
import { EmptyState, button, Card, Problem } from "./ui";
import { StatusBadge } from "./status";
import { statusInfo } from "../_utils/status.util";
import { WritingSummarySchema } from "../writing/_utils/article-contract";

export function HomeDashboard() {
  const articles = useLoad(WritingSummarySchema.array(), "writing/articles"); const runs = useLoad(RunSchema.array(), "research/runs"); const list = articles.data ?? [];
  const recent = [...list].sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)).slice(0, 5);
  const metric = (label: string, value: number) => <div className="card"><p className="text-sm text-muted">{label}</p><p className="mt-1 text-2xl font-semibold text-navy">{value}</p></div>;
  return <div className="flex flex-col gap-5">{(articles.error || runs.error) && <Problem message={articles.error ?? runs.error ?? "Không tải được dữ liệu"} retry={() => { articles.reload(); runs.reload(); }} />}<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{metric("Tổng số bài", list.length)}{metric("Bản nháp", list.filter((a) => a.status === "draft").length)}{metric("Đã duyệt", list.filter((a) => a.status === "approved").length)}{metric("Lượt nghiên cứu", runs.data?.length ?? 0)}</div><Card title="Bước tiếp theo"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium">Bắt đầu với một từ khóa chính</p><p className="text-sm text-muted">Viết bài từ một từ khóa hoặc tìm thêm từ khóa để nghiên cứu.</p></div><div className="flex gap-2"><Link href="/writing/new" className={button}>Viết bài mới</Link><Link href="/research" className="btn btn-primary">Nghiên cứu từ khóa</Link></div></div></Card><Card title="Bài viết gần đây">{recent.length === 0 ? <EmptyState title="Chưa có bài viết" description="Bài viết mới sẽ xuất hiện tại đây." /> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Từ khóa</th><th>Tiêu đề</th><th>Trạng thái</th><th /></tr></thead><tbody>{recent.map((a) => <tr key={a.id}><td className="font-medium">{a.focusKeyword}</td><td>{a.title ?? <span className="text-muted">Chưa có tiêu đề</span>}</td><td><StatusBadge {...statusInfo("article", a.status)} /></td><td className="text-right"><Link href={'/writing/' + a.id} className="text-accent hover:underline">Mở</Link></td></tr>)}</tbody></table></div>}</Card></div>;
}
