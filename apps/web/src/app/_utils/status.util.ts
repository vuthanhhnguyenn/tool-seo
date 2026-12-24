import type { ArticleStatus, JobStatus, KeywordStatus, RunStatus } from "@seo/shared";

export type StatusTone = "done" | "wait" | "error" | "idle";
type Status = { tone: StatusTone; label: string; running?: boolean };

const article = {
  new: { tone: "wait", label: "Mới tạo" },
  outline_review: { tone: "wait", label: "Chờ duyệt dàn ý" },
  // The outline is approved. Whether the AI is at work now is told by presence, not by this status.
  writing: { tone: "wait", label: "Chờ viết bài" },
  draft: { tone: "wait", label: "Đang soạn bài" },
  approved: { tone: "done", label: "Đã duyệt" },
} satisfies Record<ArticleStatus, Status>;

const run = {
  collecting: { tone: "wait", label: "Đang thu thập", running: true },
  filtering: { tone: "wait", label: "Đang lọc", running: true },
  awaiting_budget: { tone: "wait", label: "Chờ gom cụm" },
  searching: { tone: "wait", label: "Đang tra", running: true },
  clustering: { tone: "wait", label: "Đang phân cụm", running: true },
  done: { tone: "done", label: "Xong" },
  failed: { tone: "error", label: "Lỗi" },
} satisfies Record<RunStatus, Status>;

const job = {
  waiting: { tone: "wait", label: "Đang chờ" },
  active: { tone: "wait", label: "Đang chạy", running: true },
  delayed: { tone: "wait", label: "Chờ chạy lại" },
  completed: { tone: "done", label: "Hoàn tất" },
  failed: { tone: "error", label: "Thất bại" },
  unknown: { tone: "idle", label: "Không rõ" },
} satisfies Record<JobStatus["state"], Status>;

const keyword = {
  new: { tone: "wait", label: "Mới" },
  review: { tone: "wait", label: "Cần xem" },
  keep: { tone: "done", label: "Giữ" },
  drop: { tone: "idle", label: "Loại" },
} satisfies Record<KeywordStatus, Status>;

const rule = {
  H: { tone: "error", label: "Cần sửa" },
  B: { tone: "error", label: "Cần sửa" },
  W: { tone: "wait", label: "Gợi ý" },
  pass: { tone: "done", label: "Đạt" },
} satisfies Record<string, Status>;

const sync = {
  ...job,
  idle: { tone: "idle", label: "Chưa đồng bộ" },
  active: { tone: "wait", label: "Đang đồng bộ", running: true },
  completed: { tone: "done", label: "Đã đồng bộ" },
  failed: { tone: "error", label: "Lỗi đồng bộ" },
} satisfies Record<string, Status>;

const statuses: Record<"article" | "run" | "job" | "keyword" | "rule" | "sync", Record<string, Status>> = {
  article, run, job, keyword, rule, sync,
};

export function statusInfo(kind: keyof typeof statuses, value: string): Status {
  const map = statuses[kind];
  return Object.hasOwn(map, value) ? map[value] : { tone: "idle", label: value };
}
