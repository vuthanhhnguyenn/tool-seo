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
import { ArticlePreview } from "./article-preview";
import { ImageCandidates } from "./image-candidates";
import { WebReferences } from "./web-references";
import { SiteImageSync } from "./site-image-sync";
import { PictureEditor, type PictureOrder } from "./picture-editor";
import { PublishPackage, richHtml } from "./publish-package";
import { WebsiteImages } from "./website-images";
import { WpPublish } from "./wp-publish";
import { openBlocking } from "../_utils/draft-stream";
import { fullHtml, packContents } from "../_utils/pack-contents";
import { useAutoAccept } from "../_utils/auto-accept";
import { useImageJobs } from "../_utils/use-image-jobs";
import { downloadPicture, notOnWebsite, uploadStem } from "../_utils/website-images";
import { shrinkImage } from "../_utils/shrink-image";
import { occurrences, tokens } from "../_utils/seo-check";
import { z } from "zod";

/** Articles whose image ideas are being asked for, so reopening the tab does not ask twice. */
const suggestingFor = new Set<number>();
/** Pictures found but not yet picked, by article: reopening the tab must not search again. */
const foundFor = new Map<number, FoundImages>();
const MuseStatusSchema = z.object({ status: z.string(), required: z.boolean().optional(), message: z.string().optional() });
type ImageMode = "find" | "make";

type Picture = ArticleDetail["images"][number];
const fileUrl = (articleId: number, imageId: string) => `/api/be/writing/articles/${articleId}/images/generated/${encodeURIComponent(imageId)}`;
/** The picture to show: a file kept by the tool, or one already on the website. */
const pictureUrl = (articleId: number, image?: Picture) =>
  image?.generatedImageId
    ? fileUrl(articleId, image.generatedImageId)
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
  const [imageError, setImageError] = useState<string | null>(null);
  const autoAccept = useAutoAccept();
  const [mode, setMode] = useState<ImageMode>("find");
  const [found, setFound] = useState<FoundImages | null>(() => foundFor.get(detail.id) ?? null);
  /** Which proposed picture is being looked at, by place. */
  const [looking, setLooking] = useState<Record<number, number>>({});
  const [makerProblem, setMakerProblem] = useState("");
  const makerDown = makerProblem !== "";
  /** Places whose search failed, to offer it again with the owner's Claude. */
  const [failedFind, setFailedFind] = useState<number[]>([]);
  const finder = useMyClaude("writing") ? "Claude" : "AI";
  const [zoomIndex, setZoomIndex] = useState<number | null>(null);
  const [editingImage, setEditingImage] = useState<{ index: number; alt: string; caption: string } | null>(null);
  /** The picture whose edit form is open, by place. */
  const [changing, setChanging] = useState<number | null>(null);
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

  const { jobs: imageJobs, start: startImages, cancel: cancelImages } = useImageJobs({ articleId: detail.id, onDone: reread, onProblem: setImageError });
  const jobAt = (index: number) => imageJobs.find((job) => job.index === index);
  const toMake = withoutPicture.filter((index) => !jobAt(index));
  const pending = detail.images.flatMap((image, i) => (image.pending && image.selected !== false && !jobAt(i) ? [i] : []));

  /** Paid: only ever called from a button. */
  async function generateImages(indexes: number[]) {
    if (detail.draftVersionId === null) return;
    setBusy("images-generate");
    setImageError(null);
    await startImages(detail.draftVersionId, indexes, autoAccept.on);
    setBusy("");
  }

  /** The new picture always waits for a look: it takes the place of one that was good enough so far. */
  async function orderPicture(index: number, order: PictureOrder) {
    if (detail.draftVersionId === null) return;
    setChanging(null);
    setZoomIndex(null);
    setBusy("images-generate");
    setImageError(null);
    try {
      if ("shot" in order && order.shot !== detail.images[index].shot) await editImage(index, { shot: order.shot });
      await startImages(detail.draftVersionId, [index], false, "change" in order ? order.change : undefined);
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function takeVersion(index: number, imageId: string) {
    setBusy("image-version");
    setImageError(null);
    try {
      const next = await callBe(ArticleDetailSchema, `${base}/images/${index}/use-version`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ imageId }),
      });
      patch({ images: next.images });
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setChanging(null);
      setBusy("");
    }
  }

  async function stopImages(ids: string[]) {
    setBusy("images-cancel");
    setImageError(null);
    await cancelImages(ids);
    setBusy("");
  }

  async function acceptPending() {
    setBusy("images-accept");
    setImageError(null);
    try {
      // One after the other: each answer carries the whole list.
      for (const index of pending) {
        const next = await callBe(ArticleDetailSchema, `${base}/images/${index}/selection`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ selected: true }),
        });
        patch({ images: next.images });
      }
    } catch (cause) {
      setImageError(errorMessage(cause));
    } finally {
      setBusy("");
    }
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

  const formOpen = changing !== null;
  useEffect(() => {
    if (mode !== "make" && !formOpen) return;
    let left = false;
    callBe(MuseStatusSchema, "images/muse-status")
      .then((state) => { if (!left) setMakerProblem(state.required && !["ready", "connected"].includes(state.status) ? state.message || "Dịch vụ tạo ảnh AI đang mất kết nối." : ""); })
      .catch(() => undefined);
    return () => { left = true; };
  }, [mode, formOpen]);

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
  async function editImage(index: number, fields: { shot?: string; alt?: string; caption?: string | null; sectionIndex?: number | null; placement?: "top" | "bottom" | null }) {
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

  async function savePicture(index: number) {
    setImageError(null);
    try {
      await downloadPicture(detail.id, detail.images[index], uploadStem(detail.images[index], detail.focusKeyword, index));
    } catch (cause) {
      setImageError(errorMessage(cause));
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
      return { html: built.html, text: fullHtml(data), data };
    })();
    try {
      await copyRich(content);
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
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
            <SlidingTabs as="links" className="max-sm:w-full" label="Cách thêm ảnh" value={mode} onChange={setMode}
              tabs={[{ id: "find", label: `${finder} tìm ảnh` }, { id: "make", label: "Tạo ảnh AI" }]} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-60 text-sm text-muted">
            {mode === "find"
              ? `${finder} tìm ảnh trên website Hupuna, các kho ảnh được phép dùng lại và toàn mạng. Bạn chọn ảnh nào thì ảnh đó mới vào bài.`
              : `AI vẽ ảnh theo cảnh đã ghi, có thể tốn phí. ${autoAccept.on ? "Ảnh tạo xong vào thẳng bài." : "Ảnh chờ bạn duyệt rồi mới vào bài."}`}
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
            {mode === "make" && toMake.length > 0 && (
              <button type="button" className={button} disabled={busy !== "" || makerDown} onClick={() => void generateImages(toMake)}>
                Tạo {toMake.length} ảnh AI
              </button>
            )}
            {pending.length > 0 && (
              <button type="button" className={button} disabled={busy !== ""} onClick={() => void acceptPending()}>
                {busy === "images-accept" ? "Đang duyệt…" : pending.length > 1 ? `Duyệt cả ${pending.length} ảnh` : "Duyệt 1 ảnh"}
              </button>
            )}
            <button type="button" className={button} disabled={busy !== "" || imageJobs.length > 0} onClick={images}>
              {busy === "images" && <span className="spinner" aria-hidden="true" />}
              {busy === "images" ? "AI đang gợi ý…" : detail.images.length ? "Gợi ý lại" : "Gợi ý ảnh cần chụp"}
            </button>
          </div>
        </div>
        {mode === "make" && (
          <label className="flex items-start gap-2 self-start text-sm">
            <input type="checkbox" className="mt-1" checked={autoAccept.on} onChange={(event) => autoAccept.set(event.target.checked)} />
            Ảnh tạo xong tự vào bài, không cần duyệt
          </label>
        )}
        {mode === "find" && <SiteImageSync disabled={busy !== ""} onDone={() => keepFound(null)} />}
        {busy === "images" && <TaskLoading label="AI đang gợi ý ảnh cho bài viết…" />}
        {busy === "images-find" && <TaskLoading label={`${finder} đang tìm ảnh và chọn ảnh hợp từng mục…`} />}
        {mode === "make" && makerDown && (
          <p role="status" className="rounded-lg bg-warn/8 p-3 text-sm text-warn">{makerProblem} Trong lúc đó bạn dùng cách tìm ảnh hoặc tải ảnh lên.</p>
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
        {imageJobs.length > 0 && (
          <div className="hint flex flex-wrap items-center justify-between gap-2">
            <p role="status">Đang tạo {imageJobs.length} ảnh AI. Bạn có thể rời trang, ảnh vẫn tạo tiếp.</p>
            <button type="button" className={`${button} btn-sm`} disabled={busy !== ""} onClick={() => void stopImages(imageJobs.map((job) => job.jobId))}>
              {busy === "images-cancel" ? "Đang hủy…" : "Hủy tạo ảnh"}
            </button>
          </div>
        )}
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
                      {jobAt(i) ? <span className="picture-tag text-accent">Đang tạo ảnh mới…</span>
                        : image.pending && <span className="picture-tag text-warn">Chờ duyệt</span>}
                      {wpReady && !image.pending && !jobAt(i) && (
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
                      {jobAt(i) || busy === "images-find" ? <span className="spinner" aria-hidden="true" /> : (
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3" /><circle cx="8.5" cy="10" r="1.6" /><path d="M3.5 17l5-4.5 3.5 3 3.5-3.5 5 4.5" /></svg>
                      )}
                      <p className="line-clamp-3" title={image.shot}>{jobAt(i) ? "Đang tạo ảnh…" : busy === "images-find" ? "Đang tìm ảnh…" : image.shot}</p>
                      {!jobAt(i) && (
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
                    <button type="button" className={`${button} btn-sm`} disabled={busy !== "" || jobAt(i) !== undefined || makerDown} onClick={() => void generateImages([i])}>{jobAt(i) ? "Đang tạo lại…" : "Tạo lại"}</button>
                    {image.versions?.[0] && (
                      <button type="button" className={`${button} btn-sm`} disabled={busy !== "" || jobAt(i) !== undefined} onClick={() => void takeVersion(i, image.versions![0].generatedImageId)}>Về bản trước</button>
                    )}
                  </div>
                )}
                {image.selected !== false && (
                  <div className="flex flex-1 flex-col gap-2 p-3 text-sm">
                    <p className="line-clamp-2" title={image.alt}>{image.alt || "Chưa có mô tả ảnh"}</p>
                    {image.pending && image.change && <p className="line-clamp-2 text-xs text-muted" title={image.change}>Đã sửa: {image.change}</p>}
                    <Credit image={image} />
                    {pictureUrl(detail.id, image) && (
                      <button type="button" className={`${button} btn-sm self-start`} disabled={busy !== "" || jobAt(i) !== undefined} onClick={() => setChanging(i)}>Sửa ảnh bằng AI</button>
                    )}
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
                        <p className="truncate font-mono text-xs text-muted" title="Tên file nên dùng khi đăng">{uploadStem(image, detail.focusKeyword, i)}</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={`${button} btn-sm`} disabled={busy !== ""}
                            onClick={() => setEditingImage({ index: i, alt: image.alt, caption: image.caption ?? "" })}>Sửa mô tả</button>
                          {pictureUrl(detail.id, image) && uploadButton(i)}
                          {image.generatedImageId && (
                            <button type="button" className={`${button} btn-sm`} onClick={() => void savePicture(i)}>Tải về</button>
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
            <div className="flex flex-wrap items-center justify-end gap-2">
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
              <button type="button" className={button} disabled={busy !== "" || jobAt(zoomIndex) !== undefined} onClick={() => setChanging(zoomIndex)}>Sửa ảnh bằng AI</button>
              {detail.images[zoomIndex].generatedImageId && (
                <button type="button" className={button} onClick={() => void savePicture(zoomIndex)}>Tải ảnh chuẩn SEO</button>
              )}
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

      {changing !== null && detail.images[changing] && (
        <PictureEditor key={detail.images[changing].generatedImageId} image={detail.images[changing]} number={changing + 1}
          urlOf={(imageId) => fileUrl(detail.id, imageId)} current={pictureUrl(detail.id, detail.images[changing])}
          busy={busy !== ""} makerProblem={makerProblem} onClose={() => setChanging(null)}
          onOrder={(order) => void orderPicture(changing, order)} onUseVersion={(imageId) => void takeVersion(changing, imageId)} />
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

      {detail.draft && <ArticlePreview detail={detail} settle={settle} />}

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
        {approved && pack && (
          <WpPublish
            articleId={detail.id}
            pack={pack}
            images={detail.images}
            sections={detail.draft?.draft.sections ?? []}
            disabled={busy !== ""}
          />
        )}
        {approved && <WebsiteImages articleId={detail.id} images={detail.images} focusKeyword={detail.focusKeyword} disabled={busy !== ""} onImages={(images) => patch({ images })} />}
        {approved && pack && <PublishPackage articleId={detail.id} pack={pack} sections={detail.draft?.draft.sections ?? []} copy={() => void approveAndCopy()} busy={busy !== ""} />}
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

/**
 * `text` is the HTML code, which is what the Mã tab of WordPress takes; `html` is for visual editors.
 * Takes a promise: the browser only allows the clipboard at the moment of the click.
 */
async function copyRich(content: Promise<{ html: string; text: string }>) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return navigator.clipboard.writeText((await content).text);
  const as = (type: string, part: "html" | "text") => content.then((both) => new Blob([both[part]], { type }));
  await navigator.clipboard.write([new ClipboardItem({ "text/html": as("text/html", "html"), "text/plain": as("text/plain", "text") })]);
}

function copiedToast(pack: ExportPackage, missing: number): Toast {
  if (missing) return { ok: false, text: `Đã copy bài nhưng thiếu ${missing} ảnh không tải được. Hãy copy lại trước khi dán vào WordPress.` };
  const waiting = notOnWebsite(pack.images).length;
  if (waiting) return { ok: false, text: `Đã copy bài, nhưng ${waiting} ảnh chưa có trên website nên dán vào WordPress sẽ không thấy. Đưa ảnh lên website ở phần Đăng bài rồi copy lại.` };
  const has = packContents(pack);
  return { ok: true, text: `Đã copy bài kèm ${has.internal} link nội bộ, ${has.external} link ngoài, ${has.images} ảnh. Dán vào tab Mã của WordPress để giữ đủ ảnh và bảng.` };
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
