"use client";

import { WritingBatchSelectionSchema, type WritingBatchPreview, type WritingBatchSelection, type WritingBatchTone } from "@seo/shared";
import { useRef, useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/be-client";
import { button, Card, field, primary, Problem } from "../../_components/ui";
import { canConfirmBatch, loadBatchOutline } from "../_utils/batch-api";
import { BatchOutlinePicker } from "./batch-outline-picker";
import { TONES } from "./style-fields";

type Voice = WritingBatchTone;
type Cluster = { id: number; keyword: string };
type FrozenOutline = Awaited<ReturnType<typeof loadBatchOutline>>;

type Props = {
  clusters: readonly Cluster[];
  mode?: "mock" | "live";
  modePicker?: React.ReactNode;
  initialVoice?: Voice;
  clusterPicker?: React.ReactNode;
  onPreview: (selection: WritingBatchSelection) => Promise<WritingBatchPreview>;
  onStart: (selection: WritingBatchSelection, estimate: WritingBatchPreview) => Promise<void>;
};

export function BatchComposer({ clusters, mode = "mock", modePicker, initialVoice = "tu_van", clusterPicker, onPreview, onStart }: Props) {
  const [input, setInput] = useState("");
  const [chosen, setChosen] = useState<Cluster[]>([]);
  const [outlines, setOutlines] = useState<FrozenOutline[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [voices, setVoices] = useState<Voice[]>([initialVoice]);
  const [preview, setPreview] = useState<{ selection: WritingBatchSelection; estimate: WritingBatchPreview } | null>(null);
  const [pending, setPending] = useState<"outline" | "preview" | "start" | null>(null);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  const keywords = [...new Set(input.split("\n").map((line) => line.trim()).filter(Boolean))];
  const live = mode === "live";
  const topics: { key: string; keyword: string; clusterId?: number; snapshotId?: string }[] = live
    ? outlines.map((outline) => ({ key: outline.snapshotId, ...outline }))
    : [
      ...keywords.map((keyword) => ({ key: "keyword:" + keyword, keyword })),
      ...chosen.map(({ id, keyword }) => ({ key: "cluster:" + id, keyword, clusterId: id })),
    ];
  const selection = WritingBatchSelectionSchema.safeParse({
    mode,
    topics: topics.map(({ key, ...topic }) => ({ ...topic, notes: notes[key] ?? "" })),
    voices,
  });
  const canConfirm = preview && canConfirmBatch(preview.selection, preview.estimate);
  const availableClusters = clusters.filter(({ id }) => !chosen.some((cluster) => cluster.id === id));

  function update(edit: () => void) {
    if (lock.current || started) return;
    edit();
    setPreview(null);
    setError("");
  }

  async function run(action: NonNullable<typeof pending>, perform: () => Promise<void>) {
    if (lock.current || started) return;
    lock.current = true;
    setPending(action);
    setError("");
    try {
      await perform();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setPending(null);
    }
  }

  function addOutline(articleId: number) {
    if (outlines.length >= 2) return;
    void run("outline", async () => {
      const outline = await loadBatchOutline(articleId);
      if (outlines.some(({ snapshotId }) => snapshotId === outline.snapshotId)) {
        throw new Error("Dàn ý này đã được chọn.");
      }
      setOutlines([...outlines, outline]);
      setPreview(null);
    });
  }

  function requestPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection.success) {
      setError(live
        ? "Chọn 1–2 dàn ý khác nhau và 1–2 giọng văn."
        : "Nhập 1–2 chủ đề khác nhau, từ khóa tối đa 200 ký tự và chọn 1–2 giọng văn.");
      return;
    }
    void run("preview", async () => {
      setPreview(null);
      const estimate = await onPreview(selection.data);
      if (estimate.mode !== mode) throw new Error("Dự toán trả về sai chế độ viết. Hãy thử lại.");
      setPreview({ selection: selection.data, estimate });
    });
  }

  return (
    <Card title={live ? "Tạo lượt viết Live" : "Tạo lượt viết thử (mock)"}>
      <form onSubmit={requestPreview} className="grid min-w-0 gap-4">
        <fieldset disabled={pending !== null || started} className="grid min-w-0 gap-4">
          {modePicker}
          {live ? <BatchOutlinePicker full={outlines.length >= 2} loading={pending === "outline"} onSelect={addOutline} /> : (
            <>
              <label className="grid gap-1">
                <span className="font-medium">Từ khóa chính, mỗi dòng một chủ đề</span>
                <textarea className={field} value={input} rows={3} onChange={(e) => update(() => setInput(e.target.value))} />
              </label>
              {clusterPicker}
            </>
          )}
          {!live && availableClusters.length > 0 && (
            <label className="grid gap-1">
              <span className="font-medium">Thêm từ cụm từ khóa</span>
              <select className={field} value="" disabled={topics.length >= 2} onChange={(e) => {
                const cluster = availableClusters.find(({ id }) => id === Number(e.target.value));
                if (cluster) update(() => setChosen([...chosen, cluster]));
              }}>
                <option value="">Chọn cụm</option>
                {availableClusters.map(({ id, keyword }) => <option key={id} value={id}>{keyword}</option>)}
              </select>
            </label>
          )}
          {topics.length > 0 && (
            <ul className="divide-y divide-line">
              {topics.map(({ key, keyword, clusterId, snapshotId }) => (
                <li key={key} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  {live ? <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{keyword}</span> : (
                    <details className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <summary className="cursor-pointer font-medium">{keyword}</summary>
                      <label className="mt-2 grid gap-1 text-sm">
                        Ghi chú cho chủ đề này
                        <textarea className={field} rows={2} maxLength={2000} value={notes[key] ?? ""}
                          onChange={(e) => update(() => setNotes({ ...notes, [key]: e.target.value }))} />
                      </label>
                    </details>
                  )}
                  {snapshotId && (
                    <button type="button" className={button} aria-label={`Bỏ dàn ý ${keyword}`}
                      onClick={() => update(() => setOutlines(outlines.filter((outline) => outline.snapshotId !== snapshotId)))}>Bỏ dàn ý</button>
                  )}
                  {clusterId !== undefined && (
                    <button type="button" className={button} aria-label={`Bỏ cụm ${keyword}`}
                      onClick={() => update(() => setChosen(chosen.filter(({ id }) => id !== clusterId)))}>Bỏ cụm</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <fieldset className="flex flex-wrap gap-3">
            <legend className="mb-1 font-medium">Giọng văn (chọn 1–2)</legend>
            {(Object.entries(TONES) as [Voice, string][]).map(([voice, label]) => (
              <label key={voice} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={voices.includes(voice)}
                  disabled={!voices.includes(voice) && voices.length >= 2}
                  onChange={(e) => update(() => setVoices(e.target.checked ? [...voices, voice] : voices.filter((item) => item !== voice)))} />
                {label}
              </label>
            ))}
          </fieldset>
        </fieldset>
        {topics.length > 2 && <Problem message="Chọn tối đa hai chủ đề cho một lượt." />}
        <div className="sticky bottom-0 z-10 grid gap-2 border-t border-line bg-surface py-3">
          <p className="font-semibold">
            {preview?.estimate.topicCount ?? topics.length} chủ đề · {preview?.estimate.articleCount ?? topics.length * voices.length} bản
          </p>
          {preview && (preview.estimate.mode === "mock" || preview.estimate.priceStatus === "known") && (
            <p className="text-sm">
              Dự toán {preview.estimate.mode === "live" ? `${preview.estimate.estimatedCost} ${preview.estimate.currency}` : preview.estimate.cost}
              {` · Trần ${preview.estimate.costCap} ${preview.estimate.currency}`}
              {preview.estimate.source && ` · ${preview.estimate.source}`}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!started && <button type="submit" className={preview ? button : primary} disabled={topics.length < 1 || topics.length > 2 || voices.length < 1 || pending !== null}>
              {pending === "preview" ? "Đang lấy dự toán…" : preview ? "Tính lại dự toán" : "Xem dự toán"}
            </button>}
            {preview && canConfirm && !started && (
              <button type="button" className={primary} disabled={pending !== null} onClick={() => void run("start", async () => {
                await onStart(preview.selection, preview.estimate);
                setStarted(true);
              })}>{pending === "start" ? "Đang tạo lượt…" : live ? "Xác nhận chi phí và chạy Live" : "Xác nhận chạy"}</button>
            )}
          </div>
          {preview && !canConfirm && <Problem message={preview.estimate.reason || "Chưa có dự toán hợp lệ để chạy lượt viết."} />}
          {started && <p role="status">Đã tạo lượt viết.</p>}
          {error && <Problem message={error} />}
        </div>
      </form>
    </Card>
  );
}
