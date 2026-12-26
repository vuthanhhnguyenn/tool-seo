"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Card, Pagination, Problem, Shell, TaskLoading, button, field, primary } from "../_components/ui";
import { ModelPicker } from "../writing/_components/model-picker";
import { BeHttpError, callBe, errorMessage } from "../../lib/be-client";

const ImageRecordSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  mime: z.string(),
  model: z.string().nullable(),
  createdAt: z.string(),
});
const ImageListSchema = z.object({
  items: z.array(ImageRecordSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
const MuseStatusSchema = z.object({
  status: z.enum(["ready", "connected", "not_ready", "disconnected", "unauthorized", "not_configured", "error"]),
  message: z.string(),
  provider: z.string().optional(),
});
const CreatedJobsSchema = z.object({ jobIds: z.array(z.string()) });
const ImageSuggestionsSchema = z.object({
  brief: z.string(),
  suggestions: z.array(z.object({ title: z.string(), description: z.string() })).min(3).max(6),
});
const JobStatusSchema = z.object({
  state: z.string(),
  error: z.string().nullable(),
  image: ImageRecordSchema.nullable(),
});

type ImageRecord = z.infer<typeof ImageRecordSchema>;
type ImageSuggestion = z.infer<typeof ImageSuggestionsSchema>["suggestions"][number];
type ImageJob = { id: string; state: string; error: string | null; label: string };

export default function ImagesPage() {
  const [prompt, setPrompt] = useState("");
  const [topic, setTopic] = useState("");
  const [brief, setBrief] = useState("");
  const [count, setCount] = useState(1);
  const [suggestions, setSuggestions] = useState<ImageSuggestion[]>([]);
  const [jobs, setJobs] = useState<ImageJob[]>([]);
  const [imagePage, setImagePage] = useState<z.infer<typeof ImageListSchema> | null>(null);
  const [imagePageSize, setImagePageSize] = useState(12);
  const [imageOffset, setImageOffset] = useState(0);
  const [imageSearch, setImageSearch] = useState("");
  const [imageQuery, setImageQuery] = useState("");
  const [museStatus, setMuseStatus] = useState<z.infer<typeof MuseStatusSchema> | null>(null);
  const [checkingMuse, setCheckingMuse] = useState(false);
  const [editPrompts, setEditPrompts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const polling = useRef(false);
  const images = imagePage?.items ?? [];

  useEffect(() => {
    const timer = window.setTimeout(() => setImageQuery(imageSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [imageSearch]);

  const loadImages = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(imagePageSize), offset: String(imageOffset) });
    if (imageQuery) params.set("q", imageQuery);
    setImagePage(await callBe(ImageListSchema, `images?${params.toString()}`));
  }, [imageOffset, imagePageSize, imageQuery]);

  const checkMuseStatus = useCallback(async () => {
    setCheckingMuse(true);
    try {
      setMuseStatus(await callBe(MuseStatusSchema, "images/muse-status"));
    } catch (cause) {
      setMuseStatus({ status: "error", message: errorMessage(cause) });
    } finally {
      setCheckingMuse(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadImages().catch((cause) => setError(errorMessage(cause))), 0);
    return () => window.clearTimeout(timer);
  }, [loadImages]);

  useEffect(() => {
    const first = window.setTimeout(() => void checkMuseStatus(), 0);
    const timer = window.setInterval(() => void checkMuseStatus(), 30000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [checkMuseStatus]);

  useEffect(() => {
    if (!jobs.some((job) => job.state !== "completed" && job.state !== "failed")) return;
    const timer = window.setInterval(async () => {
      if (polling.current) return;
      polling.current = true;
      try {
        const updates = new Map<string, Pick<ImageJob, "state" | "error">>();
        await Promise.all(jobs.map(async (job) => {
          if (job.state === "completed" || job.state === "failed") return;
          try {
            const result = await callBe(JobStatusSchema, `images/jobs/${job.id}`);
            updates.set(job.id, { state: result.state, error: result.error });
          } catch (cause) {
            // A job the server no longer has is over; any other error is asked again at the next tick.
            if (cause instanceof BeHttpError && cause.status === 404) updates.set(job.id, { state: "failed", error: errorMessage(cause) });
          }
        }));
        // Merged by id: jobs added while this request was running stay in the list.
        setJobs((current) => current.map((job) => ({ ...job, ...updates.get(job.id) })));
        if ([...updates.values()].some((job) => job.state === "completed")) {
          setImageOffset(0);
          const params = new URLSearchParams({ limit: String(imagePageSize), offset: "0" });
          if (imageQuery) params.set("q", imageQuery);
          await callBe(ImageListSchema, `images?${params.toString()}`).then(setImagePage);
        }
      } catch (cause) {
        setError(errorMessage(cause));
      } finally {
        polling.current = false;
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [jobs, imagePageSize, imageQuery, loadImages]);

  async function suggestScenes() {
    setSuggesting(true);
    setError(null);
    setSuggestions([]);
    try {
      const result = await callBe(ImageSuggestionsSchema, "images/suggestions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ topic }),
      });
      setBrief(result.brief);
      setSuggestions(result.suggestions);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSuggesting(false);
    }
  }

  async function enqueueImages(imagePrompt: string, imageCount: number, label: (index: number) => string) {
    const result = await callBe(CreatedJobsSchema, "images/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: imagePrompt, count: imageCount }),
    });
    setJobs((current) => [...current, ...result.jobIds.map((id, index) => ({
      id, state: "waiting", error: null, label: label(index),
    }))]);
  }

  async function createImages(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await enqueueImages(prompt, count, (index) => `Ảnh ${index + 1}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  async function createSuggestedImage(suggestion: ImageSuggestion) {
    setLoading(true);
    setError(null);
    try {
      await enqueueImages(suggestion.description, 1, () => suggestion.title);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  async function editImage(image: ImageRecord) {
    const editPrompt = editPrompts[image.id]?.trim();
    if (!editPrompt) return;
    setLoading(true);
    setError(null);
    try {
      const result = await callBe(CreatedJobsSchema, `images/${encodeURIComponent(image.id)}/edit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: editPrompt }),
      });
      setJobs((current) => [...current, ...result.jobIds.map((id) => ({
        id, state: "waiting", error: null, label: `Chỉnh ảnh ${image.id.slice(0, 8)}`,
      }))]);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Shell title="Thư viện ảnh AI" description="Tạo và lưu ảnh độc lập; có thể liên kết với bài viết sau.">
      {error && <Problem message={error} />}
      <Card title="Kết nối Muse">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className={museStatus?.status === "ready" || museStatus?.status === "connected" ? "text-sm text-ok" : "text-sm text-danger"}>
              {checkingMuse ? "Đang kiểm tra kết nối…" : museStatus?.message ?? "Chưa kiểm tra kết nối Muse."}
            </p>
            <p className="mt-1 text-xs text-muted">Chỉ kiểm tra kết nối, không tạo ảnh và không tốn tiền.</p>
          </div>
          <button className={button} type="button" disabled={checkingMuse} onClick={() => void checkMuseStatus()}>
            Kiểm tra lại
          </button>
        </div>
        {museStatus?.provider !== "muse" && (museStatus?.status === "disconnected" || museStatus?.status === "not_ready") && (
          <details className="text-sm">
            <summary className="link w-fit cursor-pointer">Cách bật lại gateway</summary>
            <p className="mt-2">Mở terminal trên máy chạy gateway rồi gõ:</p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-raised p-3 text-xs">{`cd D:\\muse2api\n.\\.venv\\Scripts\\python.exe -m muse2api`}</pre>
            <p className="mt-2 text-xs text-muted">Giữ terminal mở. Nếu gateway đang chạy nhưng account chưa sẵn sàng, kiểm tra session/cookie trong dashboard muse2api.</p>
          </details>
        )}
      </Card>
      <Card title="AI gợi ý cảnh ảnh">
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm">
            Chủ đề hoặc từ khóa
            <input
              className={field}
              value={topic}
              onChange={(event) => {
                setTopic(event.target.value);
                setBrief("");
                setSuggestions([]);
              }}
              maxLength={2000}
              placeholder="Ví dụ: khay xốp PE định hình"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <ModelPicker compact disabled={suggesting} />
            <button className={primary} type="button" disabled={suggesting || loading || topic.trim().length < 3} onClick={suggestScenes}>
              {suggesting ? "AI đang lên ý tưởng…" : "AI tạo brief và gợi ý cảnh ảnh"}
            </button>
          </div>
          {suggesting && <TaskLoading label="AI đang viết brief và đề xuất các cảnh ảnh…" />}
          {brief && (
            <div className="rounded-lg border border-line bg-surface p-3 text-sm">
              <p className="mb-1 text-xs font-semibold text-muted">Brief do AI tạo</p>
              <p>{brief}</p>
            </div>
          )}
          {suggestions.length > 0 && (
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {suggestions.map((suggestion, index) => (
                <li key={`${suggestion.title}-${index}`} className="flex flex-col items-start gap-3 card">
                  <div>
                    <h3 className="font-semibold">{suggestion.title}</h3>
                    <p className="mt-1 text-sm text-muted">{suggestion.description}</p>
                  </div>
                  <button className={button} type="button" disabled={loading || suggesting} onClick={() => void createSuggestedImage(suggestion)}>
                    Tạo ảnh theo cảnh này
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">AI dùng chủ đề bạn nhập để tự tạo brief và gợi ý; phần này chưa đọc hay liên kết với bài Writer.</p>
        </div>
      </Card>

      <Card title="Tạo ảnh mới">
        <p className="text-sm text-muted">Ảnh giống chụp thật do Muse tạo. Claude không tạo được loại ảnh này, chỉ gợi ý cảnh và viết mô tả ở mục trên.</p>
        <form className="flex flex-col gap-3" onSubmit={createImages}>
          <label className="flex flex-col gap-1.5 text-sm">
            Mô tả cảnh ảnh
            <textarea
              className={`${field} min-h-28 resize-y`}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              maxLength={2000}
              placeholder="Ví dụ: Khay xốp PE trắng định hình bảo vệ một sản phẩm điện tử, chụp cận cảnh trên nền sáng…"
              required
            />
          </label>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              Số ảnh
              <select className={field} value={count} onChange={(event) => setCount(Number(event.target.value))}>
                {[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <button className={primary} type="submit" disabled={loading || prompt.trim().length === 0}>
              {loading ? "Đang gửi yêu cầu…" : "Tạo ảnh AI"}
            </button>
          </div>
        </form>
      </Card>

      {jobs.length > 0 && (
        <Card title="Tiến độ tạo ảnh">
          <ul className="flex flex-col gap-2 text-sm">
            {jobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
                <span>{job.label}</span>
                <span className={job.state === "failed" ? "text-danger" : "text-muted"}>
                  {job.error ?? (job.state === "completed" ? "Hoàn tất" : job.state === "active" ? "Đang tạo" : "Đang chờ worker")}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Ảnh đã tạo">
        <input
          type="search"
          value={imageSearch}
          onChange={(event) => {
            setImageSearch(event.target.value);
            setImageOffset(0);
          }}
          placeholder="Lọc ảnh theo mô tả/tên"
          aria-label="Lọc ảnh theo tên"
          className="field sm:max-w-md"
        />
        {images.length === 0 ? (
          <p className="text-sm text-muted">{imageQuery ? "Không tìm thấy ảnh phù hợp." : "Ảnh tạo độc lập sẽ xuất hiện tại đây."}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {images.map((image) => (
              <li key={image.id} className="overflow-hidden rounded-xl border border-line bg-surface">
                <a href={`/api/be/images/generated/${encodeURIComponent(image.id)}`} target="_blank" rel="noreferrer">
                  <img
                    className="aspect-square w-full object-cover"
                    src={`/api/be/images/generated/${encodeURIComponent(image.id)}`}
                    alt={image.prompt}
                    loading="lazy"
                  />
                </a>
                <div className="flex flex-col gap-1.5 p-3 text-sm">
                  <p className="line-clamp-3">{image.prompt}</p>
                  <p className="text-xs text-muted">{image.model ?? image.mime} · {new Date(image.createdAt).toLocaleString("vi-VN")}</p>
                  <label className="mt-2 flex flex-col gap-1.5">
                    Chỉnh ảnh bằng AI
                    <textarea
                      className={`${field} min-h-20 resize-y`}
                      value={editPrompts[image.id] ?? ""}
                      onChange={(event) => setEditPrompts((current) => ({ ...current, [image.id]: event.target.value }))}
                      maxLength={2000}
                      placeholder="Ví dụ: đổi nền thành bàn gỗ sáng, giữ nguyên hình dáng và màu sản phẩm…"
                    />
                  </label>
                  <button className={button} type="button" disabled={loading || !(editPrompts[image.id] ?? "").trim()} onClick={() => void editImage(image)}>
                    Tạo phiên bản chỉnh sửa
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {imagePage && <Pagination
          total={imagePage.total}
          page={Math.floor(imageOffset / imagePageSize)}
          pageSize={imagePageSize}
          onPageChange={(page) => setImageOffset(page * imagePageSize)}
          onPageSizeChange={(size) => {
            setImagePageSize(size);
            setImageOffset(0);
          }}
        />}
      </Card>
    </Shell>
  );
}
