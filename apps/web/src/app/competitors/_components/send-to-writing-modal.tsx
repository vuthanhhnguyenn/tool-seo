"use client";

import {
  ArticleCreateSchema,
  ArticleDetailSchema,
  ProductGroupSchema,
  WritingStyleSchema,
  effective,
  type ArticleCreate,
  type ArticleDetail,
  type Intent,
  type KeywordCandidateDto,
  type ReferenceOutlineOption,
  type SemanticKeywordItem,
} from "@seo/shared";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";

const GroupsSchema = ProductGroupSchema.array();

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function uniqueLines(value: string, excluded: string[] = []): string[] {
  const seen = new Set(excluded.map(normalizeText).filter(Boolean));
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      const key = normalizeText(line);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function inferIntent(
  approved: KeywordCandidateDto[],
  option: ReferenceOutlineOption | null,
): Intent {
  const counts = new Map<Intent, number>();
  for (const c of approved) {
    const it = effective(c.intent) ?? c.intentHint;
    if (it) counts.set(it, (counts.get(it) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (top) return top;
  if (option?.contentType === "blog") return "informational";
  if (option?.contentType === "product_page") return "transactional";
  return "commercial";
}

function buildOutlineNotes(
  option: ReferenceOutlineOption | null,
  selectedTitle: string | null,
  readablePageCount: number,
): string {
  const lines: string[] =
    readablePageCount < 3
      ? [
          `Độ tin cậy thấp: chỉ đọc được ${readablePageCount} trang đối thủ. Chỉ dùng dữ liệu này làm gợi ý, không xem là xu hướng chung hoặc dữ kiện đã kiểm chứng.`,
        ]
      : [];
  if (option) {
    lines.push(
      `[Tham khảo từ Nghiên cứu đối thủ — ${option.angle}]`,
      "Chỉ dùng làm gợi ý cấu trúc và độ phủ; nhận định/URL không tự trở thành dữ kiện đã kiểm chứng.",
      `Đối tượng: ${option.targetAudience}`,
      `Định hướng: ${option.summary}`,
    );
    const title = selectedTitle || option.titleOptions[0];
    if (title) lines.push(`Title SEO đề xuất: ${title}`);
    if (option.slug) lines.push(`Slug đề xuất: /${option.slug}`);
    if (option.metaDescription)
      lines.push(`Meta description: ${option.metaDescription}`);
    lines.push(`H1 đề xuất: ${option.suggestedH1}`);
    if (option.sections.length > 0) {
      lines.push("Khung dàn ý H2/H3 tham khảo:");
      for (const sec of option.sections) {
        const prefix = sec.tag === "h3" ? "  - [H3]" : "- [H2]";
        lines.push(`${prefix} ${sec.heading} (${sec.reason})`);
      }
    }
  }
  return lines.join("\n");
}

export function SendToWritingModal({
  open,
  onClose,
  focusKeyword,
  approvedKeywords,
  activeOption,
  selectedTitle,
  semanticItems = [],
  competitorRunId,
  readablePageCount,
}: {
  open: boolean;
  onClose: () => void;
  focusKeyword: string;
  approvedKeywords: KeywordCandidateDto[];
  activeOption: ReferenceOutlineOption | null;
  selectedTitle: string | null;
  semanticItems?: SemanticKeywordItem[];
  /** The competitor run this modal was opened from; the writer reads its data directly. */
  competitorRunId: number;
  readablePageCount: number;
}) {
  const router = useRouter();
  const groups = useLoad(GroupsSchema, "catalog/groups");

  const defaultSecondary = useMemo(() => {
    const seedNorm = normalizeText(focusKeyword);
    const seen = new Set<string>([seedNorm]);
    const list: string[] = [];
    for (const c of approvedKeywords) {
      const kw = effective(c.keyword).trim();
      const key = normalizeText(kw);
      if (!kw || seen.has(key)) continue;
      seen.add(key);
      list.push(kw);
      if (list.length >= 30) break;
    }
    return list;
  }, [approvedKeywords, focusKeyword]);

  const defaultQuestions = useMemo(() => {
    if (!activeOption) return [];
    return activeOption.sections
      .filter((s) => s.group === "faq")
      .map((s) => s.heading.trim())
      .filter(Boolean)
      .slice(0, 10);
  }, [activeOption]);

  const selectedLsi = semanticItems.filter((i) => i.selected && i.kind === "lsi");
  const selectedSem = semanticItems.filter(
    (i) => i.selected && i.kind === "semantic",
  );

  const [kw, setKw] = useState(focusKeyword);
  const [groupId, setGroupId] = useState<number>(36);
  const [intent, setIntent] = useState<Intent>("commercial");
  const [pageType, setPageType] = useState<ArticleCreate["pageType"]>("blog");
  const [secondaryText, setSecondaryText] = useState("");
  const [questionsText, setQuestionsText] = useState("");
  const [includeOutlineNotes, setIncludeOutlineNotes] = useState(true);
  const [notes, setNotes] = useState("");
  const [facts, setFacts] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ArticleDetail | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = globalThis.setTimeout(() => {
      setKw(focusKeyword);
      setIntent(inferIntent(approvedKeywords, activeOption));
      setPageType(
        activeOption?.contentType === "blog" || !activeOption
          ? "blog"
          : "product",
      );
      setSecondaryText(defaultSecondary.join("\n"));
      setQuestionsText(defaultQuestions.join("\n"));
      const builtNotes = buildOutlineNotes(
        activeOption,
        selectedTitle,
        readablePageCount,
      );
      setIncludeOutlineNotes(Boolean(builtNotes));
      setNotes(builtNotes);
      setFacts("");
      setError(null);
      setCreated(null);
    }, 0);
    return () => globalThis.clearTimeout(id);
  }, [
    open,
    focusKeyword,
    approvedKeywords,
    activeOption,
    selectedTitle,
    defaultSecondary,
    defaultQuestions,
    readablePageCount,
  ]);

  // Auto-select matching product group from Hupuna catalog
  useEffect(() => {
    if (!open || !groups.data || groups.data.length === 0) return;
    const normSeed = normalizeText(focusKeyword);
    const matched = groups.data.find((g) => {
      const normName = normalizeText(g.name);
      return (
        normSeed.includes(normName) ||
        normName.includes(normSeed) ||
        normName.split(/\s+/).some((w) => w.length >= 2 && normSeed.includes(w))
      );
    });
    const nextId = matched?.id ?? groups.data[0].id;
    const id = globalThis.setTimeout(() => setGroupId(nextId), 0);
    return () => globalThis.clearTimeout(id);
  }, [open, groups.data, focusKeyword]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const focus = kw.trim();
    const secondaryKeywords = uniqueLines(secondaryText, [focus]).slice(0, 30);
    const questions = uniqueLines(questionsText).slice(0, 10);

    const parsed = ArticleCreateSchema.safeParse({
      focusKeyword: focus,
      secondaryKeywords,
      questions,
      groupId,
      intent,
      pageType,
      notes: includeOutlineNotes ? notes.trim() : "",
      facts: facts.trim(),
      competitorRunId,
      style: WritingStyleSchema.parse({}),
    });

    if (!parsed.success) {
      setError(
        "Dữ liệu chưa hợp lệ: cần từ khóa chính, tối đa 30 từ khóa phụ, 10 câu hỏi và thông tin Hupuna tối đa 2.000 ký tự.",
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const detail = await callBe(
        ArticleDetailSchema,
        "writing/articles",
        jsonBody("POST", parsed.data),
      );
      if (detail.similarTitles.length > 0) {
        setCreated(detail);
        return;
      }
      onClose();
      router.push(`/writing/${detail.id}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[#0f1b3d]">
              Chuyển sang Viết bài
            </h3>
            <p className="mt-0.5 text-xs text-[#53648c]">
              Tự động đổ từ khóa đã duyệt và khung dàn ý tham khảo vào Brief của
              module Viết bài.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-[#5b6c93] hover:text-[#0f1b3d]"
          >
            ✕
          </button>
        </div>

        {created ? (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
            <p className="font-semibold text-amber-900">
              Website Hupuna đã có {created.similarTitles.length} bài viết gần
              giống từ khóa &ldquo;{created.focusKeyword}&rdquo;:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-amber-900">
              {created.similarTitles.map((item) => (
                <li key={item.url}>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {item.title}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#d3def7] bg-white px-4 py-2 text-xs font-medium text-[#243459]"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  router.push(`/writing/${created.id}`);
                }}
                className="rounded-lg bg-[#3b8cff] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4153db]"
              >
                Vẫn mở bài #{created.id} để viết
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="mt-4 flex flex-col gap-3.5"
          >
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#243459]">
                  Từ khóa chính *
                </label>
                <input
                  type="text"
                  required
                  value={kw}
                  onChange={(e) => setKw(e.target.value)}
                  className="w-full rounded-lg border border-[#d3def7] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#243459]">
                  Nhóm sản phẩm Hupuna *
                </label>
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-2 text-sm"
                >
                  {(groups.data ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#243459]">
                  Loại bài
                </label>
                <select
                  value={pageType}
                  onChange={(e) =>
                    setPageType(e.target.value as ArticleCreate["pageType"])
                  }
                  className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-2 text-sm"
                >
                  <option value="blog">Bài blog / hướng dẫn</option>
                  <option value="product">Trang sản phẩm / danh mục</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#243459]">
                  Ý định tìm kiếm (Intent)
                </label>
                <select
                  value={intent}
                  onChange={(e) => setIntent(e.target.value as Intent)}
                  className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-2 text-sm"
                >
                  <option value="informational">Thông tin (Informational)</option>
                  <option value="commercial">Thương mại (Commercial)</option>
                  <option value="transactional">Mua hàng (Transactional)</option>
                  <option value="navigational">Điều hướng (Navigational)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#243459]">
                Từ khóa phụ đã duyệt (mỗi dòng 1 từ, tối đa 30)
              </label>
              <textarea
                rows={4}
                value={secondaryText}
                onChange={(e) => setSecondaryText(e.target.value)}
                placeholder="Chưa có từ khóa phụ đã duyệt — bạn vẫn có thể nhập thêm tại đây..."
                className="w-full rounded-lg border border-[#d3def7] px-3 py-2 text-xs"
              />
            </div>

            {questionsText && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#243459]">
                  Câu hỏi FAQ trích từ dàn ý (mỗi dòng 1 câu)
                </label>
                <textarea
                  rows={2}
                  value={questionsText}
                  onChange={(e) => setQuestionsText(e.target.value)}
                  className="w-full rounded-lg border border-[#d3def7] px-3 py-2 text-xs"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#243459]">
                Thông tin của Hupuna cho bài này
              </label>
              <textarea
                rows={3}
                value={facts}
                onChange={(e) => setFacts(e.target.value)}
                placeholder="Giá, chính sách, ưu điểm riêng mà bài được nói. Bỏ trống thì AI ghi [CẦN BỔ SUNG: …]."
                className="w-full rounded-lg border border-[#d3def7] px-3 py-2 text-xs"
              />
              <p className="mt-1 text-xs text-[#53648c]">
                Tối đa 2.000 ký tự. Sửa lại được ở tab Dàn ý.
              </p>
            </div>

            <div className="rounded-lg border border-[#e5e8f2] bg-[#f7faff] p-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#1a2850]">
                <input
                  type="checkbox"
                  checked={includeOutlineNotes}
                  onChange={(e) => setIncludeOutlineNotes(e.target.checked)}
                />
                Gửi kèm khung tham khảo và ghi chú độ tin cậy nguồn (nếu có)
                vào Ghi chú cho AI viết bài
              </label>
              {includeOutlineNotes && (
                <textarea
                  rows={5}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-2 w-full rounded-lg border border-[#d3def7] bg-white px-3 py-2 font-mono text-xs leading-5"
                />
              )}
            </div>

            {(selectedLsi.length > 0 || selectedSem.length > 0) && (
              <p className="rounded-lg bg-[#f1f6ff] px-3 py-2 text-xs leading-5 text-[#43547d]">
                Đã tick {selectedLsi.length} cụm LSI và {selectedSem.length} cụm
                ngữ nghĩa. Tool tự đọc các cụm này khi lập dàn ý nên không chép
                vào ghi chú.
              </p>
            )}

            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#d3def7] bg-white px-4 py-2 text-sm text-[#43547d] hover:bg-[#f1f6ff]"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy || !kw.trim()}
                className="rounded-lg bg-[#3b8cff] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4153db] disabled:opacity-50"
              >
                {busy && <span className="spinner" aria-hidden="true" />}
                {busy ? "Đang tạo bài..." : "Tạo bài viết & Mở trang Viết bài"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
