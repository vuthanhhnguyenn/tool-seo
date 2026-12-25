"use client"; // starts and follows the reading job of an older scan

import { CreateJobResponseSchema, JobStatusSchema, type CompetitorReading, type ReadingSource, type ReadingTopic } from "@seo/shared";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { Problem, TaskLoading } from "../../_components/ui";

/** `linked` shows where each point comes from, so a person can check it. */
function Topics({ title, topics, linked = false }: { title: string; topics: ReadingTopic[]; linked?: boolean }) {
  if (topics.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg bg-raised p-3">
      <h4 className="text-sm font-semibold">{title}</h4>
      <ul className="flex flex-col gap-2 text-sm">
        {topics.map((t) => (
          <li key={t.topic}>
            <p className="font-medium">{t.topic}</p>
            <p className="text-xs text-muted">{t.detail}</p>
            {linked && (
              <p className="flex flex-wrap gap-x-3 text-xs">
                {t.sourceUrls.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                    {new URL(url).hostname.replace(/^www\./, "")}
                  </a>
                ))}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Sources({ title, sources }: { title: string; sources: ReadingSource[] }) {
  if (sources.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h4 className="text-sm font-semibold">
        {title} ({sources.filter((s) => s.points.length > 0).length}/{sources.length} bài dùng được)
      </h4>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {sources.map((s) => (
          <li key={s.url} className="flex min-w-0 flex-col gap-0.5 py-2">
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="break-words text-accent hover:underline">
              {s.title || s.domain}
            </a>
            <p className="text-xs text-muted">
              {s.domain}
              {s.wordCount ? ` · ${s.wordCount.toLocaleString("vi-VN")} từ` : ""}
              {s.publishedAt ? ` · ${new Date(s.publishedAt).toLocaleDateString("vi-VN")}` : ""}
              {s.points.length > 0 ? ` · ${s.points.length} ý chính` : ""}
              {s.facts.length > 0 ? ` · ${s.facts.length} thông số có trích dẫn` : ""}
              {s.authoritative ? " · nguồn chuẩn" : ""}
            </p>
            {s.error && <p className="text-xs text-warn">{s.error}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the AI took from reading every ranking page, Vietnamese and foreign. */
export function ReadingPanel({ runId, reading, reload }: { runId: number; reading: CompetitorReading | null; reload: () => void }) {
  const [jobId, setJobId] = useState<string | null>(null);
  const [now, setNow] = useState<{ progress?: number; label?: string }>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function look() {
      try {
        const job = await callBe(JobStatusSchema, `jobs/${encodeURIComponent(jobId!)}`);
        if (!active) return;
        setNow({ progress: job.progress, label: job.label ?? undefined });
        if (job.state === "completed" || job.state === "failed") {
          setJobId(null);
          if (job.state === "failed") setError(job.error || "Không đọc được các bài top. Hãy thử lại.");
          else reload();
          return;
        }
      } catch (cause) {
        if (!active) return;
        setError(errorMessage(cause));
        setJobId(null);
        return;
      }
      timer = setTimeout(look, 2500);
    }
    void look();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [jobId, reload]);

  async function start() {
    setError(null);
    try {
      const { jobId: id } = await callBe(CreateJobResponseSchema, `competitors/runs/${runId}/reading`, jsonBody("POST", {}));
      setNow({});
      setJobId(id);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  if (jobId) return <TaskLoading label="Đang đọc hết các bài top" progress={now.progress} detail={now.label} />;

  const found = reading?.synthesis;
  return (
    <div className="flex flex-col gap-3">
      {error && <Problem message={error} />}
      {!found && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warn/8 px-3 py-2 text-sm text-warn">
          <p>{reading ? "Chưa rút được ý nào từ các bài top." : "Lượt này chưa đọc hết nội dung các bài top."}</p>
          <button type="button" className="btn btn-sm" onClick={() => void start()}>Đọc hết bài top</button>
        </div>
      )}
      {found && (
        <>
          <p className="text-sm"><span className="font-semibold">Người đọc cần: </span>{found.searchNeed}</p>
          {reading.thinVietnamese && (
            <p className="rounded-lg bg-accent/8 px-3 py-2 text-sm text-accent">
              Bài tiếng Việt về từ khóa này còn ít, nên bài viết lấy thêm nhiều từ nguồn nước ngoài.
            </p>
          )}
          <div className="grid gap-3 xl:grid-cols-2">
            <Topics title="Bài phải có" topics={found.mustHave} />
            <Topics title="Điểm hơn các bài đang đứng top" topics={found.opportunities} />
          </div>
          <Topics title="Điểm mới, bài tiếng Việt chưa nói" topics={found.updates ?? []} linked />
        </>
      )}
      {reading && (
        <details className="review-more">
          <summary>Các bài đã đọc ({reading.sources.length})</summary>
          <div className="grid gap-4 pt-3 xl:grid-cols-2">
            <Sources title="Việt Nam" sources={reading.sources.filter((s) => s.origin === "vn")} />
            <Sources title="Nước ngoài" sources={reading.sources.filter((s) => s.origin === "foreign")} />
          </div>
          {reading.relatedKeywords.length > 0 && (
            <p className="pt-2 text-xs text-muted">Từ khóa liên quan: {reading.relatedKeywords.join(", ")}</p>
          )}
          {reading.foreignQueries.length > 0 && (
            <p className="text-xs text-muted">Đã tìm ở nước ngoài: {reading.foreignQueries.slice(0, 3).join(", ")}</p>
          )}
        </details>
      )}
    </div>
  );
}
