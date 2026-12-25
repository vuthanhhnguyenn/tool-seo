"use client"; // a person approves one version, then copies it into WordPress and Rank Math

import { approveWritingArticle, type WritingGroup } from "../../_utils/group-contract";
import { MAIN_SLOT } from "./article-header";
import { PAGE_PARTS, scrollToPart } from "./page-tabs";
import { DEFAULT_CLAUDE_MODEL, ExportPackageSchema, FoundImagesSchema, type ArticleDetail, type ExportPackage, type FoundImages } from "@seo/shared";
import { ArticleDetailSchema } from "../../_utils/article-contract";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { callBe, errorMessage } from "@/lib/be-client";
import { button, field, primary, Problem, TaskLoading } from "../../../_components/ui";
import { SlidingTabs } from "../../../_components/sliding-tabs";
import { ModelPicker, useMyClaude } from "../../_components/model-picker";
import { myClaude } from "@/lib/my-claude";
import { ImageCandidates } from "./image-candidates";
import { WebReferences } from "./web-references";
import { SiteImageSync } from "./site-image-sync";
import { openBlocking } from "../_utils/draft-stream";
import { fetchImageDataUrls, insertLocalImagesIntoHtml } from "../_utils/embed-images";
import { packContents } from "../_utils/pack-contents";
import { shrinkImage } from "../_utils/shrink-image";
import { occurrences, tokens } from "../_utils/seo-check";
import { z } from "zod";

const ImageJobSchema = z.object({ jobId: z.string() });
const ImageJobStatusSchema = z.object({ jobId: z.string(), state: z.string(), error: z.string().nullable(), queueMs: z.number().nullable(), generationMs: z.number().nullable() });
const ImageJobStatusesSchema = z.array(ImageJobStatusSchema);

/** Image jobs still running and when they started. Kept outside the tab: leaving it must not lose paid jobs. */
const runningJobs = new Map<string, { articleId: number; startedAt: number }>();
const jobsOf = (articleId: number) => [...runningJobs].filter(([, job]) => job.articleId === articleId).map(([id]) => id);
/** Articles whose image ideas are being asked for, so reopening the tab does not ask twice. */
const suggestingFor = new Set<number>();
/** Pictures found but not yet picked, by article: reopening the tab must not search again. */
const foundFor = new Map<number, FoundImages>();
const MuseStatusSchema = z.object({ status: z.string(), required: z.boolean().optional() });
type ImageMode = "find" | "make";

type Picture = ArticleDetail["images"][number];
/** The picture to show: a file kept by the tool, or one already on the website. */
const pictureUrl = (articleId: number, image?: Picture) =>
  image?.generatedImageId
    ? `/api/be/writing/articles/${articleId}/images/generated/${encodeURIComponent(image.generatedImageId)}`
    : image?.publishedUrl ?? image?.referenceUrl;

function Credit({ image }: { image: Picture }) {
  if (!image.credit) return null;
  const { creator, title, license, sourceUrl } = image.credit;
  return (
    <p className="break-words text-xs text-muted">
      Ảnh: <a className="text-accent hover:underline" href={sourceUrl} target="_blank" rel="noopener noreferrer">{creator || title || "nguồn"}</a>, {license}
    </p>
  );
}

/** Generates a clean ASCII SEO filename (e.g. `hop-carton-3-lop-nap-gai.webp`) from image alt/focus keyword. */
function seoImageFilename(alt: string, focusKeyword: string, index: number): string {
  const base = (alt.trim() || focusKeyword.trim() || `anh-${index + 1}`)
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const slug = base.length > 64 ? base.slice(0, 64).replace(/-[^-]*$/, "") : base;
  return `${slug || `anh-${index + 1}`}.webp`;
}

type Props = {
  detail: ArticleDetail;
  /** The report, approval or images changed. */
  patch: (part: Partial<ArticleDetail>) => void;
  /** The reading page is on screen, so its main button belongs in the bar. */
  visible: boolean;
  /** Saves what is still being typed; null when that failed, else the version to approve. */
  settle: () => Promise<number | null>;
  openChecks: () => void;
  overview?: ReactNode;
  group?: WritingGroup;
  groupRequired?: boolean;
  onGroupConflict?: (cause: unknown) => Promise<void>;
  onGroupApproved?: () => Promise<void>;
};

export function ExportTab({ detail, patch, visible, settle, openChecks, overview, group, groupRequired, onGroupConflict, onGroupApproved }: Props) {
  const base = `writing/articles/${detail.id}`;
  const [loadedPack, setPack] = useState<{ versionId: number | null; data: ExportPackage } | null>(null);
  const pack = loadedPack?.versionId === detail.draftVersionId ? loadedPack.data : null;
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [imageJobs, setImageJobs] = useState<string[]>(() => jobsOf(detail.id));
  const [imageError, setImageError] = useState<string | null>(null);
  const [mode, setMode] = useState<ImageMode>("find");
  const [found, setFound] = useState<FoundImages | null>(() => foundFor.get(detail.id) ?? null);
  /** Which proposed picture is being looked at, by place. */
  const [looking, setLooking] = useState<Record<number, number>>({});
  const [makerDown, setMakerDown] = useState(false);
  /** Places whose search failed, to offer it again with the owner's Claude. */
  const [failedFind, setFailedFind] = useState<number[]>([]);
  const finder = useMyClaude("writing") ? "Claude" : "AI";
  const [zoomIndex, setZoomIndex] = useState<number | null>(null);
  const [editingImage, setEditingImage] = useState<{ index: number; alt: string; caption: string } | null>(null);
  const approvalLock = useRef(false);
  const focusTokens = tokens(detail.focusKeyword);
  const altHasKeyword = (text: string) => focusTokens.length > 0 && occurrences(tokens(text), focusTokens) > 0;
  const withoutPicture = detail.images.flatMap((image, i) =>
    image.selected !== false && !image.generatedImageId && !image.referenceUrl && !image.publishedUrl ? [i] : []);
  /** Proposals still fitting the list: the places may have been planned again since. */
  const proposals = new Map((found?.slots ?? []).flatMap((slot) =>
    slot.candidates.length > 0 && withoutPicture.includes(slot.index) && detail.images[slot.index]?.shot === slot.shot
      ? [[slot.index, slot.candidates] as const] : []));
  const groupSelected = group ? group.selectedArticleId === detail.id : !groupRequired;
  const approved = group ? groupSelected && group.approvedArticleId === detail.id && group.approvedVersionId !== null
    && group.approvedVersionId === detail.draftVersionId
    : !groupRequired && detail.status === "approved" && detail.approvedVersionId === detail.draftVersionId;

  useEffect(() => {
    if (zoomIndex === null) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setZoomIndex(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [zoomIndex]);

  const report = detail.draftReport;
  const open = openBlocking(report, detail.skips);
  const incomplete = detail.draft?.incomplete.length ?? 0;
  const load = useCallback(async () => {
    try {
      const data = await callBe(ExportPackageSchema, `${base}/export`);
      setPack({ versionId: detail.draftVersionId, data });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [base, detail.draftVersionId]);

  useEffect(() => {
    if (!approved) return;
    // Deferred: the fetch sets state, which must not happen during the effect itself.
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [approved, load, detail.images]);

  async function reread() {
    const next = await callBe(ArticleDetailSchema, base);
    patch({ status: next.status, approvedVersionId: next.approvedVersionId, draftReport: next.draftReport, images: next.images });
  }

  useEffect(() => {
    if (imageJobs.length === 0) return;
    let checking = false;
    const stop = (ids: string[]) => {
      ids.forEach((id) => runningJobs.delete(id));
      setImageJobs((current) => current.filter((id) => !ids.includes(id)));
    };
    const timer = setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const now = Date.now();
        const expired = imageJobs.filter((id) => now - (runningJobs.get(id)?.startedAt ?? 0) >= 360_000);
        if (expired.length) {
          setImageError("Tạo ảnh quá 6 phút chưa xong. Job đã ngừng kiểm tra; hãy thử lại ảnh bị treo.");
          stop(expired);
          return;
        }
        const results = await callBe(ImageJobStatusesSchema, "article-image-jobs/status", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jobIds: imageJobs }),
        });
        const finished = results.filter((result) => result.state === "completed" || result.state === "failed");
        for (const result of finished) {
          if (result.state === "failed") setImageError(result.error || "Không tạo được ảnh. Hãy thử lại.");
          else console.info("[image-timing] job", { jobId: result.jobId, queueMs: result.queueMs, generationMs: result.generationMs });
        }
        if (finished.some((result) => result.state === "completed")) await reread();
        if (finished.length) stop(finished.map((result) => result.jobId));
      } catch {
        // The jobs go on in the backend: a lost request only means asking again at the next tick.
      } finally {
        checking = false;
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [imageJobs, base]);

  async function startImage(index: number, draftVersionId: number) {
    const job = await callBe(ImageJobSchema, "article-image-jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ articleId: detail.id, draftVersionId, index }),
    });
    runningJobs.set(job.jobId, { articleId: detail.id, startedAt: Date.now() });
    return job.jobId;
  }

  /** Paid: only ever called from a button. */
  async function generateImages(indexes: number[]) {
    const version = detail.draftVersionId;
    if (version === null) return;
    setBusy("images-generate");
    setImageError(null);
    const started = await Promise.allSettled(indexes.map((index) => startImage(index, version)));
    setImageJobs(jobsOf(detail.id));
    const failed = started.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") setImageError(errorMessage(failed.reason));
    setBusy("");
  }

  function keepFound(next: FoundImages | null) {
    if (next) foundFor.set(detail.id, next);
    else foundFor.delete(detail.id);
    setFound(next);
    setLooking({});
  }

  /** Proposes pictures that already exist. Nothing goes into the article until one is picked. */
  async function findImages(indexes: number[]) {
    setBusy("images-find");
    setImageError(null);
    setFailedFind([]);
    try {
      const next = await callBe(FoundImagesSchema, `${base}/images/find`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ indexes }),
      });
      const others = (found?.slots ?? []).filter((slot) => !indexes.includes(slot.index));
      keepFound({ slots: [...others, ...next.slots], unavailable: next.unavailable });
    } catch (cause) {
      setFailedFind(indexes);
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function takeProposals(indexes: number[]) {
    setBusy("images-use");
    setImageError(null);
    try {
      // One after the other: each answer carries the whole list.
      for (const index of indexes) {
        const image = proposals.get(index)?.[looking[index] ?? 0];
        if (!image) continue;
        const next = await callBe(ArticleDetailSchema, `${base}/images/${index}/${image.url ? "use-real" : "use-free"}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(image.url ? { referenceUrl: image.url } : { freeImageId: image.freeImageId }),
        });
        patch({ images: next.images });
      }
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  useEffect(() => {
    if (mode !== "make") return;
    let left = false;
    callBe(MuseStatusSchema, "images/muse-status")
      .then((state) => { if (!left) setMakerDown(Boolean(state.required) && !["ready", "connected"].includes(state.status)); })
      .catch(() => undefined);
    return () => { left = true; };
  }, [mode]);

  async function selectImage(index: number, selected: boolean) {
    setBusy("image-selection");
    setImageError(null);
    try {
      const next = await callBe(ArticleDetailSchema, `${base}/images/${index}/selection`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ selected }),
      });
      patch({ images: next.images });
      if (!selected) setZoomIndex(null);
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  /** Sends only what changed, so images finished meanwhile are kept. */
  async function editImage(index: number, fields: { alt?: string; caption?: string | null; sectionIndex?: number | null; placement?: "top" | "bottom" | null }) {
    const next = await callBe(ArticleDetailSchema, `${base}/images/${index}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(fields),
    });
    patch({ images: next.images });
  }

  async function updateImagePlacement(index: number, nextSection: number | undefined, nextPlacement: "top" | "bottom") {
    setBusy("image-placement");
    setImageError(null);
    try {
      await editImage(index, {
        sectionIndex: nextSection ?? null,
        placement: nextSection !== undefined && nextSection >= 0 ? nextPlacement : null,
      });
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function saveImageMeta(index: number, alt: string, caption: string) {
    setBusy("image-meta");
    setImageError(null);
    try {
      await editImage(index, { alt: alt.trim(), caption: caption.trim() || null });
      setEditingImage(null);
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function uploadRealImage(index: number, file: File) {
    const allowed = ["image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type)) {
      setImageError("Chỉ nhận ảnh định dạng PNG, JPEG hoặc WebP.");
      return;
    }
    if (file.size > 5_000_000) {
      setImageError("Ảnh phải nhỏ hơn 5 MB.");
      return;
    }
    setBusy(`upload-${index}`);
    setImageError(null);
    try {
      const upload = await shrinkImage(file);
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? "");
          const comma = result.indexOf(",");
          resolve(comma >= 0 ? result.slice(comma + 1) : result);
        };
        reader.onerror = () => reject(reader.error ?? new Error("Không đọc được file ảnh"));
        reader.readAsDataURL(upload);
      });
      const next = await callBe(ArticleDetailSchema, `${base}/images/${index}/upload-real`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ contentType: upload.type, dataBase64 }),
      });
      patch({ images: next.images });
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  /** Approves the version on screen. Throws with the reason when it could not. */
  async function approve(versionId: number) {
    try {
      const updated = await approveWritingArticle(detail.id, versionId, group?.revision);
      if (group) {
        patch({ status: updated.status, approvedVersionId: updated.approvedVersionId, draftReport: updated.draftReport, images: updated.images });
        await onGroupApproved?.();
      } else {
        await reread();
      }
    } catch (cause) {
      if (group) await onGroupConflict?.(cause);
      // A refusal can come with a fresh report.
      else await reread().catch(() => undefined);
      throw cause;
    }
  }

  /** The one main button. The clipboard is opened inside the click, because browsers refuse it later. */
  async function approveAndCopy() {
    if (approvalLock.current || busy || !groupSelected) return;
    approvalLock.current = true;
    setBusy("approve");
    setError(null);
    setToast(null);
    let approvedNow = approved;
    let missing = 0;
    const content = (async () => {
      // What was typed a moment ago belongs in the copy, also when an older version was approved.
      const versionId = await settle();
      if (versionId === null) throw new Error("Chưa lưu được bài. Hãy thử lưu lại.");
      if (!approvedNow || versionId !== detail.draftVersionId) {
        approvedNow = false;
        await approve(versionId);
        approvedNow = true;
      }
      const data = await callBe(ExportPackageSchema, `${base}/export`);
      const built = await richHtml(detail.id, data, detail.draft?.draft.sections ?? []);
      missing = built.missing;
      return { data, html: built.html };
    })();
    try {
      await copyRich(content.then(({ html }) => html));
      const { data } = await content;
      setToast(copiedToast(data, missing));
    } catch (cause) {
      // Approving and copying can fail apart: say which one did.
      setToast(await content.then(
        () => ({ ok: false, text: "Bài đã duyệt nhưng trình duyệt chưa cho copy. Bấm Copy bài một lần nữa." }),
        () => ({ ok: false, text: approvedNow ? `Bài đã duyệt nhưng chưa lấy được bản copy: ${errorMessage(cause)}` : errorMessage(cause) }),
      ));
    } finally {
      approvalLock.current = false;
      setBusy("");
    }
  }

  /** Only ideas (scene, alt, place); making the pictures costs money and waits for a click. */
  async function images() {
    if (suggestingFor.has(detail.id)) return;
    suggestingFor.add(detail.id);
    setBusy("images");
    setError(null);
    setImageError(null);
    try {
      const next = await callBe(ArticleDetailSchema, `${base}/images`, { method: "POST" });
      patch({ images: next.images });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      suggestingFor.delete(detail.id);
      setBusy("");
    }
  }

  const uploadButton = (index: number) => (
    <label className={`${button} btn-sm cursor-pointer`} title="PNG, JPEG hoặc WebP, tối đa 5 MB">
      {busy === `upload-${index}` ? "Đang tải…" : "Tải ảnh lên"}
      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy !== ""}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void uploadRealImage(index, file);
          e.target.value = "";
        }} />
    </label>
  );

  const slot = useSyncExternalStore(() => () => {}, () => document.getElementById(MAIN_SLOT), () => null);
  const mainButton = open.length > 0
    ? { label: `Xem ${open.length} chỗ cần sửa`, run: openChecks, disabled: false }
    : { label: busy === "approve" ? "Đang chuẩn bị…" : approved ? "Copy bài" : "Duyệt và copy", run: () => void approveAndCopy(), disabled: !groupSelected || busy !== "" || incomplete > 0 };

  return (
    <>
      {visible && slot && createPortal(
        <button type="button" className={`${primary} btn-sm main-action`} disabled={mainButton.disabled} onClick={mainButton.run}
          title={incomplete > 0 ? `Còn ${incomplete} mục chưa viết xong` : !groupSelected ? "Chọn bản này trước khi duyệt" : undefined}>
          {busy === "approve" && <span className="spinner" aria-hidden="true" />}
          {mainButton.label}
        </button>, slot)}
      {visible && toast && <ToastView toast={toast} close={() => setToast(null)} />}

      <section id={PAGE_PARTS.images} className="page-part card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="part-title">Ảnh cho bài</h2>
          <SlidingTabs as="links" className="max-sm:w-full" label="Cách thêm ảnh" value={mode} onChange={setMode}
            tabs={[{ id: "find", label: `${finder} tìm ảnh` }, { id: "make", label: "Tạo ảnh AI" }]} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-60 text-sm text-muted">
            {mode === "find"
              ? `${finder} tìm ảnh trên website Hupuna, các kho ảnh được phép dùng lại và toàn mạng. Bạn chọn ảnh nào thì ảnh đó mới vào bài.`
              : "AI vẽ ảnh theo cảnh đã ghi, có tốn phí. Ảnh chờ bạn duyệt rồi mới vào bài."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {mode === "find" && <ModelPicker compact disabled={busy !== ""} />}
            {mode === "find" && proposals.size > 0 && (
              <button type="button" className={button} disabled={busy !== ""} onClick={() => void takeProposals([...proposals.keys()])}>
                {busy === "images-use" ? "Đang thêm ảnh…" : `Dùng ${proposals.size} ảnh đang chọn`}
              </button>
            )}
            {mode === "find" && proposals.size === 0 && withoutPicture.length > 0 && (
              <button type="button" className={button} disabled={busy !== ""} onClick={() => void findImages(withoutPicture)}>
                Tìm {withoutPicture.length} ảnh
              </button>
            )}
            {mode === "make" && withoutPicture.length > 0 && (
              <button type="button" className={button} disabled={busy !== "" || imageJobs.length > 0 || makerDown} onClick={() => void generateImages(withoutPicture)}>
                Tạo {withoutPicture.length} ảnh AI
              </button>
            )}
            <button type="button" className={button} disabled={busy !== "" || imageJobs.length > 0} onClick={images}>
              {busy === "images" && <span className="spinner" aria-hidden="true" />}
              {busy === "images" ? "AI đang gợi ý…" : detail.images.length ? "Gợi ý lại" : "Gợi ý ảnh cần chụp"}
            </button>
          </div>
        </div>
        {mode === "find" && <SiteImageSync disabled={busy !== ""} onDone={() => keepFound(null)} />}
        {busy === "images" && <TaskLoading label="AI đang gợi ý ảnh cho bài viết…" />}
        {busy === "images-find" && <TaskLoading label={`${finder} đang tìm ảnh và chọn ảnh hợp từng mục…`} />}
        {mode === "make" && makerDown && (
          <p role="status" className="rounded-lg bg-warn/8 p-3 text-sm text-warn">Dịch vụ tạo ảnh AI đang mất kết nối nên chưa tạo ảnh mới được. Bạn dùng cách tìm ảnh hoặc tải ảnh lên.</p>
        )}
        {mode === "find" && found && busy === "" && withoutPicture.some((i) => !proposals.has(i)) && (
          <p role="status" className="hint">
            {proposals.size === 0 ? "Chưa tìm được ảnh hợp." : `Còn ${withoutPicture.length - proposals.size} vị trí chưa có ảnh hợp.`} Bạn sửa vị trí, tải ảnh lên hoặc tạo ảnh AI.
          </p>
        )}
        {mode === "find" && found && found.unavailable.length > 0 && (
          <details className="text-sm text-muted">
            <summary className="cursor-pointer">{found.unavailable.length} nguồn ảnh không dùng được lần này</summary>
            <ul className="mt-1 flex flex-col gap-1">
              {found.unavailable.map((item) => <li key={item.source}>{item.source}: {item.reason}</li>)}
            </ul>
          </details>
        )}
        {imageError && (
          <Problem message={imageError} retryLabel="Dùng Claude của bạn"
            retry={mode === "find" && finder === "AI" && failedFind.length > 0 ? () => { myClaude.set(DEFAULT_CLAUDE_MODEL); void findImages(failedFind); } : undefined} />
        )}
        {imageJobs.length > 0 && <p role="status" className="hint">Đang tạo {imageJobs.length} ảnh AI. Ảnh sẽ hiện khi tạo xong…</p>}
        {imageJobs.length > 0 && detail.images.length === 0 && (
          <div className="flex h-28 w-40 items-center justify-center rounded-md border border-line bg-raised px-2 text-center text-xs text-muted">
            Đang tạo gợi ý ảnh và alt…
          </div>
        )}
        <ul className="picture-grid">
          {detail.images.map((image, i) => {
            const sections = detail.draft?.draft.sections ?? [];
            const wpReady = Boolean(image.publishedUrl || image.referenceUrl);
            const secVal = image.sectionIndex === undefined || image.sectionIndex >= sections.length ? "" : String(image.sectionIndex);
            const placeVal = image.placement ?? "bottom";
            const options = mode === "find" ? proposals.get(i) : undefined;
            const look = looking[i] ?? 0;
            const references = mode === "find" && withoutPicture.includes(i)
              ? found?.slots.find((slot) => slot.index === i && slot.shot === image.shot)?.references ?? [] : [];
            return (
              <li key={i} className="picture-card">
                <div className="picture-frame">
                  {image.selected === false ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted">
                      <span>Đã bỏ chọn ảnh</span>
                      <button type="button" className={button} disabled={busy !== ""} onClick={() => void selectImage(i, true)}>Hoàn tác</button>
                    </div>
                  ) : pictureUrl(detail.id, image) ? (
                    <button type="button" className="group relative block h-full w-full cursor-zoom-in text-left" title={image.alt}
                      aria-label={`Phóng to ảnh ${i + 1}: ${image.alt}`} onClick={() => setZoomIndex(i)}>
                      <img className="picture" loading="lazy" src={pictureUrl(detail.id, image)} alt={image.alt} onLoad={(event) => {
                        const entries = performance.getEntriesByName(event.currentTarget.currentSrc, "resource");
                        const entry = entries.at(-1) as PerformanceResourceTiming | undefined;
                        console.info("[image-timing] download", { imageId: image.generatedImageId, downloadMs: entry ? Math.round(entry.duration) : null, bytes: entry?.transferSize ?? null });
                      }} />
                      {image.pending && (
                        <span className="picture-tag text-warn">Chờ duyệt</span>
                      )}
                      {wpReady && !image.pending && (
                        <span className="picture-tag text-ok">
                          {image.publishedUrl ? "Đã lên WP" : "Ảnh trên website"}
                        </span>
                      )}
                    </button>
                  ) : options ? (
                    <>
                      <img className="picture" src={options[look].previewUrl} alt={options[look].title || image.alt} />
                      <span className="picture-tag text-accent">Ảnh đề xuất</span>
                    </>
                  ) : (
                    <div className="picture-empty">
                      {imageJobs.length > 0 || busy === "images-find" ? <span className="spinner" aria-hidden="true" /> : (
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3" /><circle cx="8.5" cy="10" r="1.6" /><path d="M3.5 17l5-4.5 3.5 3 3.5-3.5 5 4.5" /></svg>
                      )}
                      <p className="line-clamp-3" title={image.shot}>{imageJobs.length ? "Đang tạo ảnh…" : busy === "images-find" ? "Đang tìm ảnh…" : image.shot}</p>
                      {!imageJobs.length && (
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {mode === "find"
                            ? <button type="button" className={`${button} btn-sm`} disabled={busy !== ""} onClick={() => void findImages([i])}>Tìm ảnh</button>
                            : <button type="button" className={`${button} btn-sm`} disabled={busy !== "" || makerDown} onClick={() => void generateImages([i])}>Tạo ảnh AI</button>}
                          {uploadButton(i)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {image.selected !== false && options && (
                  <ImageCandidates candidates={options} chosen={look} disabled={busy !== ""}
                    onChoose={(next) => setLooking((all) => ({ ...all, [i]: next }))} onUse={() => void takeProposals([i])} />
                )}
                {references.length > 0 && <WebReferences images={references} />}
                {image.selected !== false && image.pending && (
                  <div className="flex flex-wrap gap-2 border-t border-line bg-surface p-2">
                    <button type="button" className={`${button} btn-sm`} disabled={busy !== ""} onClick={() => void selectImage(i, true)}>Duyệt ảnh</button>
                    <button type="button" className={`${button} btn-sm`} disabled={busy !== "" || imageJobs.length > 0} onClick={() => void generateImages([i])}>Tạo lại</button>
                  </div>
                )}
                {image.selected !== false && (
                  <div className="flex flex-1 flex-col gap-2 p-3 text-sm">
                    <p className="line-clamp-2" title={image.alt}>{image.alt || "Chưa có mô tả ảnh"}</p>
                    <Credit image={image} />
                    <details className="picture-more">
                      <summary>
                        {image.sectionIndex === undefined || image.sectionIndex >= sections.length ? "Không chèn vào bài" : image.sectionIndex < 0 ? "Ảnh đại diện" : `Mục ${image.sectionIndex + 1}`}
                        <span>Tùy chỉnh</span>
                      </summary>
                      <div className="flex flex-col gap-2 pt-2">
                        <select aria-label={`Vị trí mục cho ảnh ${i + 1}`} className="field" disabled={busy !== ""} value={secVal}
                          onChange={(e) => void updateImagePlacement(i, e.target.value === "" ? undefined : Number(e.target.value), placeVal)}>
                          <option value="">Không chèn vào bài</option>
                          <option value="-1">Ảnh đại diện</option>
                          {sections.map((sec, idx) => <option key={idx} value={String(idx)}>Mục {idx + 1}: {sec.heading}</option>)}
                        </select>
                        {image.sectionIndex !== undefined && image.sectionIndex >= 0 && (
                          <select aria-label={`Đặt đầu hay cuối mục cho ảnh ${i + 1}`} className="field" disabled={busy !== ""} value={placeVal}
                            onChange={(e) => void updateImagePlacement(i, image.sectionIndex, e.target.value as "top" | "bottom")}>
                            <option value="top">Đầu mục</option>
                            <option value="bottom">Cuối mục</option>
                          </select>
                        )}
                        <p className={`text-xs ${altHasKeyword(image.alt) ? "text-ok" : "text-warn"}`}>
                          {altHasKeyword(image.alt) ? "Mô tả ảnh có từ khóa chính" : "Mô tả ảnh chưa có từ khóa chính"}
                        </p>
                        <p className="truncate font-mono text-xs text-muted" title="Tên file nên dùng khi đăng">{seoImageFilename(image.alt, detail.focusKeyword, i)}</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={`${button} btn-sm`} disabled={busy !== ""}
                            onClick={() => setEditingImage({ index: i, alt: image.alt, caption: image.caption ?? "" })}>Sửa mô tả</button>
                          {pictureUrl(detail.id, image) && uploadButton(i)}
                          {image.generatedImageId && (
                            <a className={`${button} btn-sm`} href={pictureUrl(detail.id, image)} download={seoImageFilename(image.alt, detail.focusKeyword, i)}>Tải về</a>
                          )}
                        </div>
                      </div>
                    </details>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {zoomIndex !== null && pictureUrl(detail.id, detail.images[zoomIndex]) && detail.images[zoomIndex].selected !== false && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" role="presentation" onClick={() => setZoomIndex(null)}>
          <div className="flex max-h-full w-full max-w-5xl flex-col gap-3" role="dialog" aria-modal="true" aria-label="Xem ảnh lớn" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className={button}
                disabled={busy !== ""}
                onClick={() => {
                  const target = detail.images[zoomIndex];
                  if (target) setEditingImage({ index: zoomIndex, alt: target.alt, caption: target.caption ?? "" });
                }}
              >
                Sửa alt / chú thích
              </button>
              <a
                href={pictureUrl(detail.id, detail.images[zoomIndex])}
                download={seoImageFilename(detail.images[zoomIndex].alt, detail.focusKeyword, zoomIndex)}
                className={button}
              >
                Tải ảnh chuẩn SEO
              </a>
              <label className={`${button} cursor-pointer`}>
                {busy === `upload-${zoomIndex}` ? "Đang tải…" : "Đổi ảnh từ máy"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={busy !== ""}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadRealImage(zoomIndex, file);
                    e.target.value = "";
                  }}
                />
              </label>
              <button type="button" className={button} disabled={busy !== ""} onClick={() => void selectImage(zoomIndex, false)}>Bỏ chọn ảnh</button>
              <button type="button" className={button} onClick={() => setZoomIndex(null)}>Đóng</button>
            </div>
            <img className="max-h-[75vh] w-full rounded-lg object-contain" src={pictureUrl(detail.id, detail.images[zoomIndex])} alt={detail.images[zoomIndex].alt} />
            <div className="flex flex-col gap-0.5 text-sm text-white">
              <p><strong>Alt:</strong> {detail.images[zoomIndex].alt}{detail.images[zoomIndex].generatedModel ? ` · ${detail.images[zoomIndex].generatedModel}` : ""}</p>
              {detail.images[zoomIndex].caption && <p><strong>Chú thích:</strong> {detail.images[zoomIndex].caption}</p>}
            </div>
          </div>
        </div>
      )}

      {editingImage && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={() => setEditingImage(null)}>
          <div
            className="card flex w-full max-w-lg flex-col gap-4 shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-label="Sửa alt và chú thích ảnh"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Sửa alt và chú thích ảnh #{editingImage.index + 1}</h3>
              <button type="button" className="text-sm text-muted hover:text-text" onClick={() => setEditingImage(null)}>✕</button>
            </div>

            <label className="flex flex-col gap-1 text-sm">
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">Alt ảnh (SEO — Rank Math kiểm tra)</span>
                <span className={`text-xs ${altHasKeyword(editingImage.alt) ? "text-ok" : "text-warn"}`}>
                  {altHasKeyword(editingImage.alt) ? "✓ Có từ khóa chính" : `Chưa có "${detail.focusKeyword}"`}
                </span>
              </span>
              <input
                type="text"
                className={field}
                value={editingImage.alt}
                placeholder={`Mô tả ảnh có chứa "${detail.focusKeyword}"...`}
                onChange={(e) => setEditingImage({ ...editingImage, alt: e.target.value })}
              />
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Chú thích hiển thị dưới ảnh (Caption — tùy chọn)</span>
              <input
                type="text"
                className={field}
                value={editingImage.caption}
                placeholder="Để trống sẽ dùng giống Alt ảnh"
                onChange={(e) => setEditingImage({ ...editingImage, caption: e.target.value })}
              />
              <span className="text-xs text-muted">Chú thích in nghiêng căn giữa bên dưới ảnh khi copy sang WordPress hoặc tải HTML.</span>
            </label>

            <div className="flex justify-end gap-2">
              <button type="button" className={button} disabled={busy === "image-meta"} onClick={() => setEditingImage(null)}>
                Hủy
              </button>
              <button
                type="button"
                className={primary}
                disabled={busy === "image-meta" || !editingImage.alt.trim()}
                onClick={() => void saveImageMeta(editingImage.index, editingImage.alt, editingImage.caption)}
              >
                {busy === "image-meta" ? "Đang lưu…" : "Lưu thay đổi"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      <section id={PAGE_PARTS.publish} className="page-part card flex min-w-0 flex-col gap-4">
        <h2 className="part-title">Đăng bài</h2>
        {!groupSelected && <p className="hint">{group ? "Chọn bản này trước khi duyệt." : "Chưa xác nhận được trạng thái nhóm."}</p>}
        {error && <Problem message={error} retry={approved ? () => { setError(null); void load(); } : undefined} />}
        {!approved && (
          <p className="max-w-[70ch] text-sm text-muted">
            {incomplete > 0 ? "Bài còn phần chưa viết. Viết nốt rồi mới duyệt được."
              : open.length > 0 ? "Xử lý các chỗ cần sửa rồi bấm Duyệt và copy ở thanh trên cùng."
              : "Bấm Duyệt và copy ở thanh trên cùng, rồi dán vào WordPress. Tiêu đề, meta và slug cho Rank Math sẽ hiện ở đây."}
          </p>
        )}
        {approved && pack && <Package articleId={detail.id} pack={pack} sections={detail.draft?.draft.sections ?? []} copy={() => void approveAndCopy()} busy={busy !== ""} />}
        {approved && !pack && !error && <div role="status" aria-label="Đang tải bản xuất" className="skeleton h-24 w-full" />}
        {overview && (
          <details className="review-more">
            <summary>Tổng quan SEO</summary>
            <div className="pt-3">{overview}</div>
          </details>
        )}
      </section>
    </>
  );
}

type Toast = { ok: boolean; text: string };

/** The article body with its pictures inside, ready for the visual editor of WordPress. */
async function richHtml(articleId: number, pack: ExportPackage, sections: { heading: string }[]) {
  const { dataUrls, missing } = await fetchImageDataUrls(articleId, pack.images);
  const closing = [pack.faqHtml, pack.relatedHtml, pack.sourcesHtml].filter((part) => part.trim()).map((part) => `\n${part.trim()}`).join("");
  return { html: `${insertLocalImagesIntoHtml(pack.html, pack.images, dataUrls, sections)}${closing}`, missing };
}

/** Takes a promise: the browser only allows the clipboard at the moment of the click. */
async function copyRich(html: Promise<string>) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return navigator.clipboard.writeText(await html);
  const as = (type: string) => html.then((text) => new Blob([text], { type }));
  await navigator.clipboard.write([new ClipboardItem({ "text/html": as("text/html"), "text/plain": as("text/plain") })]);
}

function copiedToast(pack: ExportPackage, missing: number): Toast {
  if (missing) return { ok: false, text: `Đã copy bài nhưng thiếu ${missing} ảnh không tải được. Hãy copy lại trước khi dán vào WordPress.` };
  const has = packContents(pack);
  return { ok: true, text: `Đã copy bài kèm ${has.internal} link nội bộ, ${has.external} link ngoài, ${has.images} ảnh. Dán bằng Ctrl+V vào tab Trực quan của WordPress; Ctrl+Shift+V sẽ làm mất link.` };
}

const TOAST_MS = 9000;

function ToastView({ toast, close }: { toast: Toast; close: () => void }) {
  const closing = useRef(close);
  useEffect(() => { closing.current = close; });
  useEffect(() => {
    if (!toast.ok) return;
    const timer = setTimeout(() => closing.current(), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  return createPortal(
    <div className="toast" role={toast.ok ? "status" : "alert"} data-ok={toast.ok || undefined}>
      <p className="min-w-0 flex-1">{toast.text}</p>
      {toast.ok && <button type="button" className="text-link" onClick={() => { close(); scrollToPart("publish"); }}>Lấy tiêu đề, meta</button>}
      <button type="button" className="toast-close" aria-label="Đóng thông báo" onClick={close}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>, document.body);
}

type PackageProps = { articleId: number; pack: ExportPackage; sections: { heading: string }[]; copy: () => void; busy: boolean };

function Package({ articleId, pack, sections, copy, busy }: PackageProps) {
  const [richBusy, setRichBusy] = useState(false);
  const [richStatus, setRichStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const contents = packContents(pack);
  const h1 = (pack.h1 ?? "").trim() || pack.title;
  const rows: [string, string, number][] = [
    ["Title SEO (dán vào Rank Math)", pack.title, 1],
    ["Tiêu đề bài viết H1 (dán vào ô Title WordPress)", h1, 1],
    ["Meta description", pack.meta, 3],
    ["Focus keyword", [pack.focusKeyword, ...pack.secondaryKeywords].join(", "), 2],
    ["Slug", pack.slug, 1],
    ["Nội dung HTML (dán vào tab Văn bản)", pack.html, 12],
    ...(pack.faqHtml ? ([["FAQ (HTML)", pack.faqHtml, 8]] as [string, string, number][]) : []),
    ...(pack.relatedHtml ? ([["Bài viết liên quan (HTML)", pack.relatedHtml, 5]] as [string, string, number][]) : []),
    ...(pack.sourcesHtml ? ([["Nguồn tham khảo (HTML)", pack.sourcesHtml, 5]] as [string, string, number][]) : []),
    ...(pack.faqSchema ? ([["FAQ schema (không bắt buộc, dán vào khối HTML)", pack.faqSchema, 6]] as [string, string, number][]) : []),
  ];

  async function download() {
    setRichBusy(true);
    setRichStatus(null);
    try {
      const esc = (s: string) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const { html: body, missing } = await richHtml(articleId, pack, sections);
      const metaTag = pack.meta.trim()
        ? `\n<meta name="description" content="${esc(pack.meta.trim())}">`
        : "";
      const schemaBlock = pack.faqSchema.trim() ? `\n${pack.faqSchema.trim()}` : "";
      const html = `<!doctype html>\n<html lang="vi">\n<head>\n<meta charset="utf-8">\n<title>${esc(pack.title)}</title>${metaTag}${schemaBlock}\n</head>\n<body>\n<h1>${esc(h1)}</h1>\n${body}\n</body>\n</html>\n`;
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: `${pack.slug || "bai-viet"}.html` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (missing) setRichStatus({ ok: false, text: `File đã tải thiếu ${missing} ảnh không đọc được. Hãy thử tải lại.` });
    } catch (cause) {
      setRichStatus({ ok: false, text: `Không tạo được file: ${errorMessage(cause)}` });
    } finally {
      setRichBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={busy || richBusy} onClick={copy}>Copy bài có ảnh</button>
        <button type="button" className={button} disabled={richBusy} onClick={() => void download()}>{richBusy ? "Đang chuẩn bị…" : "Tải file .html"}</button>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Bản copy này có">
        {[
          { ok: contents.internal > 0, label: `${contents.internal} link nội bộ` },
          { ok: contents.external > 0, label: `${contents.external} link ngoài` },
          { ok: contents.focusAlt, label: contents.images === 0 ? "Chưa có ảnh nào" : contents.focusAlt ? `${contents.images} ảnh, alt có từ khóa chính` : `${contents.images} ảnh, alt chưa có từ khóa chính` },
        ].map((item) => (
          <li key={item.label} className={item.ok ? "text-ok" : "text-warn"}>{item.label}</li>
        ))}
      </ul>
      {richStatus && <p role="status" className={`text-xs font-medium ${richStatus.ok ? "text-ok" : "text-warn"}`}>{richStatus.text}</p>}
      <div className="reading-export-rows">
        {rows.map(([label, value, height]) => (
          <div key={label} className="flex min-w-0 flex-col gap-1 text-sm" data-wide={height > 3 || undefined}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{label}</span>
              <Copy text={value} label="Copy" context={label} />
            </div>
            <textarea readOnly aria-label={label} rows={height} className={field} value={value} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Copy({ text, label, context }: { text: string; label: string; context?: string }) {
  const [done, setDone] = useState("");
  return (
    <button
      type="button"
      className={`${button} shrink-0`}
      aria-label={context ? `${done || label} · ${context}` : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone("Đã copy");
        } catch {
          setDone("Không copy được");
        }
        setTimeout(() => setDone(""), 2000);
      }}
    >
      {done || label}
    </button>
  );
}
